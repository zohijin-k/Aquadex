// Takes the stills of the 3D tank that stand behind the catalog, a specimen's page, registration and My page:
// each habitat with nobody in it, and one of them out of focus. Needs a graphics processor and Chromium
// (`npx playwright install chromium`), and public/ served somewhere:
//   python3 -m http.server 8123 --directory public
//   node tools/deep-scenes.mjs http://127.0.0.1:8123 && node tools/stamp.mjs
import { writeFileSync } from 'node:fs';
import { chromium } from 'playwright';

const origin = process.argv[2] ?? 'http://127.0.0.1:8123';
const assets = new URL('../public/assets/', import.meta.url);
const browser = await chromium.launch({ args: ['--use-angle=metal', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
await page.route('**/specimen-preview.js*', async route => {
  const response = await route.fetch();
  const body = (await response.text()).replace('export function previewStock(',
    'export function previewStock() { return { freshwater: [], brackish: [], marine: [] }; }\nfunction usualStock(');
  await route.fulfill({ response, body });
});

async function save(name, shot, width, height, quality, blur = 0) {
  const still = await page.evaluate(async ([source, width, height, quality, blur]) => {
    const image = new Image();
    image.src = 'data:image/png;base64,' + source;
    await image.decode();
    const canvas = Object.assign(document.createElement('canvas'), { width, height });
    const context = canvas.getContext('2d');
    if (blur) context.filter = `blur(${blur}px)`;
    // Drawn past its edges, so that the blur does not fade out there.
    context.drawImage(image, -2 * blur, -2 * blur, width + 4 * blur, height + 4 * blur);
    return canvas.toDataURL('image/webp', quality).split(',')[1];
  }, [shot.toString('base64'), width, height, quality, blur]);
  writeFileSync(new URL(name, assets), Buffer.from(still, 'base64'));
  console.log(name);
}

for (const tank of ['freshwater', 'brackish', 'marine']) {
  await page.goto(origin + '/?preview=aquarium&look=3d&time=day&tank=' + tank);
  await page.locator(`.deep-tank[data-ready="${tank}"]`).waitFor({ state: 'attached' });
  await page.addStyleTag({ content: '.controls, .deep-tank > :not(canvas), .tank-sign-in { display: none !important; }' });
  await page.waitForTimeout(2500);
  const shot = await page.screenshot();
  await save(`deep-scene-${tank}.webp`, shot, 1440, 900, .72);
  if (tank === 'marine') await save('deep-sea.webp', shot, 960, 600, .7, 4);
}
await browser.close();
