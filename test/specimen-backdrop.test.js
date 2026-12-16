import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright';
import { startFixture } from './fixture.js';

test('a specimen can be seen with or without its habitat, and the next one keeps the choice', { timeout: 60_000 }, async t => {
  const { origin } = await startFixture(t);
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const open = async species => {
    await page.goto(`${origin}/specimen.html?species=${species}&preview=catalog`);
    await page.locator('#stage-backdrop').waitFor();
  };
  const scenery = () => page.locator('#detail-stage').evaluate(stage => getComputedStyle(stage).backgroundImage);
  const choice = name => page.getByRole('button', { name, exact: true });

  await open('sanguineus');
  assert.match(await scenery(), /deep-scene-marine/);
  assert.equal(await choice('배경 있음').getAttribute('aria-pressed'), 'true');
  await choice('배경 없음').click();
  assert.equal(await scenery(), 'none');
  assert.equal(await choice('배경 있음').getAttribute('aria-pressed'), 'false');

  // The largest specimen still clears the buttons.
  assert.ok(await page.evaluate(() => {
    const stage = document.querySelector('#detail-stage');
    stage.style.setProperty('--sprite-extent', '97%');
    return document.querySelector('#specimen-dots').getBoundingClientRect().bottom
      <= document.querySelector('#stage-backdrop').getBoundingClientRect().top;
  }));

  await open('japonicus');
  assert.equal(await choice('배경 없음').getAttribute('aria-pressed'), 'true');
  await choice('배경 있음').click();
  assert.match(await scenery(), /deep-scene-brackish/);
});
