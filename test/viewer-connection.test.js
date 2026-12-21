import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright';
import { startFixture } from './fixture.js';

// Everyone but the editor sees the tank through its shared link, so an outage has to read well there too.
const hash = '#view=' + 'a'.repeat(32);
const names = { freshwater: ['줄새우', '가재'], brackish: ['칠게'], marine: ['무늬발게', '풀게', '꽃게', '민꽃게', '범게'] };
const cards = '.catalog-grid .card:not([aria-hidden="true"]) .catalog-specimen:visible';

async function openShared(t) {
  const { origin } = await startFixture(t);
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
  page.setDefaultTimeout(8000);
  const errors = [];
  const asked = [];
  page.on('pageerror', error => errors.push(error.message));
  t.after(() => assert.deepEqual(errors, []));
  let index = 0;
  const stock = Object.fromEntries(Object.entries(names).map(([tank, list]) => [tank, list.map(name => ({
    revision: '00000000-0000-4000-8000-' + String(++index).padStart(12, '0'),
    sprite: '/assets/specimens/paucidens.png', photoCount: 0, displaySize: 100, details: { name, scientific: '' },
  }))]));
  const server = { state: 'ok' };
  page.on('request', request => {
    const { pathname } = new URL(request.url());
    if (pathname.startsWith('/api/')) asked.push(pathname);
  });
  await page.route(origin + '/api/viewer', route => {
    if (server.state === 'down') return route.fulfill({ status: 503, json: { error: '일시적인 장애' } });
    if (server.state === 'offline') return route.abort('internetdisconnected');
    if (server.state === 'revoked') return route.fulfill({ status: 404, json: { error: '공유 링크를 사용할 수 없어요.' } });
    return route.fulfill({ json: { tag: 'b'.repeat(32), title: '연구자의 수조', researcher: { name: '연구자' }, stock } });
  });
  // A change of hash alone does not load the page again.
  const open = async path => {
    await page.goto('about:blank');
    await page.goto(origin + path + hash);
  };
  const comeBack = () => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  return { page, server, stock, asked, open, comeBack, notice: page.locator('#connection-notice'), retry: page.getByRole('button', { name: '다시 시도' }) };
}

test('a shared tank and catalog out of reach can be asked for again, and offer no examples', { timeout: 40_000 }, async t => {
  const { page, server, asked, open, notice, retry } = await openShared(t);
  for (const [path, message, shown] of [
    ['/', '수조를 불러오지 못했어요.', '#tank-view'],
    ['/lab.html', '표본을 불러오지 못했어요.', cards],
  ]) {
    for (const failure of ['down', 'offline']) {
      server.state = failure;
      await open(path);
      await notice.getByText(message, { exact: true }).waitFor();
      assert.equal(await notice.getByRole('link').count(), 0);
      assert.equal(await page.getByText(/예시|내 도감|로그인/).filter({ visible: true }).count(), 0);
      assert.equal(await page.locator(shown).first().isVisible(), false);
      server.state = 'ok';
      await retry.click();
      await page.locator(shown).first().waitFor();
      assert.equal(await notice.isVisible(), false);
      assert.equal(new URL(page.url()).hash, hash);
    }
  }
  assert.deepEqual([...new Set(asked)], ['/api/viewer']);
});

test('a shared tank stays in view through an outage, but not once its link is withdrawn', { timeout: 40_000 }, async t => {
  const { page, server, open, comeBack, notice, retry } = await openShared(t);
  for (const [path, message, shown] of [
    ['/', '최신 수조를 불러오지 못했어요. 앞서 불러온 모습이에요.', '#tank-view'],
    ['/lab.html', '최신 표본을 불러오지 못했어요. 앞서 불러온 표본이에요.', cards],
  ]) {
    server.state = 'ok';
    await open(path);
    await page.locator(shown).first().waitFor();
    server.state = 'down';
    await comeBack();
    await notice.getByText(message).waitFor();
    assert.equal(await page.locator(shown).first().isVisible(), true);
    server.state = 'revoked';
    await retry.click();
    await page.getByText('공유 링크를 사용할 수 없어요.').waitFor();
    assert.equal(await notice.isVisible(), false);
    assert.equal(await page.locator(shown).first().isVisible(), false);
    assert.equal(await page.locator('.creature-link').count(), 0);
  }
});

test('a shared catalog keeps its search and link through a specimen and back', { timeout: 40_000 }, async t => {
  const { page, server, stock, open, notice, retry } = await openShared(t);
  await open('/lab.html');
  await page.locator('button[data-filter="marine"]').click();
  await page.getByRole('searchbox').fill('무늬발게');
  assert.equal(await page.locator('#catalog-search-status').textContent(), "'무늬발게' 검색 결과 1건");
  for (const back of [() => page.locator('#specimen-lab').click(), () => page.goBack()]) {
    await page.locator(cards).click();
    await page.getByRole('heading', { name: '무늬발게' }).waitFor();
    await back();
    await page.locator(cards).waitFor();
    assert.equal(await page.getByRole('searchbox').inputValue(), '무늬발게');
    assert.equal(await page.locator('button[data-filter="marine"]').getAttribute('aria-pressed'), 'true');
    assert.equal(new URL(page.url()).hash, hash);
  }

  server.state = 'down';
  await open('/specimen.html?from=marine&id=' + stock.marine[0].revision);
  await notice.getByText('표본을 불러오지 못했어요.').waitFor();
  assert.equal(await page.locator('#unknown-specimen').isVisible(), false);
  server.state = 'ok';
  await retry.click();
  await page.getByRole('heading', { name: '무늬발게' }).waitFor();
});

test('the copy of a shared tank kept in the browser goes when its link is withdrawn, not in an outage', { timeout: 40_000 }, async t => {
  const { page, server, stock, open, notice } = await openShared(t);
  const kept = () => page.evaluate(async () => (await (await caches.open('aquadex-viewer')).keys()).length);
  const refused = page.getByText('공유 링크를 사용할 수 없어요.');
  for (const [path, withdrawn] of [
    ['/', refused],
    ['/lab.html', refused],
    ['/specimen.html?from=marine&id=' + stock.marine[0].revision, page.locator('#unknown-specimen')],
  ]) {
    server.state = 'ok';
    await open('/lab.html');
    await page.locator(cards).first().waitFor();
    await page.waitForFunction(async () => (await (await caches.open('aquadex-viewer')).keys()).length === 1);
    server.state = 'down';
    await open(path);
    await notice.waitFor();
    assert.equal(await kept(), 1);
    server.state = 'revoked';
    await open(path);
    await withdrawn.waitFor();
    assert.equal(await kept(), 0);
  }
});
