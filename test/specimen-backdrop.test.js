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
  const toggle = name => page.getByRole('button', { name, exact: true });

  await open('sanguineus');
  assert.match(await scenery(), /deep-scene-marine/);
  await toggle('배경 없애기').click();
  assert.equal(await scenery(), 'none');

  await open('japonicus');
  assert.equal(await scenery(), 'none');
  await toggle('배경 보이기').click();
  assert.match(await scenery(), /deep-scene-brackish/);
  await toggle('배경 없애기').waitFor();
});
