// Films the public, read-only tank in production for the top of the README: the tank, one specimen brought
// close, its photo, feeding, and nightfall. It only looks: nothing is signed in to or changed.
//
//   node tools/readme-screenshots/live.mjs [outfile]     # default: docs/screenshots/live-motion.webp
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { filming } from './film.mjs';

const out = process.argv[2] ?? fileURLToPath(new URL('../../docs/screenshots/live-motion.webp', import.meta.url));
const tank = 'https://aquadex-three.vercel.app/?tank=freshwater&time=day#view=5b5a5a5935b192835495d29a45f1cb06';
const browser = await chromium.launch({ args: process.platform === 'darwin' ? ['--use-angle=metal', '--ignore-gpu-blocklist'] : [] });
try {
  const page = await browser.newPage({ viewport: { width: 740, height: 495 } });
  await page.goto(tank);
  await page.locator('.deep-tank[data-ready]').waitFor({ state: 'attached' });
  await page.waitForTimeout(2500);
  const { film, save } = filming(page, { quality: .5 });
  const specimen = page.locator('.deep-specimens button', { hasText: '동남참게' });
  await film(2.2);
  await specimen.evaluate(button => button.click());
  await film(2.6);
  await page.locator('.deep-name:enabled').click({ force: true });
  await page.locator('#viewer-photo-dialog .viewer-photo-gallery img').first().waitFor();
  await film(2);
  // The first Escape closes the photo, the second goes back to the whole tank.
  await page.keyboard.press('Escape');
  await film(.4);
  await page.keyboard.press('Escape');
  await film(1.2);
  await page.locator('#tank-feed').click();
  await film(5);
  await page.locator('#tank-night').click();
  await film(4.5);
  await save(out);
} finally {
  await browser.close();
}
console.log('saved ' + out);
