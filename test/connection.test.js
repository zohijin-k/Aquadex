import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { startFixture } from './fixture.js';

const names = {
  freshwater: ['줄새우', '징거미새우', '가재', '민물게', '새뱅이'],
  brackish: ['칠게', '농게'],
  marine: ['무늬발게', '풀게', '꽃게', '민꽃게', '범게', '무늬발게 둘째'],
};

function stock() {
  let index = 0;
  return Object.fromEntries(Object.entries(names).map(([tank, list]) => [tank, list.map(name => {
    const id = '00000000-0000-4000-8000-' + String(++index).padStart(12, '0');
    return { id, revision: id, sprite: '/assets/specimens/paucidens.png', photoCount: 0, displaySize: 100, gallery: [], details: { name, scientific: '' } };
  })]));
}

// A signed-in editor whose server can be made to fail: 'down' answers 503, 'offline' never answers,
// 'silent' holds the request.
async function openSite(t, { width = 390, height = 844 } = {}) {
  const { origin } = await startFixture(t);
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width, height }, reducedMotion: 'reduce' });
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  t.after(() => assert.deepEqual(errors, []));
  const server = { session: 'ok', stock: 'ok', signedIn: true, records: stock(), sessions: 0, accountKey: 'alice' };
  const answer = (route, state, json) => {
    if (state === 'down') return route.fulfill({ status: 503, json: { error: '일시적인 장애' } });
    if (state === 'offline') return route.abort('internetdisconnected');
    if (state === 'silent') return undefined;
    return route.fulfill({ json });
  };
  await page.route(origin + '/api/session', route => {
    server.sessions++;
    return answer(route, server.session, server.signedIn
      ? { authenticated: true, name: 'Alice', email: 'alice@example.test', accountKey: server.accountKey } : { authenticated: false });
  });
  await page.route(origin + '/api/specimens', route => answer(route, server.stock, server.records));
  await page.route(origin + '/api/aquarium', route => answer(route, server.stock, { title: '나의 수조' }));
  const signedInBefore = async () => {
    await page.goto(origin + '/lab.html');
    await page.getByRole('link', { name: '개체 추가' }).waitFor();
  };
  const comeBack = () => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  return { origin, page, server, comeBack, signedInBefore, notice: page.locator('#connection-notice'), retry: page.getByRole('button', { name: '다시 시도' }) };
}

const cards = '.catalog-grid .card:not([aria-hidden="true"]) .catalog-specimen:visible';
const status = page => page.locator('#catalog-search-status').textContent();

test('a catalog that cannot tell who is signed in says so instead of showing the examples', { timeout: 40_000 }, async t => {
  const { origin, page, server, comeBack, signedInBefore, notice, retry } = await openSite(t);
  await signedInBefore();
  for (const failure of ['down', 'offline']) {
    server.session = failure;
    await page.goto(origin + '/lab.html');
    await notice.getByText('내 도감에 연결하지 못했어요.').waitFor();
    assert.equal(await page.locator(cards).count(), 0);
    assert.equal(await page.getByText('예시 표본', { exact: true }).count(), 0);
    assert.equal(await page.locator('.catalog-loading-card:visible').count(), 0);
    assert.equal(await page.getByRole('link', { name: '개체 추가' }).count(), 0);

    const asked = server.sessions;
    await retry.click();
    await page.waitForFunction(() => document.querySelector('#connection-notice button').textContent === '다시 시도');
    assert.equal(server.sessions, asked + 1);
    assert.equal(await notice.isVisible(), true);

    server.session = 'ok';
    await (failure === 'down' ? retry.click() : comeBack());
    await page.locator(cards).first().waitFor();
    assert.equal(await notice.isVisible(), false);
    assert.equal(await page.getByRole('link', { name: '개체 추가' }).isVisible(), true);
  }

  server.session = 'down';
  await page.goto(origin + '/lab.html');
  await page.getByRole('link', { name: '예시 도감 보기' }).click();
  await page.getByText('예시 표본', { exact: true }).waitFor();
});

test('a server that recovers leads back to the own tank and catalog, not to the examples', { timeout: 40_000 }, async t => {
  const { origin, page, server, signedInBefore, notice, retry } = await openSite(t);
  await signedInBefore();
  server.session = 'down';
  await page.goto(origin + '/');
  await notice.getByText('내 도감에 연결하지 못했어요.').waitFor();
  assert.equal(await page.getByRole('link', { name: '예시 수조 보기' }).isVisible(), true);
  assert.equal(await page.locator('#tank-view').isVisible(), false);
  assert.equal(await page.locator('#tank-sign-in').isVisible(), false);
  server.session = 'ok';
  await retry.click();
  await page.getByRole('heading', { name: '나의 수조' }).waitFor();
  await page.locator('#tank-view').waitFor();
  assert.equal(await notice.isVisible(), false);
  assert.equal(new URL(await page.locator('#catalog-link').evaluate(link => link.href)).searchParams.has('preview'), false);
});

test('visitors see the examples whether or not the server answers, and only the editor hears of a failure', { timeout: 40_000 }, async t => {
  const { origin, page, server, signedInBefore, notice } = await openSite(t);
  server.signedIn = false;
  await page.goto(origin + '/lab.html');
  await page.getByText('예시 표본', { exact: true }).waitFor();
  assert.equal(await notice.isVisible(), false);
  for (const failure of ['down', 'offline']) {
    server.session = failure;
    await page.goto(origin + '/lab.html');
    await page.getByText('예시 표본', { exact: true }).waitFor();
    assert.equal(await notice.isVisible(), false);
    await page.goto(origin + '/');
    await page.getByRole('heading', { name: '예시 수조', exact: true }).waitFor();
    assert.equal(await notice.isVisible(), false);
  }

  // Once the editor's session has ended, this browser is a visitor's again.
  server.session = 'ok';
  server.signedIn = true;
  await signedInBefore();
  server.signedIn = false;
  await page.goto(origin + '/lab.html');
  await page.getByText('예시 표본', { exact: true }).waitFor();
  server.session = 'down';
  await page.goto(origin + '/lab.html');
  await page.getByText('예시 표본', { exact: true }).waitFor();
  assert.equal(await notice.isVisible(), false);

  server.session = 'ok';
  server.signedIn = true;
  await signedInBefore();
  await page.clock.install();
  server.session = 'silent';
  await page.goto(origin + '/lab.html');
  await page.locator('.catalog-loading-card').first().waitFor();
  assert.equal(await notice.isVisible(), false);
  await page.clock.runFor(10_500);
  await notice.getByText('내 도감에 연결하지 못했어요.').waitFor();
});

test('specimens already shown stay when they cannot be read again', { timeout: 40_000 }, async t => {
  const { origin, page, server, comeBack, notice, retry } = await openSite(t);
  await page.goto(origin + '/lab.html');
  await page.locator(cards).first().waitFor();
  const shown = await page.locator(cards).count();
  server.stock = 'down';
  await comeBack();
  await notice.getByText('최신 표본을 불러오지 못했어요. 앞서 불러온 표본이에요.').waitFor();
  assert.equal(await page.locator(cards).count(), shown);
  server.stock = 'ok';
  server.records.freshwater.pop();
  server.records.freshwater.pop();
  await retry.click();
  await notice.waitFor({ state: 'hidden' });
  assert.equal(await page.locator(cards).count(), shown - 1);

  await page.goto(origin + '/');
  await page.locator('#tank-view').waitFor();
  server.stock = 'offline';
  await comeBack();
  await notice.getByText('최신 수조를 불러오지 못했어요. 앞서 불러온 모습이에요.').waitFor();
  assert.equal(await page.locator('#tank-view').isVisible(), true);
  assert.equal(await page.locator('#tank-owner-title').textContent(), '나의 수조');

  // Another account's catalog is not kept: the page starts again.
  server.stock = 'ok';
  await page.goto(origin + '/lab.html');
  await page.locator(cards).first().waitFor();
  server.accountKey = 'bob';
  server.stock = 'down';
  await Promise.all([page.waitForEvent('load'), comeBack()]);
  await notice.getByText('표본을 불러오지 못했어요.', { exact: true }).waitFor();
  assert.equal(await page.locator(cards).count(), 0);
});

test('a specimen that could not be read is not called missing', { timeout: 30_000 }, async t => {
  const { origin, page, server, notice, retry } = await openSite(t);
  const [specimen] = server.records.marine;
  server.stock = 'down';
  await page.goto(origin + '/specimen.html?from=marine&id=' + specimen.id);
  await notice.getByText('표본을 불러오지 못했어요.').waitFor();
  assert.equal(await page.locator('#unknown-specimen').isVisible(), false);
  server.stock = 'ok';
  await retry.click();
  await page.getByRole('heading', { name: '무늬발게' }).waitFor();
  assert.equal(await notice.isVisible(), false);

  await page.goto(origin + '/specimen.html?from=marine&id=gone');
  await page.locator('#unknown-specimen').waitFor();
  assert.equal(await notice.isVisible(), false);
});

test('a search keeps the habitat, and its count is of the cards in view', { timeout: 40_000 }, async t => {
  const { origin, page } = await openSite(t);
  await page.goto(origin + '/lab.html');
  const search = page.getByRole('searchbox');
  const filter = name => page.locator('#catalog-water-filter').getByRole('button', { name });
  const agree = async (query, count) => {
    assert.equal(await status(page), "'" + query + "' 검색 결과 " + count + '건');
    assert.equal(await page.locator(cards).count(), count);
  };
  await filter('해수').click();
  await search.fill('무늬발게');
  assert.equal(await filter('해수').getAttribute('aria-pressed'), 'true');
  await agree('무늬발게', 2);
  for (const name of ['담수', '기수']) {
    await filter(name).click();
    await agree('무늬발게', 0);
    await page.getByText(name + '에서 찾은 표본이 없어요.').waitFor();
  }
  // Choosing first or searching first comes to the same.
  await search.fill('');
  await search.fill('무늬발게');
  await agree('무늬발게', 0);

  // Wide enough for all the habitats side by side, there is no choice between them to count by.
  await page.setViewportSize({ width: 1366, height: 890 });
  await page.waitForFunction(() => document.querySelector('#catalog-search-status').textContent.endsWith(' 2건'));
  await agree('무늬발게', 2);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: '해수에서 2건 보기' }).click();
  await agree('무늬발게', 2);
  assert.equal(await filter('해수').evaluate(button => button === document.activeElement), true);

  await page.getByRole('button', { name: '검색어 지우기' }).click();
  assert.equal(await filter('해수').getAttribute('aria-pressed'), 'true');
  assert.equal(await page.locator(cards).count(), 4);
  await filter('기수').click();
  await search.fill('세상에 없는 게');
  await agree('세상에 없는 게', 0);
  assert.equal(await page.locator('.catalog-empty button').count(), 0);
});

for (const width of [390, 1366]) {
  test('coming back from a specimen finds the catalog as it was left, ' + width + 'px wide', { timeout: 40_000 }, async t => {
    const { origin, page, server } = await openSite(t, { width });
    const narrow = width < 650;
    const search = page.getByRole('searchbox');
    const focused = () => page.evaluate(() => document.activeElement.textContent.trim());
    await page.goto(origin + '/lab.html');
    await page.locator(cards).first().waitFor();
    if (narrow) await page.locator('button[data-filter="marine"]').click();
    await search.fill('게');
    const marine = page.getByRole('region', { name: '해수', exact: true });
    await marine.getByRole('button', { name: '다음' }).click();
    // Newest first: the second page ends with the first one registered.
    const card = marine.getByRole('link', { name: '무늬발게', exact: true });

    for (const back of [() => page.locator('#specimen-lab').click(), () => page.goBack()]) {
      await card.click();
      await page.getByRole('heading', { name: '무늬발게' }).waitFor();
      await back();
      await card.waitFor();
      assert.equal(await search.inputValue(), '게');
      if (narrow) assert.equal(await page.locator('button[data-filter="marine"]').getAttribute('aria-pressed'), 'true');
      assert.equal(await marine.locator('.catalog-page-number').textContent(), '2 / 2');
      assert.equal(await focused(), '무늬발게');
      assert.equal(new URL(page.url()).searchParams.has('q'), false);
    }

    // The last specimen of the page is gone: the page before it stands in.
    await card.click();
    await page.getByRole('heading', { name: '무늬발게' }).waitFor();
    server.records.marine = server.records.marine.slice(2);
    await page.locator('#specimen-lab').click();
    await marine.locator(cards).first().waitFor();
    assert.equal(await search.inputValue(), '게');
    assert.equal(await marine.locator(cards).count(), 4);

    // Another account, or coming to the catalog anew, starts it afresh.
    await marine.locator(cards).first().click();
    await page.locator('#specimen-record').waitFor();
    server.accountKey = 'bob';
    await page.locator('#specimen-lab').click();
    await page.locator(cards).first().waitFor();
    assert.equal(await search.inputValue(), '');
    await search.fill('게');
    await page.locator(cards).first().click();
    await page.locator('#specimen-record').waitFor();
    await page.goto(origin + '/lab.html');
    await page.locator(cards).first().waitFor();
    assert.equal(await search.inputValue(), '');
  });
}

test('a photo chosen before the page is ready is still taken', { timeout: 30_000 }, async t => {
  const { origin, page } = await openSite(t);
  const scriptReady = Promise.withResolvers();
  await page.route('**/convert.js?*', async route => {
    await scriptReady.promise;
    await route.continue();
  });
  await page.goto(origin + '/convert.html', { waitUntil: 'commit' });
  await page.locator('#specimen-photo').setInputFiles(fileURLToPath(
    new URL('../public/assets/photos/paucidens-wu-2019-fig3.jpg', import.meta.url)));
  assert.equal(await page.locator('#manual-tools').isVisible(), false);
  scriptReady.resolve();
  await page.locator('#manual-tools').waitFor();
  assert.equal(await page.locator('#photo-empty').isVisible(), false);
});
