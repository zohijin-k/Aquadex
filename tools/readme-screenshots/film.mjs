// Films a page as an animated WebP: `film(seconds)` as often as wanted, then `save(path)`.
import { writeFileSync } from 'node:fs';
import { animate } from './webp.mjs';

export function filming(page, { pause = 125, quality = .6 } = {}) {
  const shots = [];
  async function film(seconds) {
    for (const end = performance.now() + seconds * 1000; performance.now() < end;) {
      const began = performance.now();
      const png = await page.screenshot();
      await page.waitForTimeout(Math.max(0, pause - (performance.now() - began)));
      shots.push({ png, lasts: performance.now() - began });
    }
  }
  async function save(path) {
    const { width, height } = page.viewportSize();
    const frames = [];
    for (const { png, lasts } of shots) {
      const encoded = await page.evaluate(async ([source, quality]) => {
        const bitmap = await createImageBitmap(await (await fetch(source)).blob());
        const canvas = Object.assign(document.createElement('canvas'), { width: bitmap.width, height: bitmap.height });
        canvas.getContext('2d').drawImage(bitmap, 0, 0);
        return canvas.toDataURL('image/webp', quality).split(',')[1];
      }, ['data:image/png;base64,' + png.toString('base64'), quality]);
      frames.push({ image: Buffer.from(encoded, 'base64'), lasts });
    }
    writeFileSync(path, animate(frames, width, height));
  }
  return { film, save };
}
