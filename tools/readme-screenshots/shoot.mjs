// Recaptures every screenshot and the GIF in the README from the current code.
//
//   node tools/readme-screenshots/shoot.mjs [outdir]     # default: docs/screenshots
//
// It starts the same local server as the tests (test/fixture.js: PGlite with the migrations, a fake
// Supabase Auth and Storage, the real API) on 127.0.0.1 and drives headless Chromium. Only example data
// is used: the fixture accounts under example.test, the example tanks and catalog, and the public
// specimen photos in public/assets/photos. The researcher card on the my-page shot is filled with
// made-up values. Nothing reaches a real Supabase project or the network.
//
// The 개체 추가 screens run the segmentation model on the 무늬발게 photo, so the first run takes a
// little longer. Native <select> menus are drawn outside the page and do not appear in headless
// screenshots, so the 도트 해상도 menu is shown closed.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { accounts, fixturePassword, startFixture } from '../../test/fixture.js';
import { speciesCatalog, speciesTaxonomy } from '../../public/specimen-catalog.js';
import { encodeGIF } from './gif.mjs';

const repo = new URL('../../', import.meta.url);
const out = process.argv[2] ?? fileURLToPath(new URL('docs/screenshots/', repo));
mkdirSync(out, { recursive: true });
const asset = path => fileURLToPath(new URL('public/assets/' + path, repo));
const dataUrl = (path, type) => `data:${type};base64,` + readFileSync(asset(path)).toString('base64');

const cleanups = [];
const { origin, api, login } = await startFixture({ after: fn => cleanups.push(fn), diagnostic: () => {} });
const browser = await chromium.launch();
const settle = async page => { await page.waitForLoadState('networkidle'); await page.waitForTimeout(2500); };
async function signIn(page) {
  await page.goto(origin + '/mine');
  await page.locator('#mine-login-open').click();
  await page.locator('#mine-login-email').fill(accounts.alice.email);
  await page.locator('#mine-login-password').fill(fixturePassword);
  await page.locator('#mine-submit-login').click();
  await page.locator('#mine-email-logout').waitFor({ state: 'visible' });
}

try {
  // 수조 3장과 사진 팝업: the example viewer, no account.
  for (const tank of ['freshwater', 'brackish', 'marine']) {
    const page = await browser.newPage({ viewport: { width: 974, height: 712 } });
    await page.goto(origin + '/?preview=aquarium&tank=' + tank);
    await settle(page);
    await page.screenshot({ path: `${out}/${tank}.jpg`, quality: 90 });
    await page.close();
  }
  {
    const page = await browser.newPage({ viewport: { width: 974, height: 712 } });
    await page.goto(origin + '/?preview=aquarium&tank=marine');
    await settle(page);
    await page.getByRole('button', { name: /풀게/ }).first().click({ force: true });
    await page.waitForTimeout(2000);
    await page.screenshot({ path: `${out}/viewer-photo-popup.png` });
    await page.close();
  }
  {
    const page = await browser.newPage({ viewport: { width: 1120, height: 850 } });
    await page.goto(origin + '/lab.html?preview=catalog');
    await settle(page);
    await page.screenshot({ path: `${out}/catalog.jpg`, quality: 90 });
    await page.close();
  }

  const cookie = await login(accounts.alice);
  // 편집자 마이페이지: a made-up researcher card on the built-in diving-helmet avatar.
  {
    const saved = await api('aquarium/researcher', { method: 'PUT', cookie, data: {
      name: '예시 연구자', affiliation: '수서생물 연구실', website: 'https://example.test/',
      email: 'researcher@example.test', instagram: 'https://www.instagram.com/example/', avatar: 'diver-helmet',
    } });
    if (!saved.ok) throw new Error('researcher card: ' + saved.status);
    const page = await browser.newPage({ viewport: { width: 1024, height: 899 } });
    await signIn(page);
    await settle(page);
    await page.screenshot({ path: `${out}/editor-my-page.png` });
    await page.close();
  }

  // 개체 추가: the 무늬발게 photo into the marine tank at 128 px, then its 표본 정보.
  {
    const page = await browser.newPage({ viewport: { width: 1160, height: 826 } });
    await signIn(page);
    await page.goto(origin + '/convert.html');
    await page.locator('#target-tank').selectOption('marine');
    await page.getByLabel('사진 추가').setInputFiles(asset('photos/sanguineus.webp'));
    await page.locator('#continue-registration:enabled').waitFor({ timeout: 120_000 });
    await page.waitForFunction(() => !document.querySelector('#converter-status').textContent, null, { timeout: 120_000 });
    if (!await page.locator('#manual-tools').evaluate(details => details.open)) await page.locator('#manual-tools summary').click();
    await page.locator('#pixel-size').selectOption('128');
    await settle(page);
    await page.screenshot({ path: `${out}/specimen-conversion.jpg`, quality: 90 });

    await page.locator('#continue-registration').click();
    await page.locator('input[name=name]').fill('무늬발게');
    await page.locator('input[name=scientific]').fill('Hemigrapsus sanguineus');
    await page.locator('textarea[name=taxonomy]').fill('절지동물문 > 연갑강 > 십각목\n게하목 > 참게과 > 풀게속');
    await page.locator('textarea[name=traits]').fill('집게 바깥쪽에 붉은 반점이 보인다.\n갑각이 사각형에 가깝고 뒤쪽으로 좁아진다.');
    await page.locator('input[name=name]').focus();
    await page.locator('input[name=name]').blur();
    await settle(page);
    await page.screenshot({ path: `${out}/specimen-registration.jpg`, quality: 90 });
    await page.close();
  }

  // 개체 상세 수정: the example 칠게 illustration and its photo, registered in the brackish tank.
  {
    const entry = speciesCatalog.japonicus;
    const id = crypto.randomUUID();
    const created = await api('specimens', { method: 'POST', cookie, data: {
      id, tank: 'brackish', headDirection: 'none', displaySize: 100, spriteMode: 'illustration',
      sprite: dataUrl('specimens/japonicus.png', 'image/png'), photo: dataUrl('photos/japonicus.webp', 'image/webp'),
      details: { name: entry.name, scientific: entry.scientific, taxonomy: speciesTaxonomy(entry), traits: entry.traits },
    } });
    if (created.status !== 201) throw new Error('example 칠게: ' + created.status);
    const page = await browser.newPage({ viewport: { width: 1340, height: 780 } });
    await signIn(page);
    await page.goto(`${origin}/specimen.html?from=brackish&id=${id}`);
    await page.getByRole('button', { name: '정보 수정', exact: true }).click();
    await page.locator('#edit-sprite').waitFor({ state: 'visible' });
    await settle(page);
    await page.screenshot({ path: `${out}/specimen-editor.jpg`, quality: 90 });
    await page.close();
  }

  // The GIF: the example viewer switching tanks.
  {
    const page = await browser.newPage({ viewport: { width: 740, height: 541 } });
    await page.goto(origin + '/?preview=aquarium&tank=freshwater');
    await settle(page);
    const frames = [];
    for (const tank of ['freshwater', 'brackish', 'marine']) {
      await page.locator(`button[data-tank=${tank}]`).click();
      await page.waitForTimeout(800);
      for (let i = 0; i < 11; i++) {
        frames.push(await page.screenshot());
        await page.waitForTimeout(120);
      }
    }
    const rgba = [];
    for (const png of frames) {
      const encoded = await page.evaluate(async source => {
        const bitmap = await createImageBitmap(await (await fetch(source)).blob());
        const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
        const context = canvas.getContext('2d');
        context.drawImage(bitmap, 0, 0);
        const data = context.getImageData(0, 0, bitmap.width, bitmap.height).data;
        let text = '';
        for (let i = 0; i < data.length; i += 8192) text += String.fromCharCode(...data.subarray(i, i + 8192));
        return btoa(text);
      }, 'data:image/png;base64,' + png.toString('base64'));
      rgba.push(Buffer.from(encoded, 'base64'));
    }
    writeFileSync(`${out}/aquadex-motion.gif`, encodeGIF(rgba, 740, 541, 12));
    await page.close();
  }
} finally {
  await browser.close();
  for (const fn of cleanups.reverse()) await fn();
}
console.log('saved to ' + out);
