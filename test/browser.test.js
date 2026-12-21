import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { accounts, fixturePassword, startFixture } from './fixture.js';

async function openBrowser(t) {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  return browser;
}

async function signIn(page, origin, account) {
  await page.goto(origin + '/mine');
  await page.locator('#mine-login-open').click();
  await page.locator('#mine-login-email').fill(account.email);
  await page.locator('#mine-login-password').fill(fixturePassword);
  await page.locator('#mine-submit-login').click();
  await page.locator('#mine-login-dialog').waitFor({ state: 'hidden' });
  await page.locator('#mine-email-logout').waitFor({ state: 'visible' });
}

test('registration and editing preserve the cutout and pixelate only the outline on request', { timeout: 40_000 }, async t => {
  const { origin, api, login } = await startFixture(t);
  const browser = await openBrowser(t);
  const owner = await browser.newPage({ viewport: { width: 390, height: 740 } });
  await signIn(owner, origin, accounts.alice);
  // Without the segmentation model, a plain backdrop is still separated by colour.
  await owner.route('**/segment-worker.js', route => route.fulfill({
    contentType: 'application/javascript',
    body: "self.onmessage = ({ data }) => self.postMessage({ id: data.id, error: 'No model' });",
  }));
  await owner.goto(origin + '/convert.html');
  const source = await owner.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 550;
    canvas.height = 380;
    const context = canvas.getContext('2d');
    context.fillStyle = '#f4f4f4';
    context.fillRect(0, 0, 550, 380);
    context.fillStyle = '#2b75cb';
    context.fillRect(100, 90, 350, 200);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  await owner.getByLabel('사진 추가').setInputFiles({
    name: 'cutout.png', mimeType: 'image/png', buffer: Buffer.from(source, 'base64'),
  });
  await owner.locator('#manual-tools summary').click();
  const resolution = owner.getByLabel('도트 해상도');
  const preview = owner.locator('#sprite');
  const previewPixels = points => preview.evaluate((canvas, coordinates) => {
    const context = canvas.getContext('2d');
    return coordinates.map(([x, y]) => [...context.getImageData(x, y, 1, 1).data]);
  }, points);
  const downloadPreview = async filename => {
    const [download] = await Promise.all([
      owner.waitForEvent('download'), owner.getByRole('button', { name: 'PNG 저장' }).click(),
    ]);
    assert.equal(download.suggestedFilename(), filename);
    const expected = await preview.evaluate(canvas => canvas.toDataURL('image/png').split(',')[1]);
    assert.equal((await readFile(await download.path())).toString('base64'), expected);
  };
  // A new photo opens as itself with only its background removed: the cutout is on and nothing is in dots.
  await owner.locator('#toggle-cutout[aria-pressed=true]:enabled').waitFor();
  assert.equal(await resolution.inputValue(), '0');
  assert.equal(await owner.locator('#sprite-title').textContent(), '등록 미리보기');
  assert.equal(await preview.evaluate(canvas => canvas.width), 352);
  assert.deepEqual(await previewPixels([[0, 0], [10, 10]]), [[0, 0, 0, 0], [43, 117, 203, 255]]);
  await downloadPreview('aquadex-photo.png');
  await resolution.selectOption('128');
  await owner.getByRole('heading', { name: '변환된 도트' }).waitFor();
  await downloadPreview('aquadex-dot.png');
  await resolution.selectOption({ label: '테두리만', exact: true });
  await owner.getByRole('heading', { name: '테두리만 픽셀화' }).waitFor();
  await owner.locator('#toggle-cutout[aria-pressed=true]').waitFor();
  assert.deepEqual(await previewPixels([[0, 0], [3, 3], [20, 20]]),
    [[0, 0, 0, 0], [45, 120, 210, 255], [43, 117, 203, 255]]);
  await downloadPreview('aquadex-outline.png');
  await resolution.selectOption({ label: '일러스트', exact: true });
  await owner.getByRole('heading', { name: '일러스트' }).waitFor();
  const drawing = await preview.evaluate(canvas => {
    const { data, width, height } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
    const at = (x, y) => [...data.subarray((y * width + x) * 4, (y * width + x) * 4 + 4)];
    let inked = 0;
    for (let i = 0; i < data.length; i += 4) inked += Number(data[i] === 32 && data[i + 1] === 27 && data[i + 2] === 25);
    return { width, height, corner: at(0, 0), centre: at(width >> 1, height >> 1), nearCentre: at((width >> 1) + 9, (height >> 1) + 6), inked };
  });
  // 일러스트는 480 px 안에서 윤곽선을 잉크색으로 그리고, 안쪽은 넓은 한 가지 색으로 칠합니다.
  assert.ok(Math.max(drawing.width, drawing.height) <= 480);
  assert.equal(drawing.corner[3], 0);
  assert.ok(drawing.inked > 2 * (drawing.width + drawing.height));
  assert.deepEqual(drawing.centre, drawing.nearCentre);
  assert.ok(drawing.centre[2] > drawing.centre[0] + 60 && drawing.centre[3] === 255);
  await downloadPreview('aquadex-illustration.png');
  // 가는 다리는 안쪽에 윤곽선을 둘 자리가 없어 바깥쪽에도 잉크를 두르고, 넓게 비쳐 보이는 곳은 그리지 않습니다.
  const limb = await owner.evaluate(async () => {
    const { illustrateCutout } = await import('./sprite-renderer.js');
    const cutout = new ImageData(240, 160);
    const paint = (left, top, right, bottom, alpha) => {
      for (let y = top; y < bottom; y++) {
        for (let x = left; x < right; x++) cutout.data.set([200, 120, 60, alpha], (y * 240 + x) * 4);
      }
    };
    paint(40, 40, 140, 120, 255);
    paint(140, 76, 230, 84, 255);
    paint(70, 60, 100, 90, 70);
    // 더듬이는 선을 두르면 굵은 먹선이 되므로 어둡게만 칠합니다.
    paint(90, 130, 91, 158, 255);
    const { data, width, height } = illustrateCutout(cutout);
    const count = positions => {
      let inked = 0;
      let coloured = 0;
      for (const [x, y] of positions) {
        const offset = (y * width + x) * 4;
        if (!data[offset + 3]) continue;
        if (data[offset] === 32 && data[offset + 1] === 27 && data[offset + 2] === 25) inked++;
        else coloured++;
      }
      return { inked, coloured };
    };
    const column = Math.round(width * 190 / 240);
    const row = Math.round(height * 150 / 160);
    return {
      leg: count(Array.from({ length: height }, (_, y) => [column, y])),
      feeler: count(Array.from({ length: width }, (_, x) => [x, row])),
      veil: data[(Math.round(height * 75 / 160) * width + Math.round(width * 85 / 240)) * 4 + 3],
    };
  });
  assert.ok(limb.leg.inked >= 4 && limb.leg.coloured > limb.leg.inked, JSON.stringify(limb));
  assert.ok(limb.feeler.inked === 0 && limb.feeler.coloured >= 1 && limb.feeler.coloured <= 3, JSON.stringify(limb));
  assert.equal(limb.veil, 0);
  await resolution.selectOption({ label: '도트 없음' });
  const water = owner.getByLabel('넣을 수조');
  await water.selectOption('brackish');
  const sizes = [{ width: 390, height: 740 }, { width: 1440, height: 900 }];
  const selectAppearance = select => {
    const style = getComputedStyle(select);
    const arrow = getComputedStyle(select.parentElement, '::after');
    return [style.width, style.height, style.font, style.padding, style.border, style.borderRadius,
      style.backgroundColor, arrow.insetInlineEnd, arrow.borderWidth];
  };
  const registrationStyles = [];
  for (const size of sizes) {
    await owner.setViewportSize(size);
    assert.equal((await water.boundingBox()).height, (await resolution.boundingBox()).height);
    assert.ok(await owner.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth));
    registrationStyles.push(await resolution.evaluate(selectAppearance));
  }
  await owner.waitForFunction(() => document.querySelector('#sprite').width === 352);
  assert.deepEqual(await previewPixels([[0, 0], [10, 10]]), [[0, 0, 0, 0], [43, 117, 203, 255]]);
  await owner.getByRole('button', { name: '영역 지우기' }).click();
  const original = owner.locator('#original');
  const bounds = await original.boundingBox();
  await original.click({ position: { x: bounds.width / 2, y: bounds.height / 2 } });
  await owner.waitForFunction(() => document.querySelector('#sprite').getContext('2d').getImageData(176, 101, 1, 1).data[3] === 0);
  await downloadPreview('aquadex-photo.png');
  await resolution.selectOption('outline');
  await owner.getByRole('heading', { name: '테두리만 픽셀화' }).waitFor();
  const outlineWidth = await preview.evaluate(canvas => canvas.width);

  await owner.getByRole('button', { name: '표본 정보 입력' }).click();
  await owner.locator('input[name=name]').fill('누끼 표본');
  const saved = owner.waitForResponse(response => new URL(response.url()).pathname === '/api/specimens' &&
    response.request().method() === 'POST');
  await owner.locator('#place-specimen').click();
  assert.equal((await saved).status(), 201);
  const image = owner.locator('#tank-brackish .creature');
  await image.waitFor();
  assert.equal(await image.evaluate(element => getComputedStyle(element).imageRendering), 'auto');
  assert.equal(await image.evaluate(element => element.naturalWidth), outlineWidth);

  await owner.getByRole('link', { name: '상세 보기', exact: true }).click();
  const edit = owner.getByRole('button', { name: '정보 수정', exact: true });
  const resolutionInEditor = owner.getByLabel('도트 해상도');
  const save = owner.locator('#save-specimen');
  await edit.click();
  assert.equal(await resolutionInEditor.inputValue(), 'outline');
  for (const [index, size] of sizes.entries()) {
    await owner.setViewportSize(size);
    assert.deepEqual(await resolutionInEditor.evaluate(selectAppearance), registrationStyles[index]);
    assert.ok(await owner.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth));
  }
  await resolutionInEditor.selectOption('128');
  await owner.locator('#edit-sprite:not([data-sprite-photo])').waitFor();
  await save.click();
  await owner.locator('#specimen-dots:not([data-sprite-photo])').waitFor();
  await edit.click();
  await owner.route('**/api/specimens/*/photo', route => route.abort());
  await resolutionInEditor.selectOption({ label: '도트 없음' });
  await owner.locator('#edit-sprite[data-sprite-photo]').waitFor();
  await owner.waitForFunction(async () => {
    const image = document.querySelector('#edit-sprite');
    await image.decode();
    const canvas = new OffscreenCanvas(image.naturalWidth, image.naturalHeight);
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0);
    return image.naturalWidth === 352 && context.getImageData(176, 101, 1, 1).data[3] === 0
      && context.getImageData(10, 10, 1, 1).data[3] === 255;
  });
  await owner.unroute('**/api/specimens/*/photo');
  // Cutting the background out again starts over from the photo, so the patch erased at registration is back.
  await owner.getByRole('button', { name: '배경 다시 제거' }).click();
  await owner.getByText('새 이미지를 확인한 뒤 저장해 주세요.', { exact: true }).waitFor();
  assert.deepEqual(await owner.locator('#edit-sprite').evaluate(async image => {
    await image.decode();
    const canvas = new OffscreenCanvas(image.naturalWidth, image.naturalHeight);
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0);
    return [image.naturalWidth, context.getImageData(176, 101, 1, 1).data[3], context.getImageData(0, 0, 1, 1).data[3]];
  }), [352, 255, 0]);
  await resolutionInEditor.selectOption('outline');
  await owner.waitForFunction(width => document.querySelector('#edit-sprite').naturalWidth === width, outlineWidth);
  await save.click();
  await owner.locator('#specimen-dots[data-sprite-photo]').waitFor();

  const legacyId = crypto.randomUUID();
  const originalPng = 'data:image/png;base64,' + source;
  const prior = await api('specimens', {
    cookie: await login(accounts.alice), method: 'POST', data: {
      id: legacyId, tank: 'marine', sprite: originalPng, photo: originalPng, headDirection: 'none', displaySize: 100,
      details: { name: '이전 표본', scientific: '', taxonomy: [], traits: [] },
    },
  });
  assert.equal(prior.status, 201);
  await owner.goto(origin + '/specimen.html?from=marine&id=' + legacyId);
  await edit.click();
  const dotSprite = await owner.locator('#edit-sprite').getAttribute('src');
  const dotResolution = await resolutionInEditor.inputValue();
  const originalPhoto = '**/api/specimens/*/photo';
  const blackPhoto = await owner.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 400;
    canvas.height = 300;
    const context = canvas.getContext('2d');
    context.fillRect(0, 0, canvas.width, canvas.height);
    return canvas.toDataURL().split(',')[1];
  });
  await owner.route(originalPhoto, route => route.fulfill({
    contentType: 'image/png', body: Buffer.from(blackPhoto, 'base64'),
  }), { times: 1 });
  await owner.route('**/segment-worker.js', route => route.fulfill({
    contentType: 'application/javascript',
    body: "self.onmessage = ({ data }) => self.postMessage({ id: data.id, error: 'No distinct foreground' });",
  }), { times: 1 });
  await resolutionInEditor.selectOption({ label: '도트 없음' });
  await owner.getByText('배경을 분리하지 못했어요. 기존 개체 이미지를 유지했어요.', { exact: true }).waitFor();
  assert.equal(await resolutionInEditor.inputValue(), dotResolution);
  assert.equal(await owner.locator('#edit-sprite').getAttribute('src'), dotSprite);

  const photoWithFringe = await owner.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 400;
    canvas.height = 300;
    const context = canvas.getContext('2d');
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = '#0b0b0b';
    context.fillRect(35, 50, 332, 200);
    context.fillStyle = '#bf7420';
    context.fillRect(36, 51, 330, 198);
    context.fillStyle = '#0b0b0b';
    context.fillRect(47, 67, 20, 20);
    return canvas.toDataURL().split(',')[1];
  });
  await owner.route(originalPhoto, route => route.fulfill({
    contentType: 'image/png', body: Buffer.from(photoWithFringe, 'base64'),
  }), { times: 1 });
  await resolutionInEditor.selectOption({ label: '도트 없음' });
  const photoSprite = owner.locator('#edit-sprite[data-sprite-photo]');
  await photoSprite.waitFor();
  const [fringe, rim, inside, darkMark] = await photoSprite.evaluate(async image => {
    await image.decode();
    const canvas = new OffscreenCanvas(image.naturalWidth, image.naturalHeight);
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0);
    return [[1, 10], [2, 10], [5, 10], [20, 25]].map(([x, y]) => [...context.getImageData(x, y, 1, 1).data]);
  });
  assert.equal(fringe[3], 0);
  assert.deepEqual(rim, [191, 116, 32, 255]);
  assert.deepEqual(inside, [191, 116, 32, 255]);
  assert.deepEqual(darkMark, [11, 11, 11, 255]);
  await save.click();
  await owner.locator('#specimen-dots[data-sprite-photo]').waitFor();
  assert.ok(await owner.locator('#specimen-dots').evaluate(async image => {
    await image.decode();
    const canvas = new OffscreenCanvas(1, 1);
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0);
    return image.naturalWidth > 160 && context.getImageData(0, 0, 1, 1).data[3] === 0;
  }));

  const { viewerToken } = await owner.evaluate(async () => {
    const response = await fetch('/api/aquarium/share', { method: 'POST' });
    if (!response.ok) throw new Error('Sharing failed: ' + response.status);
    return response.json();
  });
  const viewer = await browser.newPage();
  await viewer.goto(origin + '/?tank=brackish#view=' + viewerToken);
  const sharedImage = viewer.locator('#tank-brackish .creature');
  await sharedImage.waitFor();
  assert.equal(await sharedImage.evaluate(element => getComputedStyle(element).imageRendering), 'auto');
  assert.equal(await sharedImage.evaluate(element => element.naturalWidth), outlineWidth);
  await viewer.getByRole('link', { name: '표본 도감' }).click();
  const catalogImage = viewer.getByRole('link', { name: '누끼 표본' }).locator('img');
  assert.equal(await catalogImage.evaluate(element => getComputedStyle(element).imageRendering), 'auto');
});

test('a cutout by colour opens the backdrop a specimen walls in, and the editor asks the model before it shows a cutout made for dots', { timeout: 60_000 }, async t => {
  const { origin } = await startFixture(t);
  const browser = await openBrowser(t);
  const owner = await browser.newPage();
  await signIn(owner, origin, accounts.alice);
  // The model is out of reach, so every cutout here is by colour; each time it is asked for is counted.
  let asked = 0;
  await owner.route('**/segment-worker.js', route => {
    asked++;
    return route.fulfill({
      contentType: 'application/javascript',
      body: "self.onmessage = ({ data }) => self.postMessage({ id: data.id, error: 'No model' });",
    });
  });
  await owner.goto(origin + '/convert.html');
  // A ring on a pale backdrop: the backdrop shows through its middle. On the ring itself are a speck of
  // the backdrop's colour, as the light in an eye is, and a pale patch that is near that colour.
  const source = await owner.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 550;
    canvas.height = 380;
    const context = canvas.getContext('2d');
    const paint = (colour, ...box) => {
      context.fillStyle = colour;
      context.fillRect(...box);
    };
    paint('#f4f4f4', 0, 0, 550, 380);
    paint('#2b75cb', 100, 90, 350, 200);
    paint('#f4f4f4', 215, 150, 120, 60);
    paint('#f4f4f4', 140, 120, 4, 4);
    paint('#e6e2d8', 380, 130, 40, 30);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  const file = { name: 'ring.png', mimeType: 'image/png', buffer: Buffer.from(source, 'base64') };
  const kept = await owner.evaluate(async source => {
    const { findPhotoCutout, readPhoto } = await import('./sprite-renderer.js');
    const photo = await readPhoto(await (await fetch('data:image/png;base64,' + source)).blob());
    const { confidence } = findPhotoCutout(photo);
    const at = (x, y) => confidence[y * photo.width + x];
    return { outside: at(20, 20), ring: at(120, 250), middle: at(275, 180), rim: at(216, 151), speck: at(141, 121), pale: at(400, 145) };
  }, source);
  assert.deepEqual(kept, { outside: 0, ring: 255, middle: 0, rim: 0, speck: 255, pale: 255 });

  // Registered as dots with the backdrop left in, the specimen has no cutout stored with it.
  await owner.getByLabel('사진 추가').setInputFiles(file);
  await owner.locator('#manual-tools summary').click();
  await owner.locator('#toggle-cutout[aria-pressed=true]:enabled').waitFor();
  await owner.getByLabel('도트 해상도').selectOption('128');
  await owner.locator('#toggle-cutout').click();
  await owner.locator('#toggle-cutout[aria-pressed=false]').waitFor();
  await owner.getByRole('button', { name: '표본 정보 입력' }).click();
  await owner.locator('input[name=name]').fill('고리 표본');
  await owner.locator('#place-specimen').click();
  await owner.getByRole('link', { name: '상세 보기', exact: true }).click();
  await owner.getByRole('button', { name: '정보 수정', exact: true }).click();
  const resolution = owner.getByLabel('도트 해상도');
  const alpha = (x, y) => owner.locator('#edit-sprite').evaluate(async (image, [x, y]) => {
    await image.decode();
    const canvas = new OffscreenCanvas(image.naturalWidth, image.naturalHeight);
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0);
    return context.getImageData(Math.round(image.naturalWidth * x), Math.round(image.naturalHeight * y), 1, 1).data[3];
  }, [x, y]);
  // Dots are cut by colour without asking for the model, and the middle of the ring is open in them.
  const before = asked;
  await resolution.selectOption('96');
  await owner.getByText('새 이미지를 확인한 뒤 저장해 주세요.', { exact: true }).waitFor();
  assert.equal(asked, before);
  assert.deepEqual([await alpha(.5, .5), await alpha(.06, .5)], [0, 255]);
  // The cutout itself is about to be shown, so now the model is asked.
  await resolution.selectOption({ label: '도트 없음' });
  await owner.locator('#edit-sprite[data-sprite-photo]').waitFor();
  assert.equal(asked, before + 1);
  assert.deepEqual([await alpha(.5, .5), await alpha(.06, .5)], [0, 255]);
  // It is not asked twice for the same photo.
  const shown = await owner.locator('#edit-sprite').getAttribute('src');
  await resolution.selectOption({ label: '일러스트', exact: true });
  await owner.waitForFunction(src => document.querySelector('#edit-sprite').getAttribute('src') !== src, shown);
  assert.equal(asked, before + 1);
});

test('the model cuts a specimen from a busy backdrop, redraws a dark-backdrop cutout and cuts a registered specimen again', { timeout: 150_000 }, async t => {
  const { origin } = await startFixture(t);
  const browser = await openBrowser(t);
  const owner = await browser.newPage();
  await signIn(owner, origin, accounts.alice);
  await owner.goto(origin + '/convert.html');
  const photo = name => fileURLToPath(new URL('../public/assets/photos/' + name, import.meta.url));
  const cutout = () => owner.locator('#sprite').evaluate(canvas => {
    const { data, width, height } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
    let solid = 0;
    let soft = 0;
    for (let offset = 3; offset < data.length; offset += 4) {
      solid += Number(data[offset] === 255);
      soft += Number(data[offset] > 0 && data[offset] < 255);
    }
    return { width, height, solid: solid / (width * height), soft, corner: data[3], image: canvas.toDataURL() };
  });

  // A shrimp on a rock, feelers reaching the frame: nothing in the backdrop is plain.
  await owner.getByLabel('사진 추가').setInputFiles(photo('nipponense.webp'));
  await owner.locator('#manual-tools summary').click();
  // The background is cut out as soon as the photo is read, without dots.
  assert.equal(await owner.getByLabel('도트 해상도').inputValue(), '0');
  // While the model works, the preview dims under a skeleton that says what is happening, then clears.
  await owner.locator('.sprite-stage[data-busy=full] .stage-busy').getByText('배경을 분리하는 중').waitFor();
  await owner.locator('#toggle-cutout[aria-pressed=true]:enabled').waitFor({ timeout: 90_000 });
  assert.equal(await owner.locator('.sprite-stage .stage-busy').count(), 0);
  const shrimp = await cutout();
  assert.equal(shrimp.corner, 0);
  // The feelers span the photo, the slender body covers little of that span, and its edge is soft.
  assert.ok(shrimp.width > 780, 'feelers kept: ' + shrimp.width);
  assert.ok(shrimp.solid > .08 && shrimp.solid < .3, 'rock left out: ' + shrimp.solid);
  assert.ok(shrimp.soft > 500);

  // A black eye on a black backdrop is the specimen's own black: the model is certain of the head around
  // and over it, so the eye stays although its colour is the backdrop's.
  await owner.getByLabel('사진 추가').setInputFiles(photo('denticulata.webp'));
  await owner.getByText('가장자리를 다듬는 중입니다.', { exact: true }).waitFor();
  // The cutout is usable meanwhile, so the preview only carries a quiet label.
  await owner.locator('.sprite-stage[data-busy=quiet] .stage-busy').getByText('가장자리를 다듬는 중').waitFor();
  await owner.waitForFunction(() => !document.querySelector('#converter-status').textContent, null, { timeout: 60_000 });
  const eye = await owner.locator('#sprite').evaluate(canvas => {
    const { data, width, height } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
    let clear = 0;
    let total = 0;
    for (let y = Math.floor(height * .12); y < height * .23; y++) {
      for (let x = Math.floor(width * .135); x < width * .19; x++) {
        total++;
        clear += Number(data[(y * width + x) * 4 + 3] < 128);
      }
    }
    return { width, height, clear: clear / total };
  });
  assert.ok(eye.width > 600 && eye.height > 300, `one whole shrimp: ${eye.width}x${eye.height}`);
  assert.ok(eye.clear < .1, 'the eye is not a hole: ' + eye.clear);

  // On a black backdrop the colour cutout shows at once, and the model then redraws it.
  await owner.getByLabel('사진 추가').setInputFiles(photo('planirostris.webp'));
  await owner.getByText('가장자리를 다듬는 중입니다.', { exact: true }).waitFor();
  await owner.locator('#toggle-cutout[aria-pressed=true]').waitFor({ state: 'attached' });
  const quick = await cutout();
  // The shrimp, not the ruler four times its size.
  assert.ok(quick.width < 400 && quick.height < 200, `specimen picked: ${quick.width}x${quick.height}`);
  // It is not kept as it is now: going on waits for the model's redrawing.
  const goOn = owner.getByRole('button', { name: '표본 정보 입력' });
  if (await owner.locator('#converter-status').textContent()) assert.equal(await goOn.isDisabled(), true);
  await owner.waitForFunction(() => !document.querySelector('#converter-status').textContent, null, { timeout: 60_000 });
  assert.equal(await goOn.isDisabled(), false);
  const redrawn = await cutout();
  assert.notEqual(redrawn.image, quick.image);
  assert.equal(redrawn.corner, 0);
  assert.ok(redrawn.width < 400 && redrawn.height < 200 && redrawn.solid > .1);

  // Once registered, the editor can cut the background out again from the stored photo.
  await owner.getByRole('button', { name: '표본 정보 입력' }).click();
  await owner.locator('input[name=name]').fill('다시 딴 표본');
  await owner.locator('#place-specimen').click();
  await owner.getByRole('link', { name: '상세 보기', exact: true }).click();
  await owner.getByRole('button', { name: '정보 수정', exact: true }).click();
  const before = await owner.locator('#edit-sprite').getAttribute('src');
  await owner.getByRole('button', { name: '배경 다시 제거' }).click();
  await owner.locator('.edit-stage-image[data-busy=full] .stage-busy').getByText('배경을 분리하는 중').waitFor();
  await owner.getByText('새 이미지를 확인한 뒤 저장해 주세요.', { exact: true }).waitFor({ timeout: 60_000 });
  assert.equal(await owner.locator('.edit-stage-image .stage-busy').count(), 0);
  const again = await owner.locator('#edit-sprite').evaluate(async image => {
    await image.decode();
    const canvas = new OffscreenCanvas(image.naturalWidth, image.naturalHeight);
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0);
    return { src: image.getAttribute('src'), corner: context.getImageData(0, 0, 1, 1).data[3] };
  });
  assert.notEqual(again.src, before);
  assert.equal(again.corner, 0);
  const updated = owner.waitForResponse(response => /\/api\/specimens\/[^/]+$/.test(new URL(response.url()).pathname)
    && response.request().method() !== 'GET');
  await owner.locator('#save-specimen').click();
  assert.ok((await updated).ok());
});

test('two independent browsers can sign in, register a photo and reopen the same account records', { timeout: 60_000 }, async t => {
  const { origin } = await startFixture(t);
  const browser = await openBrowser(t);
  const owner = await browser.newPage();
  const secondDevice = await browser.newPage();
  const otherAccount = await browser.newPage();
  const visitor = await browser.newPage();
  await owner.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: async value => { window.copiedShareUrl = value; } },
    });
  });
  await visitor.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: async () => { throw new DOMException('Clipboard denied', 'NotAllowedError'); } },
    });
  });

  await signIn(owner, origin, accounts.alice);
  assert.equal(await owner.locator('#mine-account-name').textContent(), accounts.alice.email);
  assert.equal(await owner.getByRole('searchbox').count(), 0);
  await owner.locator('#mine-tank-title').fill('나의 담수 수조');
  await owner.getByRole('button', { name: '수조 문구 저장' }).click();
  await owner.getByText('수조 문구를 저장했어요.', { exact: true }).waitFor();
  await owner.getByRole('link', { name: '표본 도감' }).click();
  await owner.locator('.catalog-empty:visible').first().waitFor();
  assert.equal(await owner.locator('.catalog-specimen').count(), 0);
  await owner.locator('#catalog-add').click();
  await owner.locator('#specimen-photo').setInputFiles(fileURLToPath(
    new URL('../public/assets/photos/paucidens-wu-2019-fig3.jpg', import.meta.url)));
  await owner.locator('#manual-tools summary').click();
  await owner.getByLabel('도트 해상도').selectOption('160');
  await owner.locator('#continue-registration').click();
  const registrationDot = owner.locator('#registration-dot');
  const originalDot = await registrationDot.getAttribute('src');
  const dimensions = () => registrationDot.evaluate(async image => {
    await image.decode();
    return [image.naturalWidth, image.naturalHeight];
  });
  const [originalWidth, originalHeight] = await dimensions();
  assert.notEqual(originalWidth, originalHeight);
  const rotateLeft = owner.getByRole('button', { name: '왼쪽으로 90도 회전' });
  const rotateRight = owner.getByRole('button', { name: '오른쪽으로 90도 회전' });
  await rotateLeft.click();
  const leftDot = await registrationDot.getAttribute('src');
  assert.deepEqual(await dimensions(), [originalHeight, originalWidth]);
  await rotateLeft.click();
  assert.notEqual(await registrationDot.getAttribute('src'), originalDot);
  assert.deepEqual(await dimensions(), [originalWidth, originalHeight]);
  await rotateRight.click();
  assert.equal(await registrationDot.getAttribute('src'), leftDot);
  await rotateRight.click();
  assert.equal(await registrationDot.getAttribute('src'), originalDot);
  await rotateRight.click();
  assert.notEqual(await registrationDot.getAttribute('src'), leftDot);
  assert.deepEqual(await dimensions(), [originalHeight, originalWidth]);
  await rotateLeft.click();
  assert.equal(await registrationDot.getAttribute('src'), originalDot);
  await rotateLeft.click();
  assert.equal(await registrationDot.getAttribute('src'), leftDot);
  const width = (await registrationDot.boundingBox()).width;
  await owner.getByRole('button', { name: '개체 크기 키우기' }).click();
  assert.equal(await owner.locator('#registration-size').textContent(), '105%');
  assert.ok((await registrationDot.boundingBox()).width > width);
  assert.ok(await registrationDot.evaluate(image => {
    const frame = image.parentElement.getBoundingClientRect();
    const dot = image.getBoundingClientRect();
    return dot.top >= frame.top && dot.bottom <= frame.bottom &&
      dot.left >= frame.left && dot.right <= frame.right;
  }));
  await owner.locator('input[name=name]').fill('테스트 줄새우');
  await owner.locator('input[name=scientific]').fill('Palaemon paucidens');
  await owner.locator('textarea[name=taxonomy]').fill([
    '계: Animalia', '문: Arthropoda', '강: Malacostraca', '목: Decapoda', 'Pleocyemata', 'Caridea',
    'Palaemonidae', '속: Palaemon', '종: Palaemon paucidens', '아종: Palaemon paucidens example',
  ].join('\n'));
  await owner.locator('textarea[name=traits]').fill('비공개 동정 기록');
  assert.equal(await owner.getByRole('radio', { name: '잘 모름' }).isChecked(), true);
  await owner.getByRole('radio', { name: '야행성' }).check();
  const registrationRequest = owner.waitForRequest(request =>
    new URL(request.url()).pathname === '/api/specimens' && request.method() === 'POST');
  await owner.locator('#place-specimen').click();
  const savedFields = (await registrationRequest).postDataJSON();
  assert.equal(savedFields.headDirection, 'none');
  assert.equal(savedFields.displaySize, 105);
  assert.equal(savedFields.details.activity, 'night');
  assert.equal(savedFields.sprite, leftDot);
  await owner.waitForURL('**/?tank=freshwater**');
  const editorSpecimen = owner.getByRole('button', { name: '테스트 줄새우 사진 보기' });
  await editorSpecimen.waitFor();
  const registeredDetails = await owner.getByRole('link', { name: '상세 보기', exact: true }).getAttribute('href');
  await owner.setViewportSize({ width: 390, height: 660 });
  await owner.getByRole('button', { name: '연구자', exact: true }).click();
  assert.equal((await owner.locator('#researcher-profile-dialog').boundingBox()).width, 280);
  await owner.getByRole('button', { name: '연구자 정보 닫기' }).click();
  await editorSpecimen.click();
  const editorPhotos = owner.getByRole('dialog', { name: '테스트 줄새우' });
  await editorPhotos.getByRole('img', { name: '테스트 줄새우 표본 사진 1' }).waitFor();
  await owner.waitForFunction(() => document.querySelector('#viewer-photo-gallery img')?.naturalWidth > 0);
  const editorPhotoDetails = editorPhotos.getByRole('link', { name: '표본 상세 페이지 보기' });
  assert.equal(registeredDetails, await editorPhotoDetails.getAttribute('href'));
  await editorPhotoDetails.locator('.icon-book').waitFor();
  await editorPhotos.getByRole('button', { name: '사진 닫기' }).locator('.viewer-photo-close-icon').waitFor();
  await editorPhotoDetails.click();
  await owner.getByRole('button', { name: '정보 수정' }).waitFor();
  await owner.getByRole('link', { name: '수조 홈' }).click();
  await editorSpecimen.waitFor();
  await owner.setViewportSize({ width: 1280, height: 720 });

  await signIn(secondDevice, origin, accounts.alice);
  assert.notEqual(
    (await owner.context().cookies()).find(cookie => cookie.name === '__Host-aquadex').value,
    (await secondDevice.context().cookies()).find(cookie => cookie.name === '__Host-aquadex').value,
  );
  await secondDevice.waitForFunction(() => document.querySelector('#mine-tank-title').value === '나의 담수 수조');
  await secondDevice.getByRole('link', { name: '표본 도감' }).click();
  const search = secondDevice.getByRole('searchbox', { name: '국명 또는 학명 검색' });
  const specimenLink = secondDevice.locator('.catalog-grid').getByRole('link', { name: /테스트 줄새우/ });
  await search.fill('아무 결과도 없는 검색어');
  await secondDevice.getByText("'아무 결과도 없는 검색어' 검색 결과 0건", { exact: true }).waitFor();
  assert.equal(await specimenLink.count(), 0);
  await search.fill('PALAEMON   PAUCIDENS');
  await secondDevice.getByText("'PALAEMON   PAUCIDENS' 검색 결과 1건", { exact: true }).waitFor();
  await search.fill('줄새우');
  await specimenLink.click();
  await secondDevice.waitForFunction(() => Array.from(document.images).some(image =>
    image.getAttribute('src')?.includes('/api/specimens/') && image.complete && image.naturalWidth > 0));
  assert.match(await secondDevice.locator('#identity-points').textContent(), /비공개 동정 기록/);
  const editSpecimen = secondDevice.getByRole('button', { name: '정보 수정' });
  await editSpecimen.click();
  const taxonomyFonts = (page, section) => page.locator(`#${section} .taxonomy-row`).evaluateAll(rows =>
    Object.fromEntries(rows.map(row => [row.dataset.rank, getComputedStyle(row.querySelector('.taxon-scientific')).fontStyle])));
  const expectedTaxonomyFonts = {
    계: 'normal', 문: 'normal', 강: 'normal', 목: 'normal', 아목: 'normal', 하목: 'normal',
    상과: 'normal', 과: 'normal', 속: 'italic', 종: 'italic', 아종: 'italic',
  };
  assert.deepEqual(await taxonomyFonts(secondDevice, 'edit-taxonomy'), expectedTaxonomyFonts);
  assert.equal(await secondDevice.getByRole('textbox', { name: '아목 학명', exact: true }).inputValue(), 'Pleocyemata');
  const superfamily = secondDevice.getByRole('textbox', { name: '상과 학명', exact: true });
  assert.equal(await superfamily.inputValue(), '');
  const stage = secondDevice.locator('#edit-stage');
  const cancelEdit = stage.getByRole('button', { name: '취소' });
  const saveEdit = stage.getByRole('button', { name: '저장' });
  for (const width of [320, 390, 480, 490, 540, 900, 1010, 1024, 1160, 1280]) {
    await secondDevice.setViewportSize({ width, height: 800 });
    const card = await stage.boundingBox();
    const save = await saveEdit.boundingBox();
    const controls = await stage.locator('.edit-stage-controls').boundingBox();
    const adjustment = await stage.locator('.preview-controls').boundingBox();
    const dotPicker = await stage.locator('.dot-editor').boundingBox();
    const sizeLabel = await stage.locator('.edit-size-label').boundingBox();
    const dotLabel = await stage.locator('label[for="edit-dot-resolution"]').boundingBox();
    const size = await stage.locator('#editor-size').boundingBox();
    const rotation = await stage.locator('#editor-rotation').boundingBox();
    const resolution = await stage.getByLabel('도트 해상도').boundingBox();
    const rebuild = await stage.getByRole('button', { name: '이미지 다시 만들기' }).boundingBox();
    const header = await secondDevice.locator('.specimen-bar-inner').boundingBox();
    const remove = await secondDevice.getByRole('button', { name: '개체 삭제' }).boundingBox();
    assert.ok(save.x > card.x + card.width / 2 && save.y - card.y < 20);
    assert.ok(Math.abs(controls.x + controls.width / 2 - card.x - card.width / 2) < 1);
    const buttonSizes = await stage.locator('.edit-stage-controls button').evaluateAll(buttons =>
      buttons.map(button => {
        const { width, height } = button.getBoundingClientRect();
        return [width, height];
      }));
    assert.ok(buttonSizes.every(([width, height]) => width === rebuild.width && height === resolution.height));
    assert.ok(dotPicker.x > adjustment.x + adjustment.width);
    assert.ok(adjustment.x >= controls.x && dotPicker.x + dotPicker.width <= controls.x + controls.width);
    assert.equal(dotPicker.height, adjustment.height);
    assert.ok(Math.abs(sizeLabel.y - dotLabel.y) < 1);
    assert.ok(Math.abs(size.y - resolution.y) < 1);
    assert.ok(Math.abs(rotation.y - rebuild.y) < 1);
    if ([540, 1160, 1280].includes(width)) {
      assert.ok(Math.abs(rotation.y - size.y) < 1);
      assert.ok(rotation.x > size.x + size.width);
      assert.ok(rebuild.x > resolution.x + resolution.width);
    } else {
      assert.ok(rotation.y > size.y + size.height);
    }
    assert.ok(remove.y >= header.y && Math.abs(remove.x + remove.width - header.x - header.width) < 1);
  }
  // What was chosen and then cancelled is gone when the editor is opened again.
  const activity = name => secondDevice.locator('#specimen-editor').getByRole('radio', { name });
  assert.equal(await activity('야행성').isChecked(), true);
  await activity('주행성').check();
  await cancelEdit.click();
  await editSpecimen.click();
  assert.equal(await activity('야행성').isChecked(), true);
  await activity('잘 모름').check();
  await superfamily.fill('Palaemonoidea');
  await stage.getByRole('button', { name: '오른쪽으로 90도 회전' }).click();
  await secondDevice.waitForFunction(src => document.querySelector('#edit-sprite').getAttribute('src') !== src, leftDot);
  const editedSprite = await stage.locator('#edit-sprite').getAttribute('src');
  await saveEdit.click();
  await secondDevice.waitForFunction(src => document.querySelector('#specimen-dots').getAttribute('src') === src, editedSprite);
  await secondDevice.locator('#species-taxonomy [data-rank="상과"]').getByText('Palaemonoidea').waitFor();
  assert.deepEqual(await taxonomyFonts(secondDevice, 'species-taxonomy'), expectedTaxonomyFonts);
  // With none set, the editor says so, also after another was chosen and cancelled.
  assert.equal(await secondDevice.locator('#specimen-activity').textContent(), '—');
  await editSpecimen.click();
  assert.equal(await activity('잘 모름').isChecked(), true);
  await activity('야행성').check();
  await cancelEdit.click();
  await editSpecimen.click();
  assert.equal(await activity('잘 모름').isChecked(), true);
  await cancelEdit.click();

  await signIn(otherAccount, origin, accounts.bob);
  await otherAccount.waitForFunction(() => document.querySelector('#mine-tank-title').value === '기존 수조');
  await otherAccount.getByRole('link', { name: '표본 도감' }).click();
  await otherAccount.getByRole('searchbox', { name: '국명 또는 학명 검색' }).fill('테스트 줄새우');
  await otherAccount.getByText("'테스트 줄새우' 검색 결과 0건", { exact: true }).waitFor();
  assert.equal(await otherAccount.getByRole('link', { name: /테스트 줄새우/ }).count(), 0);
  await otherAccount.goto(secondDevice.url());
  await otherAccount.locator('#unknown-specimen').waitFor();

  await owner.locator('#tank-menu summary').click();
  await owner.locator('#mine-link .icon-settings').waitFor();
  await owner.getByRole('link', { name: '마이페이지' }).click();
  const researcherCard = owner.locator('#mine-researcher-card');
  await researcherCard.getByRole('heading', { name: '연구자', exact: true }).waitFor();
  const defaultAvatar = 'assets/researcher-lab-goggles.png';
  assert.equal(await researcherCard.locator('.researcher-avatar img').getAttribute('src'), defaultAvatar);
  await owner.getByRole('region', { name: '수조 공유' }).getByText('공유 꺼짐', { exact: true }).waitFor();
  const editProfile = researcherCard.getByRole('button', { name: '연구자 프로필 수정' });
  await editProfile.click();
  const researcherEditor = researcherCard.getByRole('form', { name: '공개 연구자 프로필 수정' });
  await researcherEditor.waitFor();
  const presetAvatar = '.researcher-avatar img.researcher-avatar-preset';
  const goggles = researcherEditor.getByRole('button', { name: '보안경 연구자' });
  const diver = researcherEditor.getByRole('button', { name: '잠수 헬멧' });
  assert.equal(await goggles.getAttribute('aria-pressed'), 'true');
  await goggles.click();
  assert.equal(await researcherCard.locator(presetAvatar).getAttribute('src'), 'assets/researcher-lab-goggles.png');
  await diver.click();
  assert.equal(await researcherCard.locator(presetAvatar).getAttribute('src'), 'assets/researcher-diver-helmet.png');
  await researcherEditor.getByRole('button', { name: '프로필 저장' }).click();
  await researcherEditor.waitFor({ state: 'hidden' });
  await owner.reload();
  await researcherCard.locator(presetAvatar).waitFor();
  await editProfile.click();
  assert.equal(await diver.getAttribute('aria-pressed'), 'true');
  assert.equal(await goggles.getAttribute('aria-pressed'), 'false');
  await researcherCard.locator('#mine-researcher-photo').setInputFiles(fileURLToPath(
    new URL('../public/assets/photos/paucidens-wu-2019-fig3.jpg', import.meta.url)));
  const customAvatar = '.researcher-avatar img.researcher-avatar-photo';
  await researcherCard.locator(customAvatar).waitFor();
  assert.match(await owner.locator('#mine-share-scope').textContent(), /사진/);
  await owner.getByLabel('이름', { exact: true }).fill('테스트 연구자');
  await owner.getByLabel('소속', { exact: true }).fill('테스트 연구실');
  await owner.getByLabel('홈페이지', { exact: true }).fill('https://example.test/');
  await owner.getByLabel('공개 이메일', { exact: true }).fill('profile@example.test');
  await owner.getByLabel('Instagram', { exact: true }).fill('https://www.instagram.com/example_profile/');
  await researcherEditor.getByRole('button', { name: '프로필 저장' }).click();
  await owner.getByText('연구자 프로필을 저장했어요.').waitFor();
  await researcherCard.getByRole('heading', { name: '테스트 연구자' }).waitFor();
  await researcherEditor.waitFor({ state: 'hidden' });
  const savedAvatar = await researcherCard.locator(customAvatar).getAttribute('src');
  assert.match(savedAvatar, /^data:image\/webp;base64,/);
  assert.equal(await researcherCard.getByRole('link', { name: '웹사이트' }).getAttribute('href'), 'https://example.test/');
  const wideViewport = { width: 1920, height: 960 };
  await owner.setViewportSize(wideViewport);
  await owner.getByRole('link', { name: '표본 도감' }).click();
  assert.equal(await owner.getByRole('button', { name: '연구자', exact: true }).count(), 0);
  await owner.locator('#catalog-mine .icon-settings').waitFor();
  const editorCatalog = await owner.locator('.catalog').boundingBox();
  await owner.setViewportSize({ width: 390, height: 660 });
  const editorFilter = owner.getByRole('group', { name: '서식지별 표본 보기' });
  await editorFilter.getByRole('button', { name: '기수' }).click();
  await owner.getByRole('region', { name: '기수', exact: true }).getByText('등록한 개체가 없어요.').waitFor();
  await owner.getByRole('link', { name: '개체 추가' }).waitFor();
  await owner.setViewportSize(wideViewport);
  await owner.getByRole('link', { name: '마이페이지' }).click();
  await owner.locator('#mine-share-toggle').click();
  await owner.locator('#mine-share-url').waitFor({ state: 'visible' });
  await owner.getByRole('region', { name: '수조 공유' }).getByText('공유 중', { exact: true }).waitFor();
  const sharedUrl = await owner.locator('#mine-share-url').inputValue();
  const copy = owner.getByRole('button', { name: '공유 링크 복사' });
  assert.equal(await copy.textContent(), '복사');
  await copy.click();
  await owner.getByText('공유 링크를 복사했어요.', { exact: true }).waitFor();
  assert.equal(await owner.evaluate(() => window.copiedShareUrl), sharedUrl);
  await visitor.goto(sharedUrl);
  await visitor.getByRole('button', { name: '연구자', exact: true }).waitFor();
  const tabSizes = await visitor.locator('.tank-actions .pixel-icon-button:visible').evaluateAll(tabs =>
    tabs.map(tab => [tab.offsetWidth, tab.offsetHeight]));
  assert.deepEqual(tabSizes, [[54, 34], [54, 34], [54, 34], [54, 34], [54, 34]]);
  await visitor.getByRole('button', { name: '연구자', exact: true }).click();
  const profile = visitor.getByRole('dialog', { name: '테스트 연구자' });
  assert.equal(await profile.locator(customAvatar).getAttribute('src'), savedAvatar);
  await visitor.waitForFunction(() => document.querySelector('.researcher-avatar-photo')?.naturalWidth === 192);
  await profile.getByText('테스트 연구실', { exact: true }).waitFor();
  assert.equal(await profile.getByRole('link', { name: '웹사이트' }).getAttribute('href'), 'https://example.test/');
  await profile.getByRole('button', { name: '이메일 주소 복사' }).click();
  await profile.getByText('아래 주소를 직접 복사할 수 있어요.', { exact: true }).waitFor();
  const emailAddress = profile.getByRole('textbox', { name: '이메일 주소', exact: true });
  assert.equal(await emailAddress.inputValue(), 'profile@example.test');
  assert.equal(await emailAddress.evaluate(input => input.selectionEnd - input.selectionStart), 'profile@example.test'.length);
  assert.equal(await profile.locator('a[href^="mailto:"]').count(), 0);
  assert.equal(await profile.getByRole('link', { name: '인스타' }).getAttribute('href'), 'https://www.instagram.com/example_profile/');
  assert.equal(await visitor.getByText(accounts.alice.email).count(), 0);
  await profile.getByRole('button', { name: '연구자 정보 닫기' }).click();
  const initialViewport = visitor.viewportSize();
  await visitor.setViewportSize({ width: 390, height: 660 });
  const researcherButton = visitor.getByRole('button', { name: '연구자', exact: true });
  await researcherButton.click();
  for (const viewport of [{ width: 390, height: 660 }, { width: 320, height: 520 }]) {
    await visitor.setViewportSize(viewport);
    await visitor.waitForFunction(() => {
      const tank = document.getElementById('tank-view').getBoundingClientRect();
      const dialog = document.getElementById('researcher-profile-dialog').getBoundingClientRect();
      return dialog.width <= 280 && dialog.height < tank.height &&
        Math.abs(dialog.x + dialog.width / 2 - tank.x - tank.width / 2) < 1 &&
        Math.abs(dialog.y + dialog.height / 2 - tank.y - tank.height / 2) < 1;
    });
  }
  await profile.getByRole('button', { name: '연구자 정보 닫기' }).click();
  assert.ok(await researcherButton.evaluate(button => button === document.activeElement));
  await visitor.setViewportSize(initialViewport);
  await visitor.getByRole('button', { name: '테스트 줄새우 사진 보기' }).click();
  const dialog = visitor.getByRole('dialog', { name: '테스트 줄새우' });
  await dialog.getByRole('img', { name: '테스트 줄새우 표본 사진 1' }).waitFor();
  await visitor.waitForFunction(() => document.querySelector('#viewer-photo-gallery img')?.naturalWidth > 0);
  assert.equal(await visitor.getByText('비공개 동정 기록').count(), 0);
  assert.equal(await visitor.locator('#mine-link').count(), 0);
  assert.equal(await visitor.context().cookies().then(cookies => cookies.length), 0);
  const viewerHash = new URL(sharedUrl).hash;
  const popupDetail = dialog.getByRole('link', { name: '표본 상세 페이지 보기' });
  assert.equal((await popupDetail.textContent()).trim(), '');
  await popupDetail.locator('.icon-book').waitFor();
  await dialog.getByRole('button', { name: '사진 닫기' }).locator('.viewer-photo-close-icon').waitFor();
  await popupDetail.click();
  await visitor.waitForURL(url => url.pathname === '/specimen.html' && url.hash === viewerHash);
  await visitor.getByRole('heading', { name: '테스트 줄새우' }).waitFor();
  await visitor.locator('#species-taxonomy [data-rank="아목"]').getByText('Pleocyemata').waitFor();
  await visitor.locator('#species-taxonomy [data-rank="상과"]').getByText('Palaemonoidea').waitFor();
  assert.deepEqual(await taxonomyFonts(visitor, 'species-taxonomy'), expectedTaxonomyFonts);
  assert.equal(await visitor.getByRole('button', { name: '정보 수정' }).count(), 0);
  await visitor.getByRole('link', { name: '수조 홈' }).click();
  await visitor.waitForURL(url => url.pathname === '/' && url.hash === viewerHash);
  await visitor.setViewportSize(wideViewport);
  const catalogRequests = [];
  visitor.on('request', request => catalogRequests.push(new URL(request.url()).pathname));
  assert.equal(await visitor.locator('#tank-menu').count(), 0);
  await visitor.locator('#tank-view').waitFor();
  const desktopTank = await visitor.locator('#tank-view').boundingBox();
  assert.ok(desktopTank.width > 1100);
  await visitor.getByRole('link', { name: '표본 도감' }).click();
  await visitor.waitForURL(url => url.pathname === '/lab.html' && url.hash === viewerHash);
  const viewerCatalog = await visitor.locator('.catalog').boundingBox();
  assert.equal(viewerCatalog.width, desktopTank.width);
  assert.equal(editorCatalog.width, desktopTank.width);
  const sharedCatalogUrl = visitor.url();
  const viewerSearch = visitor.getByRole('searchbox', { name: '국명 또는 학명 검색' });
  const desktopViewport = visitor.viewportSize();
  await visitor.setViewportSize({ width: 320, height: 640 });
  const waterFilter = visitor.getByRole('group', { name: '서식지별 표본 보기' });
  await waterFilter.waitFor();
  assert.equal(await visitor.locator('.catalog-section:visible').count(), 1);
  const brackishFilter = waterFilter.getByRole('button', { name: '기수' });
  await brackishFilter.click();
  await visitor.getByRole('region', { name: '기수', exact: true }).getByText('공유된 개체가 없어요.').waitFor();
  await viewerSearch.fill('Palaemon');
  // The habitat chosen stays chosen, and the search says where it does find something.
  assert.equal(await brackishFilter.getAttribute('aria-pressed'), 'true');
  await visitor.getByText("'Palaemon' 검색 결과 0건", { exact: true }).waitFor();
  await visitor.getByRole('button', { name: '담수에서 1건 보기' }).waitFor();
  assert.equal(await visitor.locator('.catalog-section:visible').count(), 1);
  assert.ok(await visitor.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth));
  await visitor.setViewportSize(desktopViewport);
  assert.equal(await waterFilter.isVisible(), false);
  await visitor.getByText("'Palaemon' 검색 결과 1건", { exact: true }).waitFor();
  assert.equal(await visitor.getByRole('link', { name: '개체 추가' }).count(), 0);
  assert.equal(await visitor.locator('#catalog-mine').count(), 0);
  const viewerCard = visitor.locator('.catalog-grid').getByRole('link', { name: /테스트 줄새우/ });
  const sharedOverview = visitor.locator('#compare');
  assert.equal(await sharedOverview.locator('.tank-overview').isVisible(), false);
  await sharedOverview.locator('summary').click();
  assert.equal(await sharedOverview.getByRole('link', { name: '테스트 줄새우 상세 보기' }).getAttribute('href'),
    await viewerCard.getAttribute('href'));
  await viewerCard.click();
  await visitor.waitForURL(url => url.pathname === '/specimen.html' && url.hash === viewerHash);
  const sharedSpecimenUrl = visitor.url();
  await visitor.getByRole('heading', { name: '테스트 줄새우' }).waitFor();
  await visitor.waitForFunction(() => document.querySelector('#registered-gallery img')?.naturalWidth > 0);
  assert.equal(await visitor.locator('#specimen-empty-photos').isVisible(), false);
  assert.equal(await visitor.getByRole('dialog').count(), 0);
  assert.equal(await visitor.getByRole('button', { name: '정보 수정' }).count(), 0);
  assert.equal(await visitor.getByRole('button', { name: '개체 삭제' }).count(), 0);
  assert.equal(await visitor.getByText('비공개 동정 기록').count(), 0);
  assert.ok(catalogRequests.some(path => path.startsWith('/api/viewer/photos/')));
  assert.ok(catalogRequests.filter(path => path.startsWith('/api/')).every(path =>
    path === '/api/viewer' || path.startsWith('/api/viewer/photos/')));
  await visitor.getByRole('button', { name: '표본 사진 1 크게 보기' }).click();
  const detailPhoto = visitor.getByRole('dialog', { name: '표본 사진 크게 보기' });
  const detailClose = detailPhoto.getByRole('button', { name: '사진 닫기' });
  assert.equal(await detailClose.evaluate(button => getComputedStyle(button).borderTopWidth), '0px');
  await detailClose.click();
  await visitor.getByRole('link', { name: '표본 도감' }).click();
  await visitor.getByRole('link', { name: '담수 수조로 돌아가기' }).click();
  await visitor.waitForURL(url => url.pathname === '/' && url.hash === viewerHash);
  await visitor.getByRole('button', { name: '테스트 줄새우 사진 보기' }).waitFor();
  await visitor.goto(origin + '/mine.html?from=freshwater' + viewerHash);
  await visitor.waitForURL(url => url.pathname === '/' && url.hash === viewerHash);
  await visitor.getByRole('button', { name: '테스트 줄새우 사진 보기' }).waitFor();
  assert.equal(await researcherCard.locator(customAvatar).getAttribute('src'), savedAvatar);
  await editProfile.click();
  await researcherCard.getByRole('button', { name: '기본 이미지로' }).click();
  await researcherEditor.getByRole('button', { name: '취소' }).click();
  assert.equal(await researcherCard.locator(customAvatar).getAttribute('src'), savedAvatar);
  await editProfile.click();
  await researcherCard.getByRole('button', { name: '기본 이미지로' }).click();
  await researcherEditor.getByRole('button', { name: '프로필 저장' }).click();
  await researcherEditor.waitFor({ state: 'hidden' });
  assert.equal(await researcherCard.locator('.researcher-avatar img').getAttribute('src'), defaultAvatar);
  await visitor.reload();
  await visitor.getByRole('button', { name: '연구자', exact: true }).click();
  await profile.getByText('테스트 연구실', { exact: true }).waitFor();
  assert.equal(await profile.locator('.researcher-avatar img').getAttribute('src'), defaultAvatar);
  await editProfile.click();
  await goggles.click();
  await researcherEditor.getByRole('button', { name: '프로필 저장' }).click();
  await researcherEditor.waitFor({ state: 'hidden' });
  await visitor.reload();
  await visitor.getByRole('button', { name: '연구자', exact: true }).click();
  assert.equal(await profile.locator(presetAvatar).getAttribute('src'), 'assets/researcher-lab-goggles.png');
  await owner.getByRole('button', { name: '공유 링크 끄기' }).click();
  await owner.getByText('공유 꺼짐', { exact: true }).waitFor();
  await visitor.reload();
  await visitor.getByText('공유 링크를 사용할 수 없어요.').waitFor();
  await visitor.goto(sharedCatalogUrl);
  await visitor.locator('#catalog-status').getByText('공유 링크를 사용할 수 없어요.', { exact: true }).waitFor();
  assert.equal(await visitor.locator('.catalog-specimen').count(), 0);
  assert.equal(await sharedOverview.isVisible(), false);
  await visitor.goto(sharedSpecimenUrl);
  await visitor.locator('#unknown-specimen').waitFor();
  assert.equal(await visitor.locator('#registered-gallery img').count(), 0);
  await owner.getByRole('button', { name: '로그아웃' }).click();
  await owner.getByRole('button', { name: '로그인', exact: true }).waitFor();
  assert.equal(await owner.locator('#mine-aquarium').isVisible(), false);
  assert.equal(await researcherCard.isVisible(), false);
});

test('an editor who opens their tank has the pictures saved as heavy PNG saved again as WebP, once', { timeout: 60_000 }, async t => {
  const { origin, api, login } = await startFixture(t);
  const alice = await login(accounts.alice);
  const picture = async name => 'data:image/png;base64,' + (await readFile(new URL(`../public/assets/specimens/${name}.png`, import.meta.url))).toString('base64');
  const add = async (id, name, sprite, spriteMode) => {
    const data = { id, tank: 'freshwater', headDirection: 'none', displaySize: 100, sprite, photo: sprite, spriteMode,
      details: { name, scientific: 'Example species', taxonomy: ['Brachyura'], traits: ['동정 포인트'], collectedOn: '2025-02-13', collector: '채집자', collectionLocation: '위치' } };
    assert.equal((await api('specimens', { cookie: alice, method: 'POST', data })).status, 201);
  };
  await add('00000000-0000-4000-8000-000000000001', '무거운 사진', await picture('sanguineus'), 'photo');
  await add('00000000-0000-4000-8000-000000000002', '작은 도트', await picture('paucidens'), 'pixel');
  const stored = async () => (await (await api('specimens', { cookie: alice })).json()).freshwater;
  const was = await stored();

  const browser = await openBrowser(t);
  const page = await browser.newPage();
  const saves = [];
  page.on('request', request => { if (request.method() === 'PUT' && request.url().endsWith('/sprite')) saves.push(request.url()); });
  await signIn(page, origin, accounts.alice);
  await page.goto(origin + '/?tank=freshwater');
  await page.locator('#tank-freshwater .creature').first().waitFor();
  // A moment after the tank is up, the photograph is saved again; the drawing is left as it is.
  await page.waitForResponse(response => response.url().endsWith('/sprite') && response.request().method() === 'PUT');
  const now = await stored();
  assert.match(now[0].sprite, /^data:image\/webp;base64,/);
  assert.ok(now[0].sprite.length < was[0].sprite.length / 3);
  assert.notEqual(now[0].revision, was[0].revision);
  const rest = record => ({ ...record, sprite: null, revision: null, details: { ...record.details, detailPhoto: null } });
  assert.deepEqual(rest(now[0]), rest(was[0]));
  assert.deepEqual(now[1], was[1]);
  // The tank then shows what is stored now, and nothing is saved on the next visit.
  await page.waitForFunction(() => document.querySelector('#tank-freshwater .creature')?.src.startsWith('data:image/webp'));
  await page.reload();
  await page.locator('#tank-freshwater .creature').first().waitFor();
  await page.waitForTimeout(4000);
  assert.equal(saves.length, 1);
  assert.deepEqual(await stored(), now);
});

test('a shared tank that is opened again is confirmed with the server, not sent again', { timeout: 40_000 }, async t => {
  const { origin, api, login } = await startFixture(t);
  const alice = await login(accounts.alice);
  const sprite = 'data:image/png;base64,' + (await readFile(new URL('../public/assets/specimens/sanguineus.png', import.meta.url))).toString('base64');
  const data = { id: '00000000-0000-4000-8000-000000000001', tank: 'freshwater', headDirection: 'none', displaySize: 100, sprite, photo: sprite,
    details: { name: '다시 보는 표본', scientific: '', taxonomy: [], traits: [] } };
  assert.equal((await api('specimens', { cookie: alice, method: 'POST', data })).status, 201);
  const { viewerToken } = await (await api('aquarium/share', { cookie: alice, method: 'POST' })).json();
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  const answers = [];
  page.on('response', async response => {
    if (!response.url().endsWith('/api/viewer')) return;
    const entry = {};
    answers.push(entry);
    entry.known = await response.request().headerValue('X-Aquadex-Known');
    entry.body = await response.text();
  });
  // The page may show what it kept before this test has read the answer.
  const read = async () => { while (answers.some(entry => entry.body === undefined)) await page.waitForTimeout(20); };
  const shown = async () => {
    await page.locator('#tank-freshwater .creature').waitFor();
    await read();
    assert.equal(await page.locator('#tank-freshwater .creature').evaluate(image => image.naturalWidth > 100), true);
  };
  await page.goto(origin + '/?tank=freshwater#view=' + viewerToken);
  await shown();
  await page.reload();
  await shown();
  // The whole tank the first time, pictures and all. The second time the browser sends the tag of the one
  // it kept, is told that nothing has changed, and shows what it kept.
  assert.equal(answers.length, 2);
  const whole = JSON.parse(answers[0].body);
  assert.equal(answers[0].known, null);
  assert.ok(answers[0].body.length > sprite.length);
  assert.deepEqual([answers[1].known, answers[1].body], [whole.tag, '{"unchanged":true}']);
  // The catalogue reads the same tank, and is shown it without its being sent either.
  await page.getByRole('link', { name: '표본 도감' }).click();
  await page.getByRole('link', { name: '다시 보는 표본' }).first().waitFor();
  await read();
  assert.deepEqual([answers.length, answers[2].known, answers[2].body], [3, whole.tag, '{"unchanged":true}']);

  // Once the owner changes it, it is sent anew, and that is what is kept from then on.
  const [{ revision }] = (await (await api('specimens', { cookie: alice })).json()).freshwater;
  assert.equal((await api('specimens/' + data.id, { cookie: alice, method: 'PUT', data: { ...data, photo: undefined, revision, details: { ...data.details, name: '바뀐 표본' } } })).status, 200);
  await page.goto(origin + '/?tank=freshwater#view=' + viewerToken);
  await shown();
  const fresh = JSON.parse(answers[3].body);
  assert.deepEqual([answers[3].known, fresh.stock.freshwater[0].details.name], [whole.tag, '바뀐 표본']);
  await page.reload();
  await shown();
  assert.deepEqual([answers[4].known, answers[4].body], [fresh.tag, '{"unchanged":true}']);

  // Without the browser's storage, as in some private windows, the tank is sent whole each time.
  await page.addInitScript(() => { delete window.caches; });
  await page.reload();
  await shown();
  assert.deepEqual([answers[5].known, JSON.parse(answers[5].body).tag], [null, fresh.tag]);
});

test('the aquarium skeleton holds the tank space until stock loads or sharing fails', { timeout: 20_000 }, async t => {
  const { origin } = await startFixture(t);
  const browser = await openBrowser(t);
  const page = await browser.newPage({ reducedMotion: 'reduce' });
  const skeleton = page.locator('#tank-loading .tank-view');
  const tank = page.locator('#tank-view');
  const status = page.locator('#tank-viewer-status');

  for (const viewport of [{ width: 1440, height: 900 }, { width: 320, height: 740 }]) {
    const stockReady = Promise.withResolvers();
    await page.route(origin + '/api/viewer', async route => {
      await stockReady.promise;
      await route.fulfill({ json: {
        stock: { freshwater: [], brackish: [], marine: [] },
        researcher: { name: '테스트 연구자' },
      } });
    }, { times: 1 });
    await page.setViewportSize(viewport);
    await page.goto(origin + '/?tank=' + (viewport.width === 320 ? 'brackish' : 'freshwater') + '#view=' + 'a'.repeat(32));
    await skeleton.waitFor();
    assert.equal(await status.textContent(), '수조를 불러오는 중이에요.');
    assert.equal(await tank.isVisible(), false);
    assert.equal(await page.getByRole('button', { name: '수조 전체화면' }).isVisible(), false);
    assert.equal(await skeleton.locator('.scene').evaluate(scene => getComputedStyle(scene).animationName), 'none');
    const placeholder = await skeleton.boundingBox();
    stockReady.resolve();
    await tank.waitFor();
    const rendered = await tank.boundingBox();
    assert.equal(rendered.width, placeholder.width);
    assert.equal(rendered.height, placeholder.height);
    assert.ok(Math.abs(rendered.y - placeholder.y) <= 1);
    assert.equal(await skeleton.isVisible(), false);
    assert.equal(await status.isVisible(), false);
  }

  await page.goto(origin + '/?tank=marine#view=invalid');
  await page.getByText('공유 링크를 사용할 수 없어요.').waitFor();
  assert.equal(await skeleton.isVisible(), false);
  assert.equal(await tank.isVisible(), false);
});

test('shared aquarium photos fit the dialog across photo shapes and viewport sizes', { timeout: 30_000 }, async t => {
  const { origin } = await startFixture(t);
  const browser = await openBrowser(t);
  const page = await browser.newPage();
  const specimen = {
    id: 'photo-layout-specimen',
    revision: 'photo-layout-test',
    sprite: '/assets/specimens/paucidens.png',
    photoCount: 2,
    details: { name: '테스트 줄새우', scientific: 'Palaemon'.repeat(8) },
  };
  const photos = [
    new URL('../public/assets/freshwater.webp', import.meta.url),
    new URL('../public/assets/photos/paucidens-wu-2019-fig3.jpg', import.meta.url),
  ];
  await page.route(origin + '/api/viewer', route => route.fulfill({
    json: { stock: { freshwater: [specimen], brackish: [], marine: [] }, researcher: {} },
  }));
  await page.route(origin + '/api/viewer/photos/**', route => {
    const index = Number(new URL(route.request().url()).pathname.split('/').at(-1));
    return route.fulfill({ path: fileURLToPath(photos[index]) });
  });

  await page.goto(origin + '/#view=' + 'a'.repeat(32));
  const openPhotos = page.getByRole('button', { name: '테스트 줄새우 사진 보기' });
  const dialog = page.getByRole('dialog', { name: '테스트 줄새우' });
  const closePhotos = dialog.getByRole('button', { name: '사진 닫기' });
  for (const viewport of [{ width: 1440, height: 900 }, { width: 320, height: 740 }, { width: 640, height: 360 }]) {
    await page.setViewportSize(viewport);
    await openPhotos.click();
    const closeIcon = closePhotos.locator('img');
    assert.match(await closeIcon.getAttribute('src'), /ui-close\.svg/);
    assert.equal(await closeIcon.evaluate(async icon => { await icon.decode(); return icon.width; }), 24);
    const images = dialog.getByRole('img');
    await images.nth(1).waitFor();
    const layout = await dialog.evaluate(async modal => {
      const gallery = modal.querySelector('.viewer-photo-gallery');
      const images = [...gallery.querySelectorAll('img')];
      await Promise.all(images.map(image => image.decode()));
      const detailButton = modal.querySelector('.viewer-photo-detail');
      const closeButton = modal.querySelector('.photo-dialog-close');
      const detail = detailButton.getBoundingClientRect();
      const close = closeButton.getBoundingClientRect();
      return {
        modal: modal.getBoundingClientRect().toJSON(),
        actionSizes: [detail, close].map(({ width, height }) => [width, height]),
        actionBorders: [detailButton, closeButton].map(button => getComputedStyle(button).borderTop),
        actionGap: close.left - detail.right,
        actionCenterOffset: Math.abs(detail.top + detail.height / 2 - (close.top + close.height / 2)),
        hasHorizontalScroll: modal.scrollWidth > modal.clientWidth || gallery.scrollWidth > gallery.clientWidth,
        galleryScrolls: gallery.scrollHeight > gallery.clientHeight,
        photos: images.map(image => ({
          ratio: image.width / image.height,
          originalRatio: image.naturalWidth / image.naturalHeight,
          fitsWidth: image.width <= gallery.clientWidth,
        })),
      };
    });
    const { x, y, width, height } = layout.modal;
    assert.ok(Math.abs(x + width / 2 - viewport.width / 2) < 1);
    assert.ok(Math.abs(y + height / 2 - viewport.height / 2) < 1);
    assert.ok(x >= 0 && y >= 0 && x + width <= viewport.width && y + height <= viewport.height);
    assert.deepEqual(layout.actionSizes, [[44, 44], [44, 44]]);
    assert.equal(layout.actionBorders[0], layout.actionBorders[1]);
    assert.match(layout.actionBorders[0], /^1px solid/);
    assert.equal(layout.actionGap, 8);
    assert.ok(layout.actionCenterOffset < 1);
    assert.equal(layout.hasHorizontalScroll, false);
    assert.ok(layout.photos[0].originalRatio > 1 && layout.photos[1].originalRatio < 1);
    for (const photo of layout.photos) {
      assert.ok(photo.fitsWidth);
      assert.ok(Math.abs(photo.ratio - photo.originalRatio) < .02);
    }
    if (viewport.height === 360) {
      assert.equal(layout.galleryScrolls, true);
      const closeTop = (await closePhotos.boundingBox()).y;
      await dialog.locator('.viewer-photo-gallery').evaluate(gallery => { gallery.scrollTop = gallery.scrollHeight; });
      assert.equal((await closePhotos.boundingBox()).y, closeTop);
    }
    await closePhotos.click();
    await dialog.waitFor({ state: 'hidden' });
  }
});

test('logged-out demo animates distinct specimens across all three tanks without API requests', { timeout: 45_000 }, async t => {
  const { origin, apiRequests } = await startFixture(t);
  const browser = await openBrowser(t);
  const page = await browser.newPage({ reducedMotion: 'no-preference' });
  await page.goto(origin + '/?preview=aquarium');

  await page.setViewportSize({ width: 1840, height: 1000 });
  const tankView = page.locator('#tank-view');
  const editorLogin = page.getByRole('link', { name: '편집자 로그인', exact: true });
  await tankView.waitFor();
  assert.equal(await editorLogin.count(), 0);
  const normalTank = await tankView.boundingBox();
  const normalScene = await page.locator('#tank-freshwater').boundingBox();
  assert.ok(normalTank.width > 1300);
  assert.ok(Math.abs(normalScene.width / normalScene.height - 1.6) < .01);
  assert.ok(await page.locator('.tank-plate-frame').evaluate(plate => plate.getBoundingClientRect().bottom <= innerHeight));

  await page.getByRole('button', { name: '수조 전체화면' }).click();
  await page.waitForFunction(() => {
    const tank = document.getElementById('tank-view');
    const { width, height } = tank.getBoundingClientRect();
    return tank.hasAttribute('data-expanded') && width >= innerWidth - 1 && height >= innerHeight - 1;
  });
  await page.getByRole('button', { name: '전체화면 닫기' }).click();
  await page.waitForFunction(() => !document.getElementById('tank-view').hasAttribute('data-expanded'));
  assert.equal((await tankView.boundingBox()).width, normalTank.width);

  for (const [tank, expectedCount] of Object.entries({ freshwater: 5, brackish: 3, marine: 4 })) {
    await page.locator(`button[data-tank="${tank}"]`).click();
    const selector = `#tank-${tank} .creature-link`;
    const scene = page.locator('#tank-' + tank);
    assert.equal(await scene.isVisible(), true);
    await page.waitForFunction(({ selector, expectedCount }) => {
      const specimens = [...document.querySelectorAll(selector)];
      return specimens.length === expectedCount && specimens.every(specimen =>
        specimen.style.visibility !== 'hidden' && specimen.querySelector('img').naturalWidth > 0);
    }, { selector, expectedCount });
    const specimens = page.locator(selector);
    assert.equal(new Set(await specimens.evaluateAll(actors => actors.map(actor => actor.getAttribute('aria-label')))).size, expectedCount);
    const positions = await specimens.evaluateAll(actors => actors.map(actor => actor.style.getPropertyValue('--actor-x')));
    await page.waitForFunction(({ selector, positions }) => [...document.querySelectorAll(selector)].some((actor, index) =>
      Math.abs(parseFloat(actor.style.getPropertyValue('--actor-x')) - parseFloat(positions[index])) > .1), { selector, positions });
    await specimens.first().press('Enter');
    const photo = page.locator('#viewer-photo-dialog');
    await photo.waitFor();
    await photo.locator('.viewer-photo-gallery img').waitFor();
    const close = photo.getByRole('button', { name: '사진 닫기' });
    const closeIcon = close.locator('img');
    assert.match(await closeIcon.getAttribute('src'), /ui-close\.svg/);
    assert.equal(await closeIcon.evaluate(async icon => { await icon.decode(); return icon.width; }), 24);
    await photo.getByRole('link', { name: '표본 상세 페이지 보기' }).click();
    await page.waitForURL(url => url.pathname === '/specimen.html' && url.searchParams.get('preview') === 'catalog');
    await page.locator('#identity-section').waitFor();
    await page.locator('#taxonomy-section').waitFor();
    await page.locator('#habitat-section').waitFor();
    await page.locator('#registered-gallery img').waitFor();
    assert.equal(await page.getByRole('button', { name: '정보 수정' }).count(), 0);
    await page.getByRole('link', { name: '수조 홈' }).click();
    await page.waitForURL(url => url.searchParams.get('preview') === 'aquarium' && url.searchParams.get('tank') === tank);
    await tankView.waitFor();
    assert.equal(await editorLogin.count(), 0);
  }

  assert.equal(await page.locator('#mine-link').count(), 0);
  const trigger = page.getByRole('button', { name: '연구자', exact: true });
  await page.setViewportSize({ width: 320, height: 640 });
  assert.equal(await trigger.innerText(), '');
  await trigger.locator('.icon-person').waitFor();
  await trigger.click();
  const profile = page.getByRole('dialog', { name: '예시 연구자' });
  await profile.getByText('RESEARCHER', { exact: true }).waitFor();
  assert.equal(await profile.evaluate(dialog => getComputedStyle(dialog, '::backdrop').backgroundColor), 'rgba(23, 42, 52, 0.4)');
  const profileBox = await profile.boundingBox();
  assert.ok(profileBox.x >= 0 && profileBox.x + profileBox.width <= 320);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320);
  assert.equal(await profile.locator('.researcher-avatar img').getAttribute('src'), 'assets/researcher-diver-helmet.png');
  assert.equal(await profile.locator('[data-researcher-affiliation]').isVisible(), false);
  assert.equal(await profile.locator('.researcher-contacts').isVisible(), false);
  await profile.getByRole('button', { name: '연구자 정보 닫기' }).click();
  assert.equal(await page.getByRole('link', { name: '개체 추가' }).count(), 0);
  await page.getByRole('link', { name: '표본 도감' }).click();
  await page.getByText('예시 표본', { exact: true }).waitFor();
  const waterFilter = page.getByRole('group', { name: '서식지별 표본 보기' });
  await waterFilter.getByRole('button', { name: '기수' }).click();
  assert.equal(await page.locator('.catalog-section:visible').count(), 1);
  await page.getByRole('region', { name: '기수', exact: true }).getByRole('link', { name: /칠게/ }).waitFor();
  await waterFilter.getByRole('button', { name: '전체' }).click();
  assert.equal(await page.locator('.catalog-nav .hamburger-icon').count(), 0);
  assert.equal(await page.locator('#catalog-mine').count(), 0);
  assert.equal(await page.getByRole('button', { name: '연구자', exact: true }).count(), 0);
  const overview = page.locator('#compare');
  const conversion = page.locator('#engine');
  assert.equal(await overview.locator('.tank-overview').isVisible(), false);
  assert.equal(await conversion.locator('.section-copy').isVisible(), false);
  await overview.locator('summary').click();
  for (const name of ['담수 수조', '기수 수조', '해수 수조']) {
    await overview.getByRole('region', { name, exact: true }).locator('.creature-link').first().waitFor();
  }
  await overview.locator('summary').click();
  assert.equal(await overview.locator('.tank-overview').isVisible(), false);
  await conversion.locator('summary').click();
  await conversion.locator('.section-copy').waitFor();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth));
  await page.goto(origin + '/mine.html?preview=account&back=lab&from=marine');
  await page.waitForURL(url => url.pathname === '/lab.html' && url.searchParams.get('preview') === 'catalog');
  assert.equal(new URL(page.url()).searchParams.get('from'), 'marine');
  await page.setViewportSize({ width: 1100, height: 800 });
  const search = page.getByRole('searchbox', { name: '국명 또는 학명 검색' });
  const freshwater = page.getByRole('region', { name: '담수', exact: true });
  const crab = freshwater.getByRole('link', { name: /일본민물게/ });
  const pagination = freshwater.getByRole('navigation', { name: '담수 도감 페이지' });
  const sizes = selector => page.locator(selector).evaluateAll(elements => elements.map(element => {
    const { width, height } = element.getBoundingClientRect();
    return { width, height };
  }));
  const cardSizes = () => sizes('.catalog-grid .card:not(.catalog-placeholder)');
  await page.getByText('예시 표본', { exact: true }).waitFor();
  await crab.waitFor();
  for (const width of [390, 1100]) {
    await page.setViewportSize({ width, height: 800 });
    const cards = await cardSizes();
    // 담수 5종은 한 페이지에 4장까지 보여 주므로 첫 화면은 4 + 3 + 4장입니다.
    assert.equal(cards.length, 11);
    for (const size of cards) {
      assert.ok(Math.abs(size.width - cards[0].width) < .05);
      assert.ok(Math.abs(size.height - cards[0].height) < .05);
    }
  }
  const [expectedSize] = await cardSizes();
  await search.fill('일본민물게');
  await page.getByText("'일본민물게' 검색 결과 1건", { exact: true }).waitFor();
  assert.equal(await crab.locator('mark').textContent(), '일본민물게');
  const [searchResultSize] = await cardSizes();
  assert.ok(Math.abs(searchResultSize.width - expectedSize.width) < .05);
  assert.ok(Math.abs(searchResultSize.height - expectedSize.height) < .05);
  assert.equal(await freshwater.locator('.catalog-count').textContent(), '1건');
  assert.equal(await pagination.count(), 0);
  const columns = await page.locator('.catalog-groups > section').evaluateAll(sections => sections.map(section => {
    const { x, y, height } = section.getBoundingClientRect();
    const slotHeight = section.querySelector('.catalog-pagination-slot').getBoundingClientRect().height;
    return { x, y, height, slotHeight, opacity: getComputedStyle(section).opacity };
  }));
  assert.equal(columns.length, 3);
  assert.ok(columns[0].x < columns[1].x && columns[1].x < columns[2].x);
  assert.ok(columns.every(column => column.y === columns[0].y && column.height === columns[0].height && column.slotHeight > 0));
  assert.deepEqual(columns.map(column => column.opacity), ['1', '0.55', '0.55']);
  assert.deepEqual(await page.locator('.catalog-empty:visible').allTextContents(), ['결과 없음', '결과 없음']);

  await page.getByRole('button', { name: '검색어 지우기' }).click();
  assert.equal(await search.inputValue(), '');
  await page.getByText('예시 표본', { exact: true }).waitFor();
  await crab.click();
  await page.getByRole('heading', { name: '일본민물게' }).waitFor();
  assert.equal(await page.locator('#reference-record').getAttribute('href'),
    'https://www.jstage.jst.go.jp/article/crustacea/53/0/53_53/_article');
  await page.getByRole('link', { name: '수조 홈' }).click();
  await page.waitForURL(url => url.searchParams.get('preview') === 'aquarium');
  await tankView.waitFor();
  assert.equal(await editorLogin.count(), 0);
  assert.deepEqual(apiRequests, []);

  await page.goto(origin + '/');
  const homeUrl = page.url();
  await page.getByRole('heading', { name: '예시 수조', exact: true }).waitFor();
  await page.locator('#tank-freshwater .creature-link').first().waitFor();
  assert.equal(await page.locator('#tank-menu').count(), 0);
  const catalog = page.getByRole('link', { name: '표본 도감' });
  await catalog.locator('.icon-book').waitFor();
  await page.getByRole('button', { name: '연구자', exact: true }).click();
  await profile.waitFor();
  assert.equal(page.url(), homeUrl);
  assert.equal(page.context().pages().length, 1);
  await page.keyboard.press('Escape');
  await profile.waitFor({ state: 'hidden' });
  await editorLogin.waitFor();
  assert.deepEqual(apiRequests, ['/api/session']);

  await page.goto(origin + '/lab.html?from=freshwater');
  await page.getByText('예시 표본', { exact: true }).waitFor();
  assert.equal(await page.getByRole('link', { name: '개체 추가' }).count(), 0);
  assert.equal(await page.getByRole('link', { name: '마이페이지' }).count(), 0);
  assert.deepEqual(apiRequests, ['/api/session', '/api/session']);
});
