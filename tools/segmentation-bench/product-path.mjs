// Times background removal on the product path (/convert.html → 사진 추가 → cutout shown; a version from
// before the background was removed by itself also has [배경 제거] pressed for it),
// logged out (this path sends no /api requests), for two versions of the site side by side in one browser
// build on one machine with the same photo. Each condition gets its own static server that sends that
// version's vercel.json headers on every response:
//   before  = the --before copy with its own vercel.json headers
//   after   = the --after copy with its own vercel.json headers
//   control = the --after copy with COOP/COEP removed (separates the header effect from code changes)
// Rounds rotate the order of the conditions. Records the wall time from the photo being shown (or, in such
// an earlier version, from the click) until the button reports the cutout, the thread count the worker reports, crossOriginIsolated, every request (status, bytes,
// same-origin or not), failed requests, console errors and warnings, and peak RSS of the browser's processes.
//
//   git archive 44f17ca | tar -x -C /tmp/before && git archive HEAD | tar -x -C /tmp/after
//   node tools/segmentation-bench/product-path.mjs --before /tmp/before --after /tmp/after \
//        [--browser chromium|chrome|webkit|firefox] [--cold 3] [--warm 8] [--photo PATH] [--out FILE.json]
//
// RSS is only meaningful for Chromium: WebKit's web content processes are not children of the process
// Playwright starts.
import { execFileSync } from 'node:child_process';
import { createReadStream, existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import * as playwright from 'playwright';

const argument = (name, fallback) => { const at = process.argv.indexOf('--' + name); return at > 0 ? process.argv[at + 1] : fallback; };
const dirs = { before: argument('before'), after: argument('after') };
if (!dirs.before || !dirs.after) throw new Error('--before and --after are required');
const browserName = argument('browser', 'chromium');
const coldRounds = argument('cold', '3');
const warmRounds = argument('warm', '8');
const photo = argument('photo', join(dirs.after, 'public/assets/photos/nipponense.webp'));
const uptime = () => execFileSync('uptime').toString().trim().replace(/.*load averages?: /, '');
const types = { html: 'text/html; charset=utf-8', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', wasm: 'application/wasm', onnx: 'application/octet-stream', webp: 'image/webp', jpg: 'image/jpeg', png: 'image/png', svg: 'image/svg+xml', woff2: 'font/woff2', json: 'application/json', txt: 'text/plain' };

function headersOf(dir, strip) {
  const config = JSON.parse(readFileSync(join(dirs[dir], 'vercel.json'), 'utf8'));
  const list = config.headers.find(rule => rule.source === '/(.*)').headers;
  return Object.fromEntries(list.filter(h => !strip || !/^Cross-Origin-(Opener|Embedder)-Policy$/.test(h.key)).map(h => [h.key, h.value]));
}
function serve(port, dir, headers) {
  const root = join(dirs[dir], 'public');
  const server = createServer((request, response) => {
    let path = decodeURIComponent(new URL(request.url, 'http://x').pathname);
    if (path.endsWith('/')) path += 'index.html';
    const file = join(root, path);
    const common = { 'Cache-Control': 'public, max-age=0, must-revalidate', ...headers };
    if (!file.startsWith(root) || !existsSync(file) || !statSync(file).isFile()) {
      response.writeHead(404, common).end();
      return;
    }
    response.writeHead(200, { ...common, 'Content-Type': types[file.split('.').pop()] ?? 'application/octet-stream', 'Content-Length': statSync(file).size });
    createReadStream(file).pipe(response);
  });
  return new Promise(resolve => server.listen(port, '127.0.0.1', () => resolve(server)));
}
function processTree(rootPid) {
  const rows = execFileSync('ps', ['-axo', 'pid=,ppid=,rss=']).toString().trim().split('\n').map(line => {
    const [pid, ppid, rss] = line.trim().split(/\s+/).map(Number);
    return { pid, ppid, rss: rss * 1024 };
  });
  const tree = new Set([rootPid]);
  for (let grown = true; grown;) {
    grown = false;
    for (const row of rows) if (tree.has(row.ppid) && !tree.has(row.pid)) tree.add(row.pid), grown = true;
  }
  return rows.filter(row => tree.has(row.pid));
}
function sampler(rootPid) {
  let peak = 0;
  const take = () => { const t = processTree(rootPid).reduce((s, r) => s + r.rss, 0); peak = Math.max(peak, t); return t; };
  const timer = setInterval(take, 150);
  return { now: take, peak: () => peak, reset: () => { peak = 0; }, stop: () => clearInterval(timer) };
}
const mb = b => Math.round(b / 2 ** 20);
const median = xs => { const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2); };
const pct = (xs, p) => { const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.max(0, Math.round(p * (s.length - 1))))]; };

const conditions = [
  { key: 'before', dir: 'before', port: 8491, headers: headersOf('before', false) },
  { key: 'after', dir: 'after', port: 8492, headers: headersOf('after', false) },
  { key: 'control', dir: 'after', port: 8493, headers: headersOf('after', true) },
];
const report = { browser: browserName, photo: photo.split('/').slice(-1)[0], started: new Date().toISOString(), coldRounds: +coldRounds, warmRounds: +warmRounds, rounds: [], conditions: {} };
const out = argument('out', `product-path-${browserName}.json`);
const save = () => writeFileSync(out, JSON.stringify(report, null, 2));

try {
  for (const c of conditions) {
    c.server = await serve(c.port, c.dir, c.headers);
    c.origin = `http://127.0.0.1:${c.port}`;
    const engine = browserName === 'chrome' ? 'chromium' : browserName;
    c.bserver = await playwright[engine].launchServer({ headless: true, ...(browserName === 'chrome' && { channel: 'chrome' }) });
    c.browser = await playwright[engine].connect(c.bserver.wsEndpoint());
    c.memory = sampler(c.bserver.process().pid);
    c.context = await c.browser.newContext();
    await c.context.addInitScript(() => {
      window.__threads = [];
      const Native = window.Worker;
      window.Worker = class extends Native {
        constructor(...args) {
          super(...args);
          this.addEventListener('message', ({ data }) => { if (data && 'id' in data) window.__threads.push(data.threads ?? null); });
        }
      };
    });
    c.errors = []; c.requests = []; c.failed = [];
    c.context.on('page', page => {
      page.on('pageerror', e => c.errors.push('pageerror ' + e.message.slice(0, 200)));
      page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') c.errors.push(m.type() + ' ' + m.text().slice(0, 200)); });
    });
    c.context.on('requestfailed', r => c.failed.push(`${r.method()} ${r.url()} ${r.failure()?.errorText}`));
    c.context.on('requestfinished', async r => {
      const sizes = await r.sizes().catch(() => null);
      const resp = await r.response().catch(() => null);
      c.requests.push({ url: r.url().replace(c.origin, ''), sameOrigin: r.url().startsWith(c.origin) || r.url().startsWith('data:') || r.url().startsWith('blob:'), status: resp?.status() ?? null, bytes: sizes ? sizes.responseBodySize : null, type: r.resourceType() });
    });
    c.page = await c.context.newPage();
    report.conditions[c.key] = { version: c.browser.version(), headers: c.headers, cold: [], warm: [] };
  }

  async function run(c, fresh) {
    const { page } = c;
    if (fresh) {
      c.requests.length = 0;
      await page.goto(c.origin + '/convert.html', { waitUntil: 'load' });
    }
    const isolated = await page.evaluate(() => ({ coi: self.crossOriginIsolated, sab: typeof SharedArrayBuffer === 'function', cores: navigator.hardwareConcurrency }));
    const nThreads = await page.evaluate(() => window.__threads.length);
    c.memory.reset();
    // A version that removes the background by itself has disabled the button by the time the photo is
    // shown, and is timed from there. Any other resolves to null and is timed from a click below.
    await page.evaluate(() => {
      const original = document.getElementById('original');
      const button = document.getElementById('toggle-cutout');
      window.__cutout = new Promise(resolve => {
        let start;
        const observer = new MutationObserver(() => {
          if (start === undefined) {
            if (original.hidden) return;
            if (button.disabled) start = performance.now();
            else { observer.disconnect(); resolve(null); }
          } else if (button.getAttribute('aria-pressed') === 'true' && !button.disabled) {
            observer.disconnect();
            resolve(performance.now() - start);
          }
        });
        observer.observe(original, { attributes: true, attributeFilter: ['hidden'] });
        observer.observe(button, { attributes: true });
      });
    });
    await page.getByLabel('사진 추가').setInputFiles(photo);
    await page.locator('#original:not([hidden])').waitFor();
    const wallMs = await page.evaluate(() => window.__cutout) ?? await page.evaluate(() => new Promise(resolve => {
      const button = document.getElementById('toggle-cutout');
      const start = performance.now();
      new MutationObserver((_, o) => {
        if (button.getAttribute('aria-pressed') === 'true' && !button.disabled) { o.disconnect(); resolve(performance.now() - start); }
      }).observe(button, { attributes: true });
      button.click();
    }));
    const ok = await page.evaluate(() => {
      const canvas = document.getElementById('sprite');
      return canvas.getContext('2d').getImageData(0, 0, 1, 1).data[3] === 0 && !document.getElementById('converter-status').hasAttribute('data-error');
    });
    await page.waitForFunction(n => window.__threads.length > n, nThreads, { timeout: 3000 }).catch(() => {});
    const threads = await page.evaluate(() => window.__threads.at(-1));
    const sample = { wallMs: Math.round(wallMs), ok, threads: threads ?? 1, ...isolated, peakRssMB: mb(c.memory.peak()) };
    if (fresh) {
      await page.waitForTimeout(300);
      const reqs = c.requests.slice();
      sample.requests = reqs.length;
      sample.crossOrigin = reqs.filter(r => !r.sameOrigin).map(r => r.url);
      sample.non2xx = reqs.filter(r => r.status && (r.status < 200 || r.status >= 400)).map(r => `${r.status} ${r.url}`);
      sample.bytesMB = +(reqs.reduce((s, r) => s + (r.bytes ?? 0), 0) / 2 ** 20).toFixed(2);
      sample.model = reqs.filter(r => /\.(onnx|wasm|mjs)$/.test(r.url)).map(r => `${r.status} ${r.url} ${r.bytes}`);
    }
    return sample;
  }

  for (let round = 0; round < +coldRounds + +warmRounds; round++) {
    const fresh = round < +coldRounds;
    const load = uptime();
    report.rounds.push({ round, kind: fresh ? 'cold' : 'warm', load, at: new Date().toISOString() });
    // rotate the order each round so no condition always runs first
    const order = conditions.map((_, i) => conditions[(i + round) % conditions.length]);
    for (const c of order) {
      const s = await run(c, fresh);
      report.conditions[c.key][fresh ? 'cold' : 'warm'].push({ round, load, ...s });
      console.log(round, fresh ? 'cold' : 'warm', c.key, s.wallMs, 'ms threads', s.threads, 'coi', s.coi, 'ok', s.ok, 'rss', s.peakRssMB, s.crossOrigin ? `req ${s.requests} xo ${s.crossOrigin.length} bad ${s.non2xx.length} MB ${s.bytesMB}` : '', 'load', load);
      save();
    }
  }
  for (const c of conditions) {
    const r = report.conditions[c.key];
    r.errors = [...new Set(c.errors)];
    r.failed = [...new Set(c.failed)];
    for (const kind of ['cold', 'warm']) {
      const xs = r[kind].map(s => s.wallMs);
      if (xs.length) r[kind + 'Summary'] = { n: xs.length, median: median(xs), p10: pct(xs, 0.1), p90: pct(xs, 0.9), min: Math.min(...xs), max: Math.max(...xs), allOk: r[kind].every(s => s.ok) };
    }
  }
  const b = report.conditions.before.warmSummary, a = report.conditions.after.warmSummary, k = report.conditions.control.warmSummary;
  if (a && b) report.speedup = { afterVsBefore: +(b.median / a.median).toFixed(2), controlVsBefore: +(b.median / k.median).toFixed(2), afterVsControl: +(k.median / a.median).toFixed(2) };
  console.log(JSON.stringify(Object.fromEntries(Object.entries(report.conditions).map(([key, v]) => [key, { cold: v.coldSummary, warm: v.warmSummary, errors: v.errors.length, failed: v.failed.length }]))), JSON.stringify(report.speedup));
} finally {
  report.finished = new Date().toISOString();
  save();
  for (const c of conditions) {
    c.memory?.stop();
    await c.browser?.close().catch(() => {});
    await c.bserver?.close().catch(() => {});
    c.server?.close();
  }
}
