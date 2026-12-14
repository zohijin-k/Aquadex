// The tank backgrounds, researcher avatars and pixel icons are drawn by tools/pixel-assets/draw.mjs.
// The committed files must show exactly what it draws, so that anyone can redraw them from the code.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { chromium } from 'playwright';
import { assets } from '../tools/pixel-assets/draw.mjs';

const root = new URL('../', import.meta.url);

test('every drawn asset in the repository matches its drawing pixel for pixel', { timeout: 60_000 }, async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  for (const [path, draw] of Object.entries(assets)) {
    const drawn = draw();
    const file = await readFile(new URL(path, root));
    if (drawn.format === 'svg') {
      assert.equal(file.toString(), drawn.text, path);
      continue;
    }
    // The browser decodes the PNG or WebP without colour conversion; the drawing has only opaque or clear pixels.
    const decoded = await page.evaluate(async ([base64, type]) => {
      const bytes = Uint8Array.from(atob(base64), character => character.charCodeAt(0));
      const bitmap = await createImageBitmap(new Blob([bytes], { type }), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const context = canvas.getContext('2d');
      context.drawImage(bitmap, 0, 0);
      const { data } = context.getImageData(0, 0, bitmap.width, bitmap.height);
      let text = '';
      for (let i = 0; i < data.length; i += 4) text += data[i + 3] ? String.fromCharCode(data[i], data[i + 1], data[i + 2], 255) : '\0\0\0\0';
      return { width: bitmap.width, height: bitmap.height, pixels: btoa(text) };
    }, [file.toString('base64'), 'image/' + drawn.format]);
    assert.deepEqual([decoded.width, decoded.height], [drawn.width, drawn.height], path);
    const expected = Buffer.from(drawn.rgba);
    const actual = Buffer.from(decoded.pixels, 'base64');
    assert.ok(actual.equals(expected), path + ' differs from its drawing');
  }
});
