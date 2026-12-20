// Takes the picture that messengers show beside a shared link: the public, read-only tank in production,
// without its controls. It only looks. Some messengers cut it to the square in its middle.
// Needs a graphics processor and Chromium (`npx playwright install chromium`).
//
// The specimens keep moving, so look at the picture, and take it again if they hide one another.
//
//   node tools/share-thumbnail.mjs && node tools/stamp.mjs     # writes public/assets/share.jpg
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const out = process.argv[2] ?? fileURLToPath(new URL('../public/assets/share.jpg', import.meta.url));
const tank = 'https://aquadex-three.vercel.app/?tank=freshwater&time=day#view=5b5a5a5935b192835495d29a45f1cb06';
const browser = await chromium.launch({ args: ['--use-angle=metal', '--ignore-gpu-blocklist'] });
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1.5 });
  await page.goto(tank);
  await page.locator('.deep-tank[data-ready]').waitFor({ state: 'attached' });
  await page.addStyleTag({ content: '.controls, .deep-tank > :not(canvas), .tank-sign-in { display: none !important; }' });
  await page.waitForTimeout(Number(process.argv[3] ?? 1500));
  // The middle of the tank, so that the specimens are large enough to see: 1200 x 630 pixels.
  await page.screenshot({ path: out, type: 'jpeg', quality: 86, clip: { x: 140, y: 140, width: 800, height: 420 } });
} finally {
  await browser.close();
}
console.log('saved ' + out);
