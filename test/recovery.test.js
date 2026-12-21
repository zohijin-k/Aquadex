// What the editor is left with when turning a photo into a specimen goes wrong: a file that is not a
// photo, a model that cannot be loaded, an upload whose reply never arrives. In each case the screen
// says what happened, keeps the work done so far, and the same step can be tried again.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { accounts, fixturePassword, startFixture } from './fixture.js';

const photo = name => fileURLToPath(new URL('../public/assets/photos/' + name, import.meta.url));

async function openConverter(t) {
  const fixture = await startFixture(t);
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.goto(fixture.origin + '/mine');
  await page.locator('#mine-login-open').click();
  await page.locator('#mine-login-email').fill(accounts.alice.email);
  await page.locator('#mine-login-password').fill(fixturePassword);
  await page.locator('#mine-submit-login').click();
  await page.locator('#mine-email-logout').waitFor({ state: 'visible' });
  await page.goto(fixture.origin + '/convert.html');
  const status = () => page.locator('#converter-status').textContent();
  return { ...fixture, page, status };
}

test('files the browser cannot read as a photo are turned away with a reason, and the next photo still works', { timeout: 30_000 }, async t => {
  const { page, status } = await openConverter(t);
  const upload = file => page.getByLabel('사진 추가').setInputFiles(file);
  const refused = async (file, message) => {
    await upload(file);
    await page.locator('#converter-status[data-error]').getByText(message).waitFor();
    assert.equal(await page.locator('#place-specimen').isDisabled(), true);
    assert.equal(await page.locator('#photo-drop .stage-busy').count(), 0, 'the photo stage is not left loading');
  };
  await refused({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('not a photo') }, '이미지 파일을 선택해 주세요.');
  // A PNG signature followed by nothing a decoder can use.
  const broken = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), Buffer.alloc(64, 7)]);
  await refused({ name: 'broken.png', mimeType: 'image/png', buffer: broken }, '사진을 읽을 수 없습니다.');
  await refused({ name: 'huge.jpg', mimeType: 'image/jpeg', buffer: Buffer.alloc(20 * 1024 * 1024 + 1) }, '20 MB 이하의 사진을 선택해 주세요.');

  // A photo far larger than the editor needs is read at 960 px on its long edge.
  const large = await page.evaluate(async () => {
    const canvas = new OffscreenCanvas(6000, 4000);
    const context = canvas.getContext('2d');
    context.fillStyle = '#101010';
    context.fillRect(0, 0, 6000, 4000);
    context.fillStyle = '#d06030';
    context.fillRect(2000, 1500, 2000, 1000);
    const blob = await canvas.convertToBlob({ type: 'image/png' });
    return [...new Uint8Array(await blob.arrayBuffer())];
  });
  await upload({ name: 'large.png', mimeType: 'image/png', buffer: Buffer.from(large) });
  await page.locator('#original:not([hidden])').waitFor();
  assert.deepEqual(await page.locator('#original').evaluate(canvas => [canvas.width, canvas.height]), [960, 640]);
  await page.locator('#continue-registration:enabled').waitFor();
  assert.equal(await page.locator('#converter-status[data-error]').count(), 0, await status());
});

test('when the model cannot be loaded the editor is told, and removing the background again works once it can', { timeout: 120_000 }, async t => {
  const { page, status } = await openConverter(t);
  let blocked = true;
  await page.route('**/isnet-general-use.onnx', route => blocked ? route.fulfill({ status: 404 }) : route.continue());
  // A shrimp on a rock: no plain backdrop to fall back on.
  // The background is cut out as soon as the photo is read, so the photo alone meets the failure.
  await page.getByLabel('사진 추가').setInputFiles(photo('nipponense.webp'));
  await page.locator('#manual-tools summary').click();
  await page.locator('#converter-status[data-error]').getByText('배경을 분리하지 못했어요. 다른 사진으로 다시 시도해 주세요.').waitFor({ timeout: 30_000 });
  // The photo stays in the preview with its backdrop, and the button can be pressed.
  assert.equal(await page.locator('#toggle-cutout').isEnabled(), true);
  assert.equal(await page.locator('#toggle-cutout').getAttribute('aria-pressed'), 'false');
  assert.equal(await page.locator('#sprite').isVisible(), true);
  assert.equal(await page.locator('#place-specimen').isEnabled(), true);
  assert.equal(await page.locator('.sprite-stage .stage-busy').count(), 0);

  blocked = false;
  await page.getByRole('button', { name: '배경 제거' }).click();
  await page.locator('#toggle-cutout[aria-pressed=true]:enabled').waitFor({ timeout: 90_000 });
  assert.equal(await page.locator('#converter-status[data-error]').count(), 0, await status());
  const corner = await page.locator('#sprite').evaluate(canvas => canvas.getContext('2d').getImageData(0, 0, 1, 1).data[3]);
  assert.equal(corner, 0, 'the backdrop is cut out on the second try');
});

test('when the WebAssembly runtime cannot be loaded, removing the background again works once it can', { timeout: 120_000 }, async t => {
  const { page, status } = await openConverter(t);
  let blocked = true;
  // A runtime that failed to start stays failed in its worker, so the second try needs a new worker.
  await page.route('**/ort-wasm-simd-threaded.wasm', route => blocked ? route.fulfill({ status: 404 }) : route.continue());
  await page.getByLabel('사진 추가').setInputFiles(photo('nipponense.webp'));
  await page.locator('#manual-tools summary').click();
  await page.locator('#converter-status[data-error]').getByText('배경을 분리하지 못했어요. 다른 사진으로 다시 시도해 주세요.').waitFor({ timeout: 30_000 });
  assert.equal(await page.locator('#toggle-cutout').isEnabled(), true);

  blocked = false;
  await page.getByRole('button', { name: '배경 제거' }).click();
  await page.locator('#toggle-cutout[aria-pressed=true]:enabled').waitFor({ timeout: 90_000 });
  assert.equal(await page.locator('#converter-status[data-error]').count(), 0, await status());
  const corner = await page.locator('#sprite').evaluate(canvas => canvas.getContext('2d').getImageData(0, 0, 1, 1).data[3]);
  assert.equal(corner, 0, 'the backdrop is cut out on the second try');
});

for (const change of [false, true]) test('a registration whose reply is lost keeps the form, and saving again stores the specimen once, changed=' + change, { timeout: 40_000 }, async t => {
  const { page, api, login, origin } = await openConverter(t);
  // Without the model; the plain backdrop is separated by colour.
  await page.route('**/segment-worker.js', route => route.fulfill({
    contentType: 'application/javascript',
    body: "self.onmessage = ({ data }) => self.postMessage({ id: data.id, error: 'No model' });",
  }));
  await page.reload();
  const source = await readFile(new URL('../public/assets/specimens/dehaani.png', import.meta.url));
  await page.getByLabel('사진 추가').setInputFiles({ name: 'crab.png', mimeType: 'image/png', buffer: source });
  await page.getByRole('button', { name: '표본 정보 입력' }).click();
  await page.locator('input[name=name]').fill('응답을 잃은 표본');

  // The first save reaches the server and is stored, but the connection drops before the reply.
  let posts = 0;
  let failure = 'lost';
  await page.route('**/api/specimens', async route => {
    if (route.request().method() !== 'POST') return route.continue();
    posts++;
    if (failure === 'lost') {
      await route.fetch();
      return route.abort('connectionreset');
    }
    if (failure === 'server') return route.fulfill({ status: 503, json: { error: '저장 공간에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.' } });
    return route.continue();
  });
  await page.locator('#place-specimen').click();
  await page.locator('#registration-status[data-error]').getByText('서버에 연결하지 못했어요. 연결을 확인한 뒤 다시 시도해 주세요.').waitFor();
  assert.equal(await page.locator('input[name=name]').inputValue(), '응답을 잃은 표본');
  assert.equal(await page.locator('#place-specimen').isEnabled(), true);

  // The server's own reason is shown as it is.
  failure = 'server';
  await page.locator('#place-specimen').click();
  await page.locator('#registration-status[data-error]').getByText('저장 공간에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.').waitFor();

  failure = null;
  if (change) {
    await page.locator('input[name=name]').fill('고친 이름');
    page.once('dialog', dialog => dialog.dismiss());
    await page.locator('#place-specimen').click();
    await page.locator('#registration-status[data-error]').getByText(/아직 저장되지/).waitFor();
    assert.equal(await page.locator('input[name=name]').inputValue(), '고친 이름');
    page.once('dialog', dialog => dialog.accept());
  }
  await Promise.all([page.waitForURL(url => url.searchParams.has('added')), page.locator('#place-specimen').click()]);
  assert.equal(posts, change ? 4 : 3);
  const cookie = await login(accounts.alice);
  const stock = await (await api('specimens', { cookie })).json();
  const names = Object.values(stock).flat().map(item => item.details.name);
  assert.deepEqual(names, [change ? '고친 이름' : '응답을 잃은 표본'], 'stored once, not once per attempt');
  // A photograph is kept as WebP, a fraction of the PNG it would be.
  assert.match(Object.values(stock).flat()[0].sprite, /^data:image\/webp;base64,/);
  assert.equal(new URL(page.url()).searchParams.get('added'), Object.values(stock).flat()[0].id);
  assert.equal(new URL(page.url(), origin).pathname, '/');
});
