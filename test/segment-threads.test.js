// Background removal runs the model on WebAssembly threads only where the browser allows them: on a
// cross-origin isolated page (vercel.json's COOP/COEP headers). Anywhere else it must still work, on one
// thread, without an error.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { chromium } from 'playwright';
import { startFixture } from './fixture.js';

// Sends a real photo straight to the product's segmentation worker and returns what it replied.
function segment(page) {
  return page.evaluate(async () => {
    const bitmap = await createImageBitmap(await (await fetch('/assets/photos/nipponense.webp')).blob());
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = canvas.getContext('2d');
    context.drawImage(bitmap, 0, 0);
    const photo = context.getImageData(0, 0, bitmap.width, bitmap.height);
    const worker = new Worker('/segment-worker.js', { type: 'module' });
    const reply = await new Promise((resolve, reject) => {
      worker.onmessage = ({ data }) => resolve(data);
      worker.onerror = event => reject(new Error(event.message ?? 'worker failed'));
      worker.postMessage({ id: 1, photo });
    });
    worker.terminate();
    return {
      isolated: self.crossOriginIsolated, cores: navigator.hardwareConcurrency,
      threads: reply.threads, error: reply.error ?? null, opaque: reply.confidence?.filter(value => value > 128).length ?? 0,
    };
  });
}

test('the site is served cross-origin isolated, and with require-corp rather than credentialless', async () => {
  // Safari ignores credentialless, and the site embeds nothing from other origins that needs it.
  const config = JSON.parse(await readFile(new URL('../vercel.json', import.meta.url)));
  const headers = Object.fromEntries(config.headers.find(rule => rule.source === '/(.*)').headers.map(({ key, value }) => [key, value]));
  assert.equal(headers['Cross-Origin-Opener-Policy'], 'same-origin');
  assert.equal(headers['Cross-Origin-Embedder-Policy'], 'require-corp');
});

test('background removal uses threads on an isolated page and one thread elsewhere', { timeout: 120_000 }, async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  for (const isolated of [false, true]) {
    const { origin } = await startFixture(t, { isolated });
    const page = await browser.newPage();
    const warnings = [];
    page.on('console', message => { if (['warning', 'error'].includes(message.type())) warnings.push(message.text()); });
    await page.goto(origin + '/lab.html');
    const result = await segment(page);
    assert.equal(result.isolated, isolated);
    assert.equal(result.error, null);
    assert.ok(result.opaque > 1000, 'a cutout came back: ' + JSON.stringify(result));
    if (isolated) assert.equal(result.threads, Math.min(4, Math.max(1, Math.floor(result.cores / 2))));
    else assert.equal(result.threads, 1);
    // Machines with fewer than four cores get one thread either way, so only pin "more than one" where it applies.
    if (isolated && result.cores >= 4) assert.ok(result.threads > 1);
    assert.deepEqual(warnings, []);
    await page.close();
  }
});
