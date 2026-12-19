import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { chromium } from 'playwright';
import { rewriteSprites } from '../tools/sprites-to-webp.mjs';
import { accounts, startFixture } from './fixture.js';

const picture = async name => 'data:image/png;base64,' + (await readFile(new URL(`../public/assets/specimens/${name}.png`, import.meta.url))).toString('base64');

test('PNG photographs saved before are rewritten as WebP with their outline kept, and pixel drawings are left', { timeout: 120_000 }, async t => {
  const { origin, db, api, login } = await startFixture(t);
  const alice = await login(accounts.alice);
  const add = async (id, sprite, spriteMode) => {
    const data = { id, tank: 'freshwater', headDirection: 'none', displaySize: 100, sprite, photo: sprite, spriteMode,
      details: { name: id, scientific: '', taxonomy: [], traits: [] } };
    assert.equal((await api('specimens', { cookie: alice, method: 'POST', data })).status, 201);
  };
  const [photo, drawing] = ['00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002'];
  await add(photo, await picture('sanguineus'), 'photo');
  await add(drawing, await picture('paucidens'), 'pixel');
  const { viewerToken } = await (await api('aquarium/share', { cookie: alice, method: 'POST' })).json();
  const view = () => api('viewer', { headers: { 'X-Aquadex-Viewer': viewerToken } });
  const before = await view();
  const stored = async () => Object.fromEntries((await (await api('specimens', { cookie: alice })).json()).freshwater.map(record => [record.id, record]));
  const was = await stored();

  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.goto(origin + '/lab.html');
  const query = async (sql, values) => (await db.query(sql, values)).rows;

  // Without --write it only tells.
  const told = await rewriteSprites({ query, page });
  assert.deepEqual(told.map(line => [line.id, line.outcome]), [[photo, 'would be rewritten'], [drawing, 'kept as PNG']]);
  assert.deepEqual(await stored(), was);

  const done = await rewriteSprites({ query, page, write: true });
  assert.deepEqual(done.map(line => [line.id, line.outcome]), [[photo, 'rewritten'], [drawing, 'kept as PNG']]);
  assert.ok(done[0].after < done[0].before / 3, JSON.stringify(done[0]));
  const now = await stored();
  assert.match(now[photo].sprite, /^data:image\/webp;base64,/);
  assert.notEqual(now[photo].revision, was[photo].revision);
  assert.deepEqual(now[drawing], was[drawing]);
  // The same outline, pixel for pixel.
  const outline = sprite => page.evaluate(async source => {
    const image = new Image();
    image.src = source;
    await image.decode();
    const canvas = document.createElement('canvas');
    Object.assign(canvas, { width: image.naturalWidth, height: image.naturalHeight });
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0);
    return Array.from(context.getImageData(0, 0, canvas.width, canvas.height).data.filter((value, index) => index % 4 === 3)).join();
  }, sprite);
  assert.equal(await outline(now[photo].sprite), await outline(was[photo].sprite));
  // Visitors' browsers are told that the tank has changed, and the editor can go on changing the specimen.
  const after = await view();
  assert.notEqual(after.headers.get('ETag'), before.headers.get('ETag'));
  assert.equal((await after.json()).stock.freshwater[0].sprite, now[photo].sprite);
  const edit = { id: photo, tank: 'freshwater', headDirection: 'none', displaySize: 120, sprite: now[photo].sprite, revision: now[photo].revision,
    details: { name: photo, scientific: '', taxonomy: [], traits: [] } };
  assert.equal((await api('specimens/' + photo, { cookie: alice, method: 'PUT', data: edit })).status, 200);
  // Nothing is left to do.
  assert.deepEqual((await rewriteSprites({ query, page, write: true })).map(line => line.outcome), ['kept as PNG']);
});
