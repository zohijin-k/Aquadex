// Runs the site in Chromium, Firefox and WebKit on top of a real local Supabase stack, once with the
// headers vercel.json sends (COOP same-origin + COEP require-corp) and once without COOP/COEP, and
// checks what those two headers could break: logging in, saving a specimen with its photo, seeing the
// photo (owner page, shared viewer popup), an external link in the same tab, a link that opens a new
// window, and the PNG download. It also reads the response headers the stack's Storage API really
// sends and tries those objects from an isolated page. Like check.mjs it only talks to 127.0.0.1.
//
//   (start the stack as described in check.mjs, then)
//   node tools/supabase-local-check/browsers.mjs --workdir /some/scratch/copy [--json out.json] [--browsers chromium,firefox,webkit]
//
// Pages are served over HTTPS with a throwaway self-signed certificate made by `openssl` (WebKit keeps
// the __Host- session cookie only on a secure origin). Links to other sites never reach the network:
// the browser gets a stub page instead. Keys are read from `supabase status` and never printed.
import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:https';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import * as playwright from 'playwright';

const argument = name => {
  const at = process.argv.indexOf('--' + name);
  return at > 0 ? process.argv[at + 1] : undefined;
};
const workdir = argument('workdir') ?? process.cwd();
const browserNames = (argument('browsers') ?? 'chromium,firefox,webkit').split(',');
const firstPort = Number(argument('port') ?? 8490);
const status = JSON.parse(execFileSync('npx', ['-y', 'supabase@3.6.0', 'status', '-o', 'json'], {
  cwd: workdir, stdio: ['ignore', 'pipe', 'ignore'],
}).toString());
const stack = new URL(status.API_URL);
for (const host of [stack.hostname, new URL(status.DB_URL).hostname]) {
  if (!['127.0.0.1', 'localhost', '::1'].includes(host)) throw new Error('Refusing to run against ' + host);
}
const keys = { publishable: status.PUBLISHABLE_KEY, secret: status.SECRET_KEY };
const uptime = () => execFileSync('uptime').toString().trim();
const repo = new URL('../../', import.meta.url);
const photo = name => fileURLToPath(new URL('public/assets/photos/' + name, repo));

// --- an editor account in the local GoTrue -------------------------------------------------------------
const run = randomBytes(4).toString('hex');
const editor = { email: `editor-${run}@example.test`, password: randomBytes(18).toString('base64url') };
const admin = (path, init = {}) => fetch(new URL(path, stack), {
  ...init, headers: { apikey: keys.secret, Authorization: 'Bearer ' + keys.secret, ...init.headers },
});
{
  const created = await admin('/auth/v1/admin/users', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: editor.email, password: editor.password, email_confirm: true }) });
  if (created.status !== 200) throw new Error('could not create the editor account: ' + created.status);
}

// --- Storage response headers, as the stack sends them --------------------------------------------------
const header = (response, names) => Object.fromEntries(names.map(name => [name, response.headers.get(name)]));
const probedHeaders = ['access-control-allow-origin', 'access-control-allow-credentials', 'cross-origin-resource-policy',
  'cross-origin-embedder-policy', 'content-type', 'cache-control', 'vary'];
const probeBucket = 'p3probe-' + run;
const png = readFileSync(new URL('public/assets/researcher-diver-helmet.png', repo));
await admin('/storage/v1/bucket', { method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ id: probeBucket, name: probeBucket, public: true }) });
await admin(`/storage/v1/object/${probeBucket}/probe.png`, { method: 'POST', headers: { 'Content-Type': 'image/png' }, body: png });
const storageHeaders = {};

// --- a TLS front for the stack, so https pages can reach it; it copies status, headers and body as they are
const certificateDir = mkdtempSync(join(tmpdir(), 'aquadex-tls-'));
execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=127.0.0.1',
  '-keyout', join(certificateDir, 'key.pem'), '-out', join(certificateDir, 'cert.pem')], { stdio: 'ignore' });
const tls = { key: readFileSync(join(certificateDir, 'key.pem')), cert: readFileSync(join(certificateDir, 'cert.pem')) };
rmSync(certificateDir, { recursive: true, force: true });

async function serve(port, handler) {
  const server = createServer(tls, async (incoming, outgoing) => {
    try {
      const request = new Request(new URL(incoming.url, `https://127.0.0.1:${port}`), {
        method: incoming.method, headers: incoming.headers, duplex: 'half',
        body: ['GET', 'HEAD'].includes(incoming.method) ? undefined : Readable.toWeb(incoming),
      });
      const { response, headers = {} } = await handler(request);
      const out = new Headers(response.headers);
      for (const [name, value] of Object.entries(headers)) out.set(name, value);
      const all = {};
      out.forEach((value, name) => { if (name !== 'set-cookie') all[name] = value; });
      const cookies = response.headers.getSetCookie?.() ?? [];
      if (cookies.length) all['set-cookie'] = cookies;
      outgoing.writeHead(response.status, all);
      outgoing.end(Buffer.from(await response.arrayBuffer()));
    } catch (error) {
      outgoing.writeHead(500).end(String(error?.message ?? error));
    }
  });
  server.listen(port, '127.0.0.1');
  await once(server, 'listening');
  return server;
}
const storagePort = firstPort + 2;
const storageFront = await serve(storagePort, async request => {
  const url = new URL(request.url);
  const headers = Object.fromEntries([...request.headers].filter(([name]) => !['host', 'connection'].includes(name)));
  const upstream = await fetch(new URL(url.pathname + url.search, stack), { method: request.method, headers });
  return { response: new Response(await upstream.arrayBuffer(), { status: upstream.status, headers: upstream.headers }) };
});
const storageOrigin = `https://127.0.0.1:${storagePort}`;

// --- the app: public/ and /api as on Vercel, with the vercel.json headers on every response --------------
process.env.DATABASE_URL = status.DB_URL;
process.env.SUPABASE_URL = status.API_URL;
process.env.SUPABASE_PUBLISHABLE_KEY = keys.publishable;
process.env.SUPABASE_SECRET_KEY = keys.secret;
process.env.AQUADEX_EDITOR_EMAILS = editor.email;
const { createDispatch } = await import(new URL('api/dispatch.js', repo));
const dispatch = createDispatch();
const config = JSON.parse(await readFile(new URL('vercel.json', repo)));
const apiRewrite = config.rewrites.find(rule => rule.source.startsWith('/api/'));
const mineRewrite = config.rewrites.find(rule => rule.source === '/mine');
const deployed = Object.fromEntries(config.headers.find(rule => rule.source === '/(.*)').headers.map(({ key, value }) => [key, value]));
const withoutIsolation = Object.fromEntries(Object.entries(deployed).filter(([name]) => !/^Cross-Origin-(Opener|Embedder)-Policy$/i.test(name)));
const types = new Map([['html', 'text/html'], ['css', 'text/css'], ['js', 'text/javascript'], ['mjs', 'text/javascript'],
  ['png', 'image/png'], ['jpg', 'image/jpeg'], ['webp', 'image/webp'], ['svg', 'image/svg+xml'], ['wasm', 'application/wasm'],
  ['woff2', 'font/woff2'], ['onnx', 'application/octet-stream']]);
const probeUrl = `${storageOrigin}/storage/v1/object/public/${probeBucket}/probe.png`;
const probePage = `<!doctype html><meta charset=utf-8><body><script type=module>
  const src = ${JSON.stringify(probeUrl)};
  const fresh = () => src + '?r=' + Math.random();
  const image = cors => new Promise(resolve => { const i = new Image(); if (cors) i.crossOrigin = 'anonymous';
    i.onload = () => resolve('loaded'); i.onerror = () => resolve('blocked'); i.src = fresh(); });
  const get = init => fetch(fresh(), init).then(r => 'ok ' + r.type + ' ' + r.status, () => 'blocked');
  window.probe = { isolated: self.crossOriginIsolated,
    'img': await image(false), 'img crossorigin=anonymous': await image(true),
    'fetch (cors)': await get(), 'fetch no-cors': await get({ mode: 'no-cors' }) };
</script>`;

const apps = {};
for (const [name, headers, port] of [['deployed (COOP+COEP)', deployed, firstPort], ['without COOP/COEP', withoutIsolation, firstPort + 1]]) {
  const origin = `https://127.0.0.1:${port}`;
  const server = await serve(port, async request => {
    const url = new URL(request.url);
    if (url.pathname === '/__storage-probe.html') return { response: new Response(probePage, { headers: { 'Content-Type': 'text/html' } }), headers };
    if (url.pathname.startsWith('/api/')) {
      const destination = new URL(apiRewrite.destination.replace(':aquadexPath', url.pathname.slice(5)), url.origin);
      for (const [key, value] of url.searchParams) destination.searchParams.append(key, value);
      return { response: await dispatch.fetch(new Request(destination, request)), headers };
    }
    const path = url.pathname === mineRewrite.source ? mineRewrite.destination : url.pathname;
    const file = path === '/' ? 'index.html' : decodeURIComponent(path.slice(1));
    try {
      const body = await readFile(new URL('public/' + file, repo));
      return { response: new Response(body, { headers: { 'Content-Type': types.get(file.split('.').at(-1)) ?? 'application/octet-stream' } }), headers };
    } catch (error) {
      if (['ENOENT', 'EISDIR'].includes(error.code)) return { response: new Response(null, { status: 404 }), headers };
      throw error;
    }
  });
  apps[name] = { origin, server };
}
{
  const origin = apps['deployed (COOP+COEP)'].origin;
  for (const [label, path, key] of [['public object', `/storage/v1/object/public/${probeBucket}/probe.png`],
    ['object read with the secret key (what the API does)', `/storage/v1/object/authenticated/${probeBucket}/probe.png`, keys.secret]]) {
    const response = await fetch(new URL(path, stack), { headers: { Origin: origin, ...(key && { apikey: key, Authorization: 'Bearer ' + key }) } });
    storageHeaders[label] = { status: response.status, ...header(response, probedHeaders) };
  }
}

// --- the browser runs ---------------------------------------------------------------------------------
const results = { started: new Date().toISOString(), uptimeStart: uptime(), storageHeaders, browsers: {} };
const external = [];
async function newContext(browser, sink) {
  const context = await browser.newContext({ ignoreHTTPSErrors: true, acceptDownloads: true, viewport: { width: 1280, height: 860 } });
  const attach = page => {
    page.on('console', message => { if (message.type() === 'error') sink.console.push(message.text().slice(0, 200)); });
    page.on('pageerror', error => sink.console.push('pageerror ' + error.message.slice(0, 200)));
  };
  context.on('page', attach);
  context.on('requestfailed', request => sink.failed.push(`${request.url().slice(0, 120)} ${request.failure()?.errorText}`));
  // Other sites: a stub page with no COOP/COEP of its own; the request never leaves the machine.
  await context.route(url => url.protocol.startsWith('http') && !['127.0.0.1', 'localhost'].includes(url.hostname), route => {
    external.push(route.request().url());
    return route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>external stub</title><p>external stub</p>' });
  });
  return context;
}
async function step(out, name, fn) {
  const start = Date.now();
  try { out[name] = { ok: true, ...(await fn() ?? {}), ms: Date.now() - start }; }
  catch (error) { out[name] = { ok: false, error: error.message.split('\n')[0].slice(0, 240), ms: Date.now() - start }; }
  console.log(`    ${out[name].ok ? 'ok  ' : 'FAIL'} ${name}${out[name].ok ? '' : ' ' + out[name].error}`);
}
const isolated = page => page.evaluate(() => self.crossOriginIsolated);

try {
  for (const browserName of browserNames) {
    const browser = await playwright[browserName].launch();
    const entry = results.browsers[browserName] = { version: browser.version(), conditions: {} };
    console.log(browserName, entry.version);
    for (const [condition, app] of Object.entries(apps)) {
      console.log('  ' + condition);
      const sink = { console: [], failed: [] };
      const r = entry.conditions[condition] = { uptime: uptime() };
      const owner = await newContext(browser, sink);
      const page = await owner.newPage();
      const name = `호환성 점검 ${browserName} ${condition.startsWith('deployed') ? 'B' : 'A'}`;
      let specimenId;
      await step(r, 'login (real GoTrue through the API)', async () => {
        await page.goto(app.origin + '/mine');
        await page.locator('#mine-login-open').click();
        await page.locator('#mine-login-email').fill(editor.email);
        await page.locator('#mine-login-password').fill(editor.password);
        await page.locator('#mine-submit-login').click();
        await page.locator('#mine-email-logout').waitFor({ state: 'visible', timeout: 20_000 });
        return { crossOriginIsolated: await isolated(page) };
      });
      await step(r, 'download the converted PNG', async () => {
        await page.goto(app.origin + '/convert.html');
        await page.getByLabel('사진 추가').setInputFiles(photo('paucidens-wu-2019-fig3.jpg'));
        await page.locator('#download-sprite:enabled').waitFor({ timeout: 120_000 });
        const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#download-sprite').click()]);
        const bytes = readFileSync(await download.path());
        if (bytes.subarray(1, 4).toString() !== 'PNG') throw new Error('not a PNG');
        return { filename: download.suggestedFilename(), bytes: bytes.length };
      });
      await step(r, 'save a specimen with its photo (real Storage upload)', async () => {
        await page.locator('#continue-registration:enabled').click();
        await page.locator('input[name=name]').fill(name);
        const saved = page.waitForResponse(response => new URL(response.url()).pathname === '/api/specimens' && response.request().method() === 'POST', { timeout: 60_000 });
        await page.locator('#place-specimen').click();
        const response = await saved;
        if (response.status() !== 201) throw new Error('POST /api/specimens ' + response.status());
        specimenId = JSON.parse(response.request().postData()).id;
        await page.waitForURL('**/?tank=**', { timeout: 30_000 });
        return { status: response.status() };
      });
      await step(r, 'owner sees the stored photo', async () => {
        await page.goto(`${app.origin}/specimen.html?from=freshwater&id=${specimenId}`);
        const image = page.locator('#registered-gallery img').first();
        await image.waitFor({ timeout: 20_000 });
        await page.waitForFunction(() => document.querySelector('#registered-gallery img')?.naturalWidth > 0, null, { timeout: 20_000 });
        return { src: (await image.getAttribute('src')).replace(/[0-9a-f-]{36}/g, ':id').slice(0, 80) };
      });
      let sharedUrl;
      await step(r, 'turn sharing on and set a researcher card with example links', async () => {
        const saved = await page.evaluate(async () => (await fetch('/api/aquarium/researcher', {
          method: 'PUT', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: '예시 연구자', affiliation: '예시 연구실', website: 'https://example.test/',
            email: 'researcher@example.test', instagram: 'https://www.instagram.com/example/', avatar: 'diver-helmet' }),
        })).status);
        if (saved !== 200) throw new Error('PUT researcher ' + saved);
        await page.goto(app.origin + '/mine');
        await page.waitForLoadState('networkidle');
        if (!(await page.locator('#mine-share-url').inputValue()).includes('#view=')) {
          await page.locator('#mine-share-toggle:enabled').click();
          await page.waitForFunction(() => document.querySelector('#mine-share-url').value.includes('#view='), null, { timeout: 15_000 });
        }
        sharedUrl = await page.locator('#mine-share-url').inputValue();
      });
      const visitor = await newContext(browser, sink);
      const view = await visitor.newPage();
      await step(r, 'visitor opens the shared photo popup', async () => {
        await view.goto(sharedUrl);
        await view.locator('button[data-tank=freshwater]').click();
        await view.getByRole('button', { name: name + ' 사진 보기' }).first().click({ timeout: 20_000 });
        await view.waitForFunction(() => document.querySelector('#viewer-photo-gallery img')?.naturalWidth > 0, null, { timeout: 20_000 });
        await view.keyboard.press('Escape');
        return { crossOriginIsolated: await isolated(view) };
      });
      await step(r, 'researcher website link opens a new window', async () => {
        await view.getByRole('button', { name: '연구자', exact: true }).click();
        const link = view.getByRole('dialog').getByRole('link', { name: '웹사이트' });
        const rel = await link.getAttribute('rel');
        const [popup] = await Promise.all([visitor.waitForEvent('page'), link.click()]);
        await popup.waitForLoadState();
        const opener = await popup.evaluate(() => window.opener === null ? 'null' : 'set');
        const back = await isolated(view);
        await view.getByRole('dialog').getByRole('button', { name: '연구자 정보 닫기' }).click();
        await popup.close();
        return { popupUrl: popup.url(), opener, openerStillIsolated: back, rel };
      });
      await step(r, 'example card: external source link in the same tab, then back', async () => {
        await view.goto(app.origin + '/lab.html?preview=catalog');
        await view.locator('a[href*="specimen.html"]').first().click();
        await view.locator('#specimen-photo-source').waitFor({ state: 'visible', timeout: 20_000 });
        const href = await view.locator('#specimen-photo-source').getAttribute('href');
        await view.locator('#specimen-photo-source').click();
        await view.waitForURL(url => !['127.0.0.1', 'localhost'].includes(url.hostname), { timeout: 20_000 });
        await view.goBack();
        await view.locator('#specimen-photo-source').waitFor({ state: 'visible', timeout: 20_000 });
        return { externalHost: new URL(href).hostname, backIsolated: await isolated(view) };
      });
      await step(r, 'Storage objects with the stack\'s real headers, loaded from this page', async () => {
        const probe = await visitor.newPage();
        await probe.goto(app.origin + '/__storage-probe.html');
        await probe.waitForFunction(() => window.probe, null, { timeout: 20_000 });
        return { probe: await probe.evaluate(() => window.probe) };
      });
      await visitor.close();
      await step(r, 'delete the specimen (Storage objects removed)', async () => {
        const removed = await page.evaluate(async id => {
          const list = await (await fetch('/api/specimens')).json();
          const record = list.freshwater.find(item => item.id === id);
          return (await fetch('/api/specimens/' + id, { method: 'DELETE', headers: { 'If-Match': record.revision } })).status;
        }, specimenId);
        if (removed !== 200) throw new Error('DELETE ' + removed);
      });
      await owner.close();
      r.consoleErrors = sink.console;
      r.failedRequests = sink.failed;
      writeFileSync(argument('json') ?? '/dev/null', JSON.stringify(results, null, 2));
    }
    await browser.close();
  }
} finally {
  results.finished = new Date().toISOString();
  results.uptimeEnd = uptime();
  results.externalRequestsStubbed = [...new Set(external.map(url => new URL(url).origin))];
  await admin(`/storage/v1/bucket/${probeBucket}/empty`, { method: 'POST' });
  await admin(`/storage/v1/bucket/${probeBucket}`, { method: 'DELETE' });
  for (const { server } of Object.values(apps)) { server.close(); server.closeAllConnections?.(); }
  storageFront.close(); storageFront.closeAllConnections?.();
  if (argument('json')) writeFileSync(argument('json'), JSON.stringify(results, null, 2));
}
const steps = Object.values(results.browsers).flatMap(browser => Object.values(browser.conditions))
  .flatMap(condition => Object.values(condition).filter(value => value && typeof value === 'object' && 'ok' in value));
const failed = steps.filter(item => !item.ok).length;
console.log(`\nStorage headers: ${JSON.stringify(storageHeaders)}`);
console.log(`${steps.length - failed} passed, ${failed} failed.`);
process.exit(failed ? 1 : 0);
