import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright';
import { habits, hours, lightAt, lightBy, momentOf, moments, wakefulness } from '../public/tank3d-night.js';
import { startFixture } from './fixture.js';

const light = (hour, minute = 0) => lightAt(new Date(2026, 11, 21, hour, minute));
const at = (hour, minute) => light(hour, minute).night;

test('it is day from seven to six and night from half past seven to half past five, with dusk and dawn between', () => {
  for (const hour of [7, 12, 18]) assert.equal(at(hour), 0, hour + ' o’clock');
  for (const [hour, minute] of [[19, 30], [0, 0], [5, 30]]) assert.equal(at(hour, minute), 1, hour + ':' + minute);
  assert.ok(at(18, 30) > 0 && at(18, 30) < at(19) && at(19) < 1);
  assert.ok(at(6) < 1 && at(6) > at(6, 30) && at(6, 30) > 0);
});

test('a low sun glows at dawn and at dusk, and not by day or in the night', () => {
  for (const hour of [0, 4, 5, 9, 12, 16, 20, 23]) {
    assert.equal(light(hour).dawn, 0, hour + ' o’clock');
    assert.equal(light(hour).dusk, 0, hour + ' o’clock');
  }
  assert.deepEqual(light(6, 30), moments.dawn);
  assert.deepEqual(light(18, 30), moments.dusk);
  assert.deepEqual(moments.day, { night: 0, dawn: 0, dusk: 0 });
  assert.deepEqual(moments.night, { night: 1, dawn: 0, dusk: 0 });
  assert.equal(moments.dawn.dawn, 1);
  assert.equal(moments.dusk.dusk, 1);
  // It changes little by little: no minute of the day jumps.
  for (let minute = 1; minute <= 1440; minute++) {
    const [before, after] = [light(0, minute - 1), light(0, minute)];
    for (const name of ['night', 'dawn', 'dusk']) assert.ok(Math.abs(after[name] - before[name]) < .03, name + ' at minute ' + minute);
  }
});

test('the two ends of the day are the same midnight, and each hour belongs to one of the four times', () => {
  assert.deepEqual(lightBy(24), lightBy(0));
  for (const [name, hour] of Object.entries(hours)) assert.equal(momentOf(hour), name);
  assert.deepEqual([momentOf(24), momentOf(9), momentOf(16)], ['night', 'day', 'day']);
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

test('the 3D tank has the light of its watcher’s time of day at every visit, and the slider moves it for that visit', { timeout: 240_000 }, async t => {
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
  const brightness = async () => {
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
  const opener = page.getByRole('button', { name: '시각 바꾸기' });
  const slider = page.getByRole('slider', { name: '시각' });
  const now = page.getByRole('button', { name: '지금 시각으로' });
  const moveTo = async hour => {
    if (!await slider.isVisible()) await opener.click();
    await slider.fill(String(hour * 60));
  };

  await page.clock.setFixedTime(new Date('2026-12-21T23:00:00+09:00'));
  await page.goto(origin + '/?preview=aquarium&look=3d&tank=freshwater');
  await tank.waitFor();
  assert.equal(await night(), '1.00');
  const dark = await brightness();
  await moveTo(12);
  assert.equal(await night(), '0.00');
  const bright = await brightness();
  assert.ok(bright > dark * 1.5, 'by day ' + bright + ', by night ' + dark);

  // Opened again, it is as the clock says, whatever was chosen before.
  await page.reload();
  await tank.waitFor();
  assert.equal(await night(), '1.00');

  // So it is for one who comes back to the open page after a while, but not after a glance elsewhere.
  const turnAway = hidden => page.evaluate(value => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => value });
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);
  await moveTo(12);
  await turnAway(true);
  await page.clock.setFixedTime(new Date('2026-12-21T23:01:00+09:00'));
  await turnAway(false);
  assert.equal(await night(), '0.00');
  await turnAway(true);
  await page.clock.setFixedTime(new Date('2026-12-21T23:30:00+09:00'));
  await turnAway(false);
  assert.equal(await night(), '1.00');

  // The button beside it leaves it to the clock again, here with the glow of a low sun.
  await page.clock.setFixedTime(new Date('2026-12-22T06:30:00+09:00'));
  await page.reload();
  await tank.waitFor();
  assert.equal(await tank.getAttribute('data-dawn'), '1.00');
  assert.equal(await slider.isVisible(), false);
  await opener.click();
  assert.equal(await opener.getAttribute('aria-expanded'), 'true');
  assert.equal(await slider.getAttribute('aria-valuetext'), '6시 30분, 새벽');
  assert.equal(await now.getAttribute('aria-disabled'), 'true');
  assert.equal(await opener.getAttribute('data-shown'), 'dawn');
  await moveTo(22);
  assert.deepEqual([await tank.getAttribute('data-dawn'), await night()], ['0.00', '1.00']);
  assert.equal(await slider.getAttribute('aria-valuetext'), '22시, 밤');
  assert.equal(await now.getAttribute('aria-disabled'), 'false');
  // By keyboard it goes ten minutes at a time, and the view of the tank is left alone.
  await slider.press('ArrowRight');
  assert.equal(await page.locator('#tank-time-text').textContent(), '22:10');
  await now.click();
  assert.equal(await tank.getAttribute('data-dawn'), '1.00');
  assert.equal(await slider.inputValue(), '390');
  // Escape, a press elsewhere and its own button put it away, and the tank stays at the time it was moved to.
  await moveTo(22);
  await page.keyboard.press('Escape');
  assert.equal(await slider.isVisible(), false);
  assert.equal(await opener.evaluate(button => button === document.activeElement), true);
  assert.equal(await night(), '1.00');
  await opener.click();
  await page.mouse.click(240, 300);
  assert.equal(await slider.isVisible(), false);
  await opener.click();
  await opener.click();
  assert.equal(await slider.isVisible(), false);
  assert.equal(await night(), '1.00');

  // An address can ask for any of the four, whatever the clock says.
  await page.goto(origin + '/?preview=aquarium&look=3d&tank=freshwater&time=night');
  await tank.waitFor();
  assert.equal(await night(), '1.00');
  await page.goto(origin + '/?preview=aquarium&look=3d&tank=freshwater&time=dusk');
  await tank.waitFor();
  assert.equal(await tank.getAttribute('data-dusk'), '1.00');
  assert.deepEqual(faults, []);

  // The flat tank has no night, nor a slider for it.
  await page.goto(origin + '/?preview=aquarium&look=2d');
  await page.locator('#tank-freshwater').waitFor();
  assert.equal(await page.locator('#tank-time-open').isVisible(), false);
});
