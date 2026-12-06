import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { accounts, otp, startFixture } from './fixture.js';

async function openBrowser(t) {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  return browser;
}

async function signIn(page, origin, account) {
  await page.goto(origin + '/mine');
  await page.locator('#mine-menu summary').click();
  await page.locator('#mine-login-open').click();
  await page.locator('#mine-login-email').fill(account.email);
  await page.locator('#mine-send-code').click();
  await page.locator('#mine-login-code').fill(otp);
  await page.locator('#mine-verify-code').click();
  await page.locator('#mine-login-dialog').waitFor({ state: 'hidden' });
  await page.locator('#mine-email-logout').waitFor({ state: 'visible' });
}

test('two independent browsers can sign in, register a photo and reopen the same account records', { timeout: 60_000 }, async t => {
  const { origin } = await startFixture(t);
  const browser = await openBrowser(t);
  const owner = await browser.newPage();
  const secondDevice = await browser.newPage();
  const otherAccount = await browser.newPage();
  const visitor = await browser.newPage();

  await signIn(owner, origin, accounts.alice);
  await owner.locator('#mine-tank-title').fill('나의 담수 수조');
  await owner.locator('#mine-title-save').click();
  await owner.waitForFunction(() => document.querySelector('#mine-title-save').disabled === false);
  await owner.locator('#mine-menu summary').click();
  await owner.locator('#mine-add').click();
  await owner.locator('#specimen-photo').setInputFiles(fileURLToPath(
    new URL('../public/assets/photos/paucidens-wu-2019-fig3.jpg', import.meta.url)));
  await owner.locator('#continue-registration').click();
  await owner.locator('input[name=name]').fill('테스트 줄새우');
  await owner.locator('input[name=scientific]').fill('Palaemon paucidens');
  await owner.locator('textarea[name=traits]').fill('비공개 동정 기록');
  await owner.locator('#place-specimen').click();
  await owner.waitForURL('**/?tank=freshwater**');
  await owner.locator('#tank-freshwater a.creature-link').waitFor();

  await signIn(secondDevice, origin, accounts.alice);
  assert.notEqual(
    (await owner.context().cookies()).find(cookie => cookie.name === '__Host-aquadex').value,
    (await secondDevice.context().cookies()).find(cookie => cookie.name === '__Host-aquadex').value,
  );
  await secondDevice.waitForFunction(() => document.querySelector('#mine-tank-title').value === '나의 담수 수조');
  await secondDevice.getByRole('link', { name: /테스트 줄새우/ }).click();
  await secondDevice.waitForFunction(() => Array.from(document.images).some(image =>
    image.getAttribute('src')?.includes('/api/specimens/') && image.complete && image.naturalWidth > 0));
  assert.match(await secondDevice.locator('#identity-points').textContent(), /비공개 동정 기록/);

  await signIn(otherAccount, origin, accounts.bob);
  await otherAccount.waitForFunction(() => document.querySelector('#mine-tank-title').value === '기존 수조');
  assert.equal(await otherAccount.getByText('테스트 줄새우').count(), 0);
  await otherAccount.goto(secondDevice.url());
  await otherAccount.locator('#unknown-specimen').waitFor();

  await owner.goto(origin + '/mine');
  assert.match(await owner.locator('#mine-share-scope').textContent(), /사진/);
  await owner.locator('#mine-share-toggle').click();
  await owner.locator('#mine-share-url').waitFor({ state: 'visible' });
  const sharedUrl = await owner.locator('#mine-share-url').inputValue();
  await visitor.goto(sharedUrl);
  await visitor.getByRole('button', { name: '테스트 줄새우 사진 보기' }).click();
  const dialog = visitor.getByRole('dialog', { name: '테스트 줄새우' });
  await dialog.getByRole('img', { name: '테스트 줄새우 표본 사진 1' }).waitFor();
  await visitor.waitForFunction(() => document.querySelector('#viewer-photo-gallery img')?.naturalWidth > 0);
  assert.equal(await visitor.getByText('비공개 동정 기록').count(), 0);
  assert.equal(await visitor.locator('#mine-link').isVisible(), false);
  assert.equal(await visitor.context().cookies().then(cookies => cookies.length), 0);
  await dialog.getByRole('button', { name: '사진 닫기' }).click();
  await dialog.waitFor({ state: 'hidden' });
  await owner.getByRole('button', { name: '관람 링크 끄기' }).click();
  await owner.getByText('관람 링크를 껐어요.').waitFor();
  await visitor.reload();
  await visitor.getByText('관람 링크를 사용할 수 없어요.').waitFor();
});

test('logged-out demo animates distinct specimens across all three tanks without API requests', { timeout: 45_000 }, async t => {
  const { origin, apiRequests } = await startFixture(t);
  const browser = await openBrowser(t);
  const page = await browser.newPage({ reducedMotion: 'no-preference' });
  await page.goto(origin + '/?preview=aquarium');

  for (const [tank, expectedCount] of Object.entries({ freshwater: 4, brackish: 2, marine: 3 })) {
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
  }

  await page.getByRole('link', { name: '마이페이지' }).click();
  await page.getByRole('heading', { name: '등록 개체 · 예시' }).waitFor();
  assert.equal(await page.locator('#mine-email-logout').isVisible(), false);
  await page.getByRole('link', { name: '수조 홈' }).click();
  assert.equal(new URL(page.url()).searchParams.get('preview'), 'aquarium');
  assert.deepEqual(apiRequests, []);
});
