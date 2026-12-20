import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright';
import { habits, nightAt, wakefulness } from '../public/tank3d-night.js';
import { startFixture } from './fixture.js';

const at = (hour, minute = 0) => nightAt(new Date(2026, 11, 21, hour, minute));

test('it is day from seven to six and night from half past seven to half past five, with dusk and dawn between', () => {
  for (const hour of [7, 12, 18]) assert.equal(at(hour), 0, hour + ' o’clock');
  for (const [hour, minute] of [[19, 30], [0, 0], [5, 30]]) assert.equal(at(hour, minute), 1, hour + ':' + minute);
  assert.ok(at(18, 30) > 0 && at(18, 30) < at(19) && at(19) < 1);
  assert.ok(at(6) < 1 && at(6) > at(6, 30) && at(6, 30) > 0);
});

test('a specimen is up at the time set for it and rests at the other, and one with none set is as it was', () => {
  assert.equal(wakefulness('night', 1), 1);
  assert.equal(wakefulness('night', 0), -1);
  assert.equal(wakefulness('day', 1), -1);
  assert.equal(wakefulness('day', 0), 1);
  for (const night of [0, .5, 1]) for (const unset of ['', undefined]) assert.equal(wakefulness(unset, night), 0);
  assert.deepEqual(habits(0), { rest: 1, pace: 1, haunts: .5, liking: 1, roaming: 1 });
  const [up, down] = [habits(1), habits(-1)];
  assert.ok(up.rest < 1 && down.rest > 2, 'it rests longer when it is not its time');
  assert.ok(up.pace > 1 && down.pace < 1 && down.pace > .5);
  assert.ok(up.haunts < down.haunts && down.haunts < 1 && up.liking < down.liking && up.roaming > down.roaming);
});

test('the 3D tank is dark when it is night where its watcher is, until the button turns it', { timeout: 240_000 }, async t => {
  const { origin } = await startFixture(t);
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 480, height: 320 }, timezoneId: 'Asia/Seoul', reducedMotion: 'reduce' });
  page.setDefaultTimeout(120_000);
  const faults = [];
  page.on('pageerror', error => faults.push(error.message));
  page.on('console', message => { if (message.type() === 'error') faults.push(message.text()); });
  const tank = page.locator('.deep-tank[data-ready]');
  const night = () => tank.getAttribute('data-night');
  // How light the picture is, all in all: the canvas as it is on the page.
  const light = async () => {
    await page.waitForTimeout(1500);
    const shot = (await page.locator('.deep-canvas').screenshot()).toString('base64');
    return page.evaluate(async data => {
      const image = new Image();
      image.src = 'data:image/png;base64,' + data;
      await image.decode();
      const canvas = new OffscreenCanvas(image.width, image.height);
      const context = canvas.getContext('2d');
      context.drawImage(image, 0, 0);
      const { data: pixels } = context.getImageData(0, 0, image.width, image.height);
      let sum = 0;
      for (let i = 0; i < pixels.length; i += 4) sum += pixels[i] + pixels[i + 1] + pixels[i + 2];
      return sum / (pixels.length / 4 * 3);
    }, shot);
  };
  const toDay = page.getByRole('button', { name: '낮으로 바꾸기' });
  const toNight = page.getByRole('button', { name: '밤으로 바꾸기' });

  await page.clock.setFixedTime(new Date('2026-12-21T23:00:00+09:00'));
  await page.goto(origin + '/?preview=aquarium&look=3d&tank=freshwater');
  await tank.waitFor();
  assert.equal(await night(), '1.00');
  const dark = await light();
  await toDay.click();
  assert.equal(await night(), '0.00');
  const bright = await light();
  assert.ok(bright > dark * 1.5, 'by day ' + bright + ', by night ' + dark);

  // The choice lasts when the page is opened again, and turning it back leaves it to the clock.
  await page.reload();
  await tank.waitFor();
  assert.equal(await night(), '0.00');
  await toNight.click();
  assert.equal(await night(), '1.00');
  await page.clock.setFixedTime(new Date('2026-12-22T10:00:00+09:00'));
  await page.reload();
  await tank.waitFor();
  assert.equal(await night(), '0.00');

  // An address can ask for either, whatever the clock says.
  await page.goto(origin + '/?preview=aquarium&look=3d&tank=freshwater&time=night');
  await tank.waitFor();
  assert.equal(await night(), '1.00');
  assert.deepEqual(faults, []);

  // The flat tank has no night, nor a button for it.
  await page.goto(origin + '/?preview=aquarium&look=2d');
  await page.locator('#tank-freshwater').waitFor();
  assert.equal(await page.locator('#tank-night').isVisible(), false);
});
