import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { placeActor, separation } from '../public/aquarium-spacing.js';
import { startFixture } from './fixture.js';

const viewerHash = '#view=' + 'a'.repeat(32);
const photoPath = fileURLToPath(new URL('../public/assets/photos/paucidens-wu-2019-fig3.jpg', import.meta.url));

async function openBrowser(t) {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  return browser;
}

function specimen(index, overrides = {}) {
  return {
    id: 'tank-test-' + index,
    revision: 'tank-test-' + index,
    sprite: '/assets/specimens/paucidens.png',
    photoCount: 0,
    displaySize: 100,
    details: { name: '테스트 줄새우 ' + index, scientific: 'Palaemon paucidens' },
    ...overrides,
  };
}

function shareStock(page, origin, freshwater, { hold } = {}) {
  return page.route(origin + '/api/viewer', async route => {
    await hold;
    await route.fulfill({ json: { stock: { freshwater, brackish: [], marine: [] }, researcher: {} } });
  });
}

async function shownSpecimens(page, count) {
  await page.waitForFunction(count => {
    const shown = [...document.querySelectorAll('#tank-freshwater .creature-link')]
      .filter(link => link.style.visibility !== 'hidden');
    return shown.length === count;
  }, count);
}

test('every page shows a skeleton where its content will be until it has loaded', { timeout: 40_000 }, async t => {
  const { origin } = await startFixture(t);
  const browser = await openBrowser(t);
  const page = await browser.newPage({ reducedMotion: 'reduce' });

  // The catalog draws grey cards from the first moment, and specimens take their place.
  const catalogReady = Promise.withResolvers();
  await shareStock(page, origin, [specimen(1), specimen(2)], { hold: catalogReady.promise });
  await page.goto(origin + '/lab.html' + viewerHash);
  const loadingCards = page.locator('.catalog-loading-card');
  await loadingCards.first().waitFor();
  assert.equal(await loadingCards.count(), 12);
  assert.ok(await page.locator('#catalog-status').evaluate(status => status.classList.contains('visually-hidden')));
  catalogReady.resolve();
  await page.getByRole('region', { name: '담수', exact: true }).getByRole('link', { name: /테스트 줄새우 1/ }).waitFor();
  assert.equal(await loadingCards.count(), 0);
  await page.unrouteAll();

  // The specimen page stands a grey stage and facts in for the record, then a grey frame for each photo.
  const recordReady = Promise.withResolvers();
  const photoReady = Promise.withResolvers();
  await shareStock(page, origin, [specimen(1, { photoCount: 2 })], { hold: recordReady.promise });
  await page.route(origin + '/api/viewer/photos/**', async route => {
    await photoReady.promise;
    await route.fulfill({ path: photoPath });
  });
  await page.goto(origin + '/specimen.html?from=freshwater&id=tank-test-1' + viewerHash);
  const pageSkeleton = page.locator('#specimen-loading');
  await pageSkeleton.waitFor();
  assert.equal(await page.locator('#specimen-record').isVisible(), false);
  recordReady.resolve();
  await page.locator('#species-name').waitFor();
  assert.equal(await pageSkeleton.count(), 0);
  const photoFrames = page.locator('#registered-gallery .specimen-thumb.skeleton');
  assert.equal(await photoFrames.count(), 2);
  photoReady.resolve();
  await page.locator('#registered-gallery img').nth(1).waitFor();
  await page.waitForFunction(() => !document.querySelector('#registered-gallery .skeleton'));
  await page.unrouteAll();

  // The photo dialog holds a grey frame for each photo until it comes in.
  const dialogPhotos = Promise.withResolvers();
  await shareStock(page, origin, [specimen(1, { photoCount: 2 })]);
  await page.route(origin + '/api/viewer/photos/**', async route => {
    await dialogPhotos.promise;
    await route.fulfill({ path: photoPath });
  });
  await page.goto(origin + '/' + viewerHash);
  await page.getByRole('button', { name: '테스트 줄새우 1 사진 보기' }).click();
  const gallery = page.locator('#viewer-photo-gallery');
  await gallery.locator('.skeleton').first().waitFor();
  assert.equal(await gallery.locator('.skeleton').count(), 2);
  assert.ok(await page.locator('#viewer-photo-status').evaluate(status => status.classList.contains('visually-hidden')));
  dialogPhotos.resolve();
  await gallery.locator('img').nth(1).waitFor();
  assert.equal(await gallery.locator('.skeleton').count(), 0);
  await page.unrouteAll();

  // My page shows a grey name until the account is known.
  const sessionReady = Promise.withResolvers();
  await page.route(origin + '/api/session', async route => {
    await sessionReady.promise;
    await route.continue();
  });
  await page.goto(origin + '/mine.html');
  await page.locator('.mine-loading-name').waitFor();
  sessionReady.resolve();
  await page.getByText('로그인해 주세요').waitFor();
  assert.equal(await page.locator('#mine-account-email').isVisible(), false);
});

test('a specimen is drawn at the size set for it, whatever the number in its tank', { timeout: 30_000 }, async t => {
  const { origin } = await startFixture(t);
  const browser = await openBrowser(t);
  const page = await browser.newPage({ reducedMotion: 'reduce', viewport: { width: 1280, height: 860 } });
  const scales = [];
  for (const count of [1, 6, 14]) {
    await page.unrouteAll();
    await shareStock(page, origin, Array.from({ length: count }, (_, index) => specimen(index)));
    // A new query each time, or only the hash would change and the page would not load again.
    await page.goto(origin + '/?tank=freshwater&count=' + count + viewerHash);
    await shownSpecimens(page, count);
    scales.push(await page.locator('#tank-freshwater .creature-link').first()
      .evaluate(link => link.style.getPropertyValue('--preview-scale')));
  }
  assert.equal(new Set(scales).size, 1);
});

test('holding a specimen, or dragging it with a mouse, moves it, and a quick click still opens it', { timeout: 30_000 }, async t => {
  const { origin } = await startFixture(t);
  const browser = await openBrowser(t);
  const page = await browser.newPage({ reducedMotion: 'reduce', viewport: { width: 1280, height: 860 } });
  await shareStock(page, origin, [specimen(1, { photoCount: 1 })]);
  await page.route(origin + '/api/viewer/photos/**', route => route.fulfill({ path: photoPath }));
  await page.goto(origin + '/' + viewerHash);
  await shownSpecimens(page, 1);
  const link = page.locator('#tank-freshwater .creature-link');
  const dialog = page.locator('#viewer-photo-dialog');
  const position = () => link.evaluate(actor => parseFloat(actor.style.getPropertyValue('--actor-x')));
  const before = await position();
  const box = await link.locator('img').boundingBox();
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  const direction = before < 50 ? 1 : -1;

  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.locator('#tank-freshwater .creature-link.dragging').waitFor();
  for (let step = 1; step <= 8; step++) await page.mouse.move(x + direction * 30 * step, y);
  await page.mouse.up();
  assert.equal(await link.evaluate(actor => actor.classList.contains('dragging')), false);
  assert.ok(Math.abs(await position() - before) > 10);
  await page.waitForTimeout(450);
  assert.equal(await dialog.isVisible(), false);

  // With a mouse there is no page to scroll, so a press that moves straight away drags at once.
  const held = await position();
  const start = await link.locator('img').boundingBox();
  const startX = start.x + start.width / 2;
  const startY = start.y + start.height / 2;
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX - direction * 12, startY);
  // Taken by where it was pressed, it has not jumped to the pointer.
  assert.ok(Math.abs(await position() - held) < 2);
  for (let step = 1; step <= 8; step++) await page.mouse.move(startX - direction * 30 * step, startY);
  await page.mouse.up();
  assert.ok(Math.abs(await position() - held) > 10);
  await page.waitForTimeout(450);
  assert.equal(await dialog.isVisible(), false);

  const moved = await link.locator('img').boundingBox();
  await page.mouse.click(moved.x + moved.width / 2, moved.y + moved.height / 2);
  await dialog.waitFor();
});

test('shrimp swim by their name, their kind or a head set for them, and crabs and crayfish walk', async () => {
  const { swims } = await import('../public/aquarium-live.js');
  const named = (name, scientific = '', rest = {}) => ({ headDirection: 'none', details: { name, scientific, taxonomy: [] }, ...rest });
  for (const record of [named('생이', 'Paratya compressa'), named('', 'Paratya compressa'), named('새뱅이'), named('줄새우'),
    named('', 'Macrobrachium nipponense'), named('징거미'), named('', 'Caridina multidentata'), named('', '', { motionGroup: 'Caridea' }),
    named('가재', '', { headDirection: 'left' })]) {
    assert.equal(swims(record), true, JSON.stringify(record));
  }
  for (const record of [named('가재', 'Cambaroides similis'), named('미국가재 (유체)', 'Procambarus clarkii'), named('동남참게'),
    named('', 'Geothelphusa dehaani'), named('무늬발게', '', { headDirection: 'left' }), named('', '', { motionGroup: 'Brachyura', headDirection: 'top' })]) {
    assert.equal(swims(record), false, JSON.stringify(record));
  }
});

test('a specimen joining a full tank goes where it overlaps least', () => {
  const box = (x, y) => ({ x, y, halfWidth: 8, height: 10, from: 8, to: 92, low: 10, high: 80, swimmer: true });
  const resident = box(50, 40);
  const newcomer = box(50, 40);
  placeActor(newcomer, [resident]);
  assert.ok(separation(newcomer, resident, newcomer.x, newcomer.y, resident.x, resident.y) >= 0);

  // A walker stays on the sand, moving along it or further back on it rather than into the water.
  const walker = { x: 50, y: 3, halfWidth: 8, height: 6, from: 8, to: 92, low: 3, high: 13.5, swimmer: false };
  const crowd = Array.from({ length: 6 }, (_, index) => ({ ...walker, x: 8 + index * 16.8 }));
  placeActor(walker, crowd);
  assert.ok(walker.y >= 3 && walker.y <= 13.5);
});

test('the tank can fill the page or the whole screen, each closed the way it was opened', { timeout: 30_000 }, async t => {
  const { origin } = await startFixture(t);
  const browser = await openBrowser(t);
  const page = await browser.newPage({ reducedMotion: 'reduce', viewport: { width: 1280, height: 800 } });
  await page.goto(origin + '/?preview=aquarium');
  const tankView = page.locator('#tank-view');
  await tankView.waitFor();
  const pageFill = page.getByRole('button', { name: '수조 페이지 가득 보기' });
  const fullscreen = page.getByRole('button', { name: '수조 전체화면' });

  await pageFill.click();
  assert.equal(await tankView.getAttribute('data-expanded'), 'viewport');
  assert.equal(await page.evaluate(() => Boolean(document.fullscreenElement)), false);
  const filled = await tankView.boundingBox();
  assert.deepEqual([filled.x, filled.y, filled.width, filled.height], [0, 0, 1280, 800]);
  await page.getByRole('button', { name: '페이지 가득 보기 닫기' }).waitFor({ state: 'attached' });
  await page.keyboard.press('Escape');
  assert.equal(await tankView.getAttribute('data-expanded'), null);
  assert.equal(await page.evaluate(() => document.activeElement.id), 'tank-page-fill');

  await fullscreen.click();
  await page.waitForFunction(() => document.fullscreenElement?.id === 'tank-view');
  assert.equal(await tankView.getAttribute('data-expanded'), 'native');
  await page.getByRole('button', { name: '전체화면 닫기', exact: true }).click();
  await page.waitForFunction(() => !document.fullscreenElement && !document.getElementById('tank-view').dataset.expanded);
  assert.equal(await page.evaluate(() => document.activeElement.id), 'tank-fullscreen');
});

test('feeding scatters pellets that the specimens eat, and the button stays pressed until they are gone', { timeout: 60_000 }, async t => {
  const { origin } = await startFixture(t);
  const browser = await openBrowser(t);
  const page = await browser.newPage({ reducedMotion: 'no-preference', viewport: { width: 1100, height: 760 } });
  await page.goto(origin + '/?preview=aquarium&tank=freshwater');
  await page.locator('#tank-view').waitFor();
  await page.waitForFunction(() => [...document.querySelectorAll('#tank-freshwater .creature-link')]
    .every(link => link.style.visibility !== 'hidden'));
  const feed = page.getByRole('button', { name: '먹이 주기' });
  const pellets = page.locator('#tank-freshwater .food-pellet');

  // Note each specimen as it starts to eat.
  await page.evaluate(() => {
    window.eaters = [];
    new MutationObserver(records => {
      for (const { target } of records) {
        if (target.classList.contains('eating')) window.eaters.push(target.getAttribute('aria-label'));
      }
    }).observe(document.getElementById('tank-freshwater'), { subtree: true, attributeFilter: ['class'] });
  });
  await feed.click();
  await page.mouse.move(2, 2);
  assert.equal(await feed.getAttribute('aria-pressed'), 'true');
  assert.equal(await pellets.count(), 5);
  // A second press while the pellets are in the water adds no more.
  await feed.click();
  assert.equal(await pellets.count(), 5);
  await page.locator('#tank-freshwater .creature-link.eating').first().waitFor({ timeout: 20_000 });
  await page.waitForFunction(() => document.getElementById('tank-feed').getAttribute('aria-pressed') === 'false', null, { timeout: 45_000 });
  assert.equal(await pellets.count(), 0);
  assert.equal(await page.locator('#tank-freshwater .creature-link.eating').count(), 0);
  // Five pellets among five specimens: every one, crabs too, gets one, and none gets two.
  const eaters = await page.evaluate(() => window.eaters);
  assert.equal(eaters.length, 5);
  assert.equal(new Set(eaters).size, 5);

  // Switching tanks takes the pellets away with the tank left behind.
  await feed.click();
  await page.locator('button[data-tank="marine"]').click();
  await page.waitForFunction(() => document.getElementById('tank-feed').getAttribute('aria-pressed') === 'false');
  assert.equal(await page.locator('.food-pellet').count(), 0);
});

test('without motion, the pellets are only shown on the sand and then go', { timeout: 30_000 }, async t => {
  const { origin } = await startFixture(t);
  const browser = await openBrowser(t);
  const page = await browser.newPage({ reducedMotion: 'reduce', viewport: { width: 1100, height: 760 } });
  await page.goto(origin + '/?preview=aquarium&tank=brackish');
  await page.locator('#tank-view').waitFor();
  const feed = page.getByRole('button', { name: '먹이 주기' });
  await feed.click();
  const pellets = page.locator('#tank-brackish .food-pellet');
  assert.equal(await pellets.count(), 5);
  const heights = await pellets.evaluateAll(items => items.map(item => parseFloat(item.style.getPropertyValue('--food-bottom'))));
  assert.ok(heights.every(height => height < 14));
  await page.waitForFunction(() => document.getElementById('tank-feed').getAttribute('aria-pressed') === 'false', null, { timeout: 6_000 });
  assert.equal(await pellets.count(), 0);
});
