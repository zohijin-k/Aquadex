import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import { chromium } from 'playwright';
import { enlarge } from '../public/smooth-pixels.js';
import { startFixture } from './fixture.js';

const viewerHash = '#view=' + 'a'.repeat(32);

async function openPage(t, options = {}) {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ reducedMotion: 'no-preference', viewport: { width: 720, height: 440 }, ...options });
  // Here the shaders are compiled in software, while the other test files want the processor as well.
  page.setDefaultTimeout(120_000);
  const faults = [];
  page.on('pageerror', error => faults.push(error.message));
  page.on('console', message => { if (message.type() === 'error') faults.push(message.text()); });
  return { page, faults };
}

const ready = (page, tank) => page.locator(`.deep-tank[data-ready="${tank}"]`).waitFor();

test('the three.js bundle holds everything the 3D tank takes from it', () => {
  const entry = readFileSync(new URL('../tools/three-bundle/entry.js', import.meta.url), 'utf8');
  const bundled = new Set(entry.slice(entry.indexOf('{')).match(/\b[A-Z]\w+/g));
  const folder = new URL('../public/', import.meta.url);
  const used = readdirSync(folder).filter(name => /^tank3d.*\.js$/.test(name))
    .flatMap(name => [...readFileSync(new URL(name, folder), 'utf8').matchAll(/THREE\.(\w+)/g)].map(match => match[1]));
  assert.deepEqual([...new Set(used)].filter(name => !bundled.has(name)), []);
});

test('the 3D tank shows every specimen of each tank, and brings one close before opening its photos', { timeout: 300_000 }, async t => {
  const { origin, apiRequests } = await startFixture(t);
  const { page, faults } = await openPage(t);
  await page.goto(origin + '/?preview=aquarium&look=3d&tank=freshwater');
  for (const [tank, count] of Object.entries({ freshwater: 5, brackish: 3, marine: 4 })) {
    await page.locator(`button[data-tank="${tank}"]`).click();
    await ready(page, tank);
    assert.equal(await page.locator('.deep-tank').getAttribute('data-creatures'), String(count));
    assert.equal(await page.locator('.deep-specimens button').count(), count);
  }
  assert.equal(await page.locator('#tank-marine').isVisible(), false);

  // By keyboard: the first press brings the specimen close, the second opens its photos.
  const dialog = page.locator('#viewer-photo-dialog');
  const entry = page.locator('.deep-specimens button', { hasText: '무늬발게' });
  await entry.focus();
  await page.keyboard.press('Enter');
  assert.equal(await entry.getAttribute('aria-pressed'), 'true');
  assert.equal(await dialog.isVisible(), false);
  // Its name is now the button to its photos.
  const name = page.getByRole('button', { name: '무늬발게 사진 보기' });
  assert.equal((await name.innerText()).trim(), '무늬발게\nHemigrapsus sanguineus');
  await page.keyboard.press('Enter');
  await dialog.getByText('Hemigrapsus sanguineus').waitFor();
  await dialog.locator('.viewer-photo-gallery img').waitFor();
  assert.match(await dialog.getByRole('link', { name: '표본 상세 페이지 보기' }).getAttribute('href'), /^specimen\.html\?from=marine&id=marine-preview-\d/);
  // Closing the photos leaves the specimen close; Escape then goes back to the whole tank.
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });
  assert.equal(await entry.getAttribute('aria-pressed'), 'true');
  await page.keyboard.press('Escape');
  assert.equal(await entry.getAttribute('aria-pressed'), 'false');
  assert.equal(await name.count(), 0);

  // A press in the water does the same. The canvas shows a pointer over a specimen.
  const canvas = page.locator('.deep-canvas');
  const spotSpecimen = () => canvas.evaluate(element => {
    for (let y = 60; y < innerHeight - 20; y += 12) {
      for (let x = 240; x < innerWidth - 20; x += 12) {
        element.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, pointerType: 'mouse', clientX: x, clientY: y }));
        if (element.style.cursor === 'pointer' && document.elementFromPoint(x, y) === element) return { x: x + 6, y: y + 6 };
      }
    }
    return null;
  });
  // Specimens keep moving, and on a busy processor one may be gone before the press: then look again.
  // Once the pointer is off the specimen its name stays only a moment, so the pointer goes on to the name
  // at once, as a hand would; on a busy processor that moment is over before the checks below are.
  for (let attempt = 0; attempt < 8 && !await page.locator('.deep-specimens button[aria-pressed="true"]').count(); attempt++) {
    const spot = await spotSpecimen();
    if (!spot) continue;
    await page.mouse.click(spot.x, spot.y);
    await page.locator('.deep-name').dispatchEvent('pointerenter');
  }
  await page.locator('.deep-specimens button[aria-pressed="true"]').waitFor({ state: 'attached' });
  assert.equal(await dialog.isVisible(), false);
  assert.equal(await page.locator('#tank-controls #tank-owner-title').innerText(), 'My Aquadex');
  assert.deepEqual(faults, []);
  assert.deepEqual(apiRequests, []);

  // Its name opens its photos, with the way to its own page.
  const label = page.locator('.deep-name:enabled');
  await label.click({ force: true });
  await dialog.getByRole('link', { name: '표본 상세 페이지 보기' }).waitFor();
  assert.equal(await dialog.getByRole('heading').innerText(), await label.locator('span').textContent());
  assert.match(await label.locator('i').textContent(), /^[A-Z][a-z]+ [a-z]+$/);
  assert.equal(await dialog.locator('#viewer-photo-scientific').textContent(), await label.locator('i').textContent());
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });

  // The name goes when the pointer leaves the specimen, and comes back with it.
  await page.mouse.move(4, 300);
  await label.waitFor({ state: 'hidden' });
  await page.waitForFunction(() => {
    const water = document.querySelector('.deep-canvas');
    const name = document.querySelector('.deep-name');
    for (let y = 60; y < innerHeight && name.hidden; y += 12) {
      for (let x = 60; x < innerWidth && name.hidden; x += 12) {
        water.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, pointerType: 'mouse', clientX: x, clientY: y }));
      }
    }
    return !name.hidden;
  });

  // A press in the water beside it goes back to the whole tank.
  await canvas.evaluate(element => {
    const box = element.getBoundingClientRect();
    element.dispatchEvent(new MouseEvent('click', { clientX: box.left + 4, clientY: box.bottom - 4 }));
  });
  await page.waitForFunction(() => !document.querySelector('.deep-specimens button[aria-pressed="true"]'));
  assert.equal(await label.count(), 0);

  // One pellet for each specimen.
  const tank = page.locator('.deep-tank');
  await page.locator('.icon-feed').click();
  assert.equal(await tank.getAttribute('data-pellets'), await tank.getAttribute('data-creatures'));
});

test('a small drawing is enlarged with its slanted edges carried on', () => {
  const ink = [20, 30, 40, 255];
  const clear = [80, 180, 200, 255];
  // A corner of ink on clear water, with the slight noise of compression.
  const small = Uint8ClampedArray.from([ink, ink, clear, ink, clear, clear, clear, clear, [84, 176, 203, 255]].flat());
  const large = enlarge(small, 3, 3);
  assert.equal(large.length, 6 * 6 * 4);
  const at = (x, y) => [...large.slice((y * 6 + x) * 4, (y * 6 + x) * 4 + 4)];
  assert.deepEqual(at(0, 0), ink);
  assert.deepEqual(at(2, 2), ink); // The inner corner is filled in,
  assert.deepEqual(at(3, 3), clear); // and only there.
  assert.deepEqual(at(5, 5), [84, 176, 203, 255]);
});

test('without a graphics processor the pixel tank stands in', { timeout: 60_000 }, async t => {
  const { origin } = await startFixture(t);
  const { page } = await openPage(t);
  await page.goto(origin + '/?preview=aquarium');
  await page.locator('#tank-freshwater').waitFor();
  assert.equal(await page.locator('.deep-tank').count(), 0);
});

test('while the 3D tank loads, its whole place is a skeleton with no words in sight', { timeout: 120_000 }, async t => {
  const { origin } = await startFixture(t);
  const { page } = await openPage(t);
  const bundle = Promise.withResolvers();
  await page.route('**/three.min.js', async route => {
    await bundle.promise;
    await route.continue();
  });
  await page.goto(origin + '/?preview=aquarium&look=3d', { waitUntil: 'commit' });
  const tank = page.locator('#tank-view');
  await tank.waitFor();
  const sweep = () => tank.evaluate(element => getComputedStyle(element).animationName);
  assert.equal(await sweep(), 'tank-loading-sweep');
  const box = await tank.boundingBox();
  assert.deepEqual([box.width, box.height], [720, 440]);
  bundle.resolve();
  await ready(page, 'freshwater');
  assert.equal(await sweep(), 'none');
});

test('when the 3D tank cannot be loaded, the pixel tank shows the specimens instead', { timeout: 60_000 }, async t => {
  const { origin } = await startFixture(t);
  const { page } = await openPage(t);
  await page.route('**/three.min.js', route => route.abort());
  await page.goto(origin + '/?preview=aquarium&look=3d&tank=marine');
  await page.locator('#tank-marine .creature-link').first().waitFor();
  assert.equal(await page.locator('body').evaluate(body => body.classList.contains('tank-deep')), false);
});

test('a cutout that cannot be read leaves the others in the 3D tank, and an empty tank opens', { timeout: 240_000 }, async t => {
  const { origin } = await startFixture(t);
  const { page } = await openPage(t);
  const specimen = (id, sprite) => ({ id, revision: id, sprite, photoCount: 0, details: { name: id, scientific: '' } });
  await page.route(origin + '/api/viewer', route => route.fulfill({ json: { researcher: {}, stock: {
    freshwater: [specimen('good', '/assets/specimens/japonica.png'), specimen('broken', 'data:image/png;base64,AAAA')], brackish: [], marine: [],
  } } }));
  await page.goto(origin + '/?look=3d' + viewerHash);
  await ready(page, 'freshwater');
  assert.equal(await page.locator('.deep-tank').getAttribute('data-creatures'), '1');
  await page.locator('button[data-tank="marine"]').click();
  await ready(page, 'marine');
  assert.equal(await page.locator('.deep-tank').getAttribute('data-creatures'), '0');
});

test('a specimen with only a scientific name shows it in italics on its name, its photos and its card', { timeout: 240_000 }, async t => {
  const { origin } = await startFixture(t);
  const { page } = await openPage(t);
  const details = { name: '', scientific: 'Geothelphusa dehaani', taxonomy: [] };
  await page.route(origin + '/api/viewer', route => route.fulfill({ json: { researcher: {}, stock: {
    freshwater: [{ id: '0', revision: 'one', sprite: '/assets/specimens/dehaani.png', photoCount: 1, details }], brackish: [], marine: [],
  } } }));
  const style = locator => locator.evaluate(node => [node.textContent, getComputedStyle(node).fontStyle]);
  await page.goto(origin + '/?look=3d' + viewerHash);
  await ready(page, 'freshwater');
  // The name is over the water from the moment it shows, before another frame is drawn, and not in the
  // corner of the tank, where a press would go to something else.
  const shownAt = await page.locator('.deep-specimens button').evaluate(button => {
    button.click();
    const { left, top } = document.querySelector('.deep-name').getBoundingClientRect();
    return { left, top };
  });
  assert.ok(shownAt.left > 0 && shownAt.top > 0, JSON.stringify(shownAt));
  const label = page.locator('.deep-name:enabled');
  await label.waitFor();
  assert.equal(await label.locator('span').textContent(), '');
  assert.deepEqual(await style(label.locator('i')), [details.scientific, 'italic']);
  await label.click({ force: true });
  assert.deepEqual(await style(page.locator('#viewer-photo-dialog h2')), [details.scientific, 'italic']);
  await page.goto(origin + '/lab.html' + viewerHash);
  assert.deepEqual(await style(page.locator('.catalog-specimen h3').first()), [details.scientific, 'italic']);
});

test('a walker photographed from the front stands on the sand, and the example crabs lie as they did', { timeout: 120_000 }, async t => {
  const { origin } = await startFixture(t);
  const { page, faults } = await openPage(t);
  await page.goto(origin + '/lab.html');
  const made = await page.evaluate(async () => {
    const { makeCreature } = await import('./tank3d-creature.js');
    // A crab drawn as it faces the eye: eyes on a broad body, and three legs down to the ground at each side.
    const canvas = document.createElement('canvas');
    Object.assign(canvas, { width: 400, height: 240 });
    const context = canvas.getContext('2d');
    context.fillStyle = '#c85a2a';
    context.strokeStyle = '#c85a2a';
    context.lineCap = 'round';
    context.beginPath();
    context.ellipse(200, 100, 90, 60, 0, 0, Math.PI * 2);
    context.fill();
    context.lineWidth = 10;
    for (const side of [-1, 1]) {
      for (const [fromY, reach, toY] of [[105, 150, 225], [120, 120, 232], [135, 80, 215]]) {
        context.beginPath();
        context.moveTo(200 + side * 70, fromY);
        context.lineTo(200 + side * (reach + 30), fromY + 20);
        context.lineTo(200 + side * reach, toY);
        context.stroke();
      }
      context.beginPath();
      context.moveTo(200 + side * 35, 50);
      context.lineTo(200 + side * 38, 28);
      context.stroke();
    }
    const front = await makeCreature(canvas.toDataURL(), { swimmer: false, crisp: false });
    const { position, joint } = front.mesh.geometry.attributes;
    let lowest = Infinity;
    let jointed = 0;
    let [face, shell] = [0, 0];
    for (let i = 0; i < position.count; i++) {
      lowest = Math.min(lowest, position.getY(i));
      jointed += Number(joint.getZ(i) > .5);
      face = Math.max(face, position.getZ(i));
      shell = Math.max(shell, -position.getZ(i));
    }
    // The same crab holding its claws up beside its eyes.
    context.lineWidth = 34;
    for (const side of [-1, 1]) {
      context.beginPath();
      context.moveTo(200 + side * 80, 80);
      context.lineTo(200 + side * 110, 18);
      context.stroke();
    }
    const raised = await makeCreature(canvas.toDataURL(), { swimmer: false, crisp: false });
    const examples = {};
    for (const name of ['abbreviatus', 'dehaani', 'japonica', 'japonicus', 'penicillatus', 'sanguineus']) {
      examples[name] = (await makeCreature(`assets/specimens/${name}.png`, { swimmer: false, crisp: false })).standing;
    }
    return { standing: front.standing, raised: raised.standing, onSand: lowest + front.uniforms.uFoot.value, jointed: jointed / position.count, face, shell, examples };
  });
  assert.equal(made.standing, true);
  assert.equal(made.raised, true, 'with its claws up');
  // The picture is its face, which stands out a little; the body is deep behind it, where its shell is.
  assert.ok(made.face > .01 && made.shell > made.face * 2.5, JSON.stringify([made.face, made.shell]));
  // Its lowest point comes to the sand, and its legs swing about joints of their own.
  assert.ok(Math.abs(made.onSand) < .02, 'feet on the sand: ' + made.onSand);
  assert.ok(made.jointed > .15, 'legs that step: ' + made.jointed);
  assert.deepEqual(Object.values(made.examples), [false, false, false, false, false, false], JSON.stringify(made.examples));
  assert.deepEqual(faults, []);
});

test('a crayfish seen from above crawls level and head first, and one seen from the side stands on its legs', { timeout: 120_000 }, async t => {
  const { origin } = await startFixture(t);
  const { page, faults } = await openPage(t);
  await page.goto(origin + '/lab.html');
  const made = await page.evaluate(async () => {
    const { lean, makeCreature } = await import('./tank3d-creature.js');
    const draw = (width, height, lines) => {
      const canvas = document.createElement('canvas');
      Object.assign(canvas, { width, height });
      const context = canvas.getContext('2d');
      context.strokeStyle = '#b5522a';
      context.lineCap = 'round';
      for (const [fromX, fromY, toX, toY, wide] of lines) {
        context.lineWidth = wide;
        context.beginPath();
        context.moveTo(fromX, fromY);
        context.lineTo(toX, toY);
        context.stroke();
      }
      return canvas.toDataURL();
    };
    const measure = creature => {
      const { position, trait, joint } = creature.mesh.geometry.attributes;
      const core = creature.uniforms.uCore.value;
      const lift = creature.uniforms.uLift.value;
      let [claws, clawX, legs, legY, lowestBody, lowest] = [0, 0, 0, 0, Infinity, Infinity];
      for (let i = 0; i < position.count; i++) {
        lowest = Math.min(lowest, position.getY(i));
        if (trait.getX(i) > .3 && trait.getZ(i) > .5) {
          claws++;
          clawX += position.getX(i);
        }
        if (trait.getX(i) > .3 && joint.getZ(i) > .5) {
          legs++;
          legY += position.getY(i) - core.y;
        }
        // Where the shader puts the body at its full lean, to either side.
        if (trait.getX(i) === 0) lowestBody = Math.min(lowestBody, lift - Math.abs(position.getY(i) - core.y) * Math.sin(lean));
      }
      return {
        crawling: creature.crawling, sideOn: creature.sideOn, standing: creature.standing, level: creature.across > creature.up * 1.5,
        clawX: clawX / claws, legY: legY / legs, lowestBody, onSand: lowest + creature.uniforms.uFoot.value,
      };
    };
    // From above, as it was photographed: head up, a claw to each side of it, four legs to each side, tail down.
    const above = draw(240, 440, [[120, 110, 120, 400, 52], ...[-1, 1].flatMap(side => [[120 + side * 18, 115, 120 + side * 40, 30, 22],
      ...[150, 180, 210, 240].map(at => [120 + side * 20, at, 120 + side * 95, at + 14, 8])])]);
    // From the side, drawn upside down with its head to the right: legs up, a claw out ahead, a feeler far out.
    const side = draw(460, 260, [[90, 110, 360, 110, 64], [350, 106, 440, 96, 28], [340, 128, 400, 240, 4],
      ...[240, 270, 300, 330].map(at => [at, 96, at - 10, 26, 10])]);
    return {
      above: measure(await makeCreature(above, { swimmer: false, crisp: false })),
      side: measure(await makeCreature(side, { swimmer: false, crisp: false })),
    };
  });
  // Laid along its length with its claws, and so its head, to the left. However it leans, its tail is on the sand, not under it.
  assert.deepEqual([made.above.crawling, made.above.standing, made.above.level], [true, false, true], JSON.stringify(made.above));
  assert.ok(made.above.clawX < -.2, 'head to the left: ' + made.above.clawX);
  assert.ok(made.above.lowestBody > 0, 'no part of the body under the sand: ' + made.above.lowestBody);
  // Turned the right way up: legs under the body and on the sand, head to the left.
  assert.deepEqual([made.side.sideOn, made.side.standing, made.side.crawling], [true, true, false], JSON.stringify(made.side));
  assert.ok(made.side.legY < -.03 && made.side.clawX < -.2, JSON.stringify(made.side));
  assert.ok(Math.abs(made.side.onSand) < .02, 'feet on the sand: ' + made.side.onSand);
  assert.deepEqual(faults, []);
});

test('the eye goes into the 3D tank and comes back out, and a specimen brought close is looked at instead', { timeout: 240_000 }, async t => {
  const { origin } = await startFixture(t);
  const { page, faults } = await openPage(t);
  await page.goto(origin + '/?preview=aquarium&look=3d&tank=freshwater');
  await ready(page, 'freshwater');
  // How far in the eye has gone, once that is between `least` and `most`.
  const gone = (least, most = least) => page.waitForFunction(([from, to]) => {
    const value = Number(document.querySelector('.deep-tank').dataset.gone ?? 0);
    return value >= from && value <= to ? { value } : null;
  }, [least, most]).then(async found => (await found.jsonValue()).value);
  await page.mouse.move(360, 300);
  // Drawing nearer with the wheel is going in, a stride at a time, as far as the tank goes.
  await page.mouse.wheel(0, -120);
  await gone(.5, 2);
  for (let i = 0; i < 20; i++) await page.mouse.wheel(0, -120);
  await gone(15);
  // The keys go out and in as the wheel does.
  await page.keyboard.press('ArrowDown');
  await gone(13, 14.9);
  await page.keyboard.press('w');
  await gone(15);
  // With a specimen brought close the wheel is a closer look at it, and the eye keeps its place in the tank.
  await page.locator('.deep-specimens button').first().evaluate(button => button.click());
  await page.locator('.deep-specimens button[aria-pressed="true"]').waitFor({ state: 'attached' });
  await page.mouse.wheel(0, -120);
  await page.mouse.wheel(0, 240);
  // Escape lets the specimen go, and pressed again brings the eye back out to the glass.
  await page.keyboard.press('Escape');
  await page.locator('.deep-specimens button[aria-pressed="true"]').waitFor({ state: 'detached' });
  assert.equal(await gone(0, 15), 15);
  await page.keyboard.press('Escape');
  await gone(0);
  // Drawing away with the wheel comes back out the same way, and no further than the glass.
  for (let i = 0; i < 3; i++) await page.mouse.wheel(0, -120);
  await gone(3, 4);
  for (let i = 0; i < 6; i++) await page.mouse.wheel(0, 120);
  await gone(0);
  assert.deepEqual(faults, []);
});
