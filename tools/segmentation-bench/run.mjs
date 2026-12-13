// Measures the photo pipeline in headless Chromium: how well each way of cutting out a specimen keeps
// it on synthetic photos with a known outline, what it keeps on the 12 example photos, how long each
// step takes and how much memory the model needs.
//
//   node tools/segmentation-bench/run.mjs [--out DIR] [--repeat 10] [--port 8411]
//        [--original PATH_TO_FP32_isnet-general-use.onnx] [--threads 1,4] [--only accuracy,real,stages,inference,memory]
//
// --original compares the repository's 8-bit model with the 179 MB model it was made from
// (tools/compress-isnet.py). That file is not in the repository; download it yourself.
// --threads above 1 needs cross-origin isolation, which the product does not have; the bench serves the
// pages with COOP/COEP headers only for that part, on the next port.
import { execFileSync } from 'node:child_process';
import { createReadStream, existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { cpus, totalmem, release, arch } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const argument = (name, fallback) => {
  const at = process.argv.indexOf('--' + name);
  return at > 0 ? process.argv[at + 1] : fallback;
};
const out = argument('out', fileURLToPath(new URL('./results/', import.meta.url)));
const repeat = Number(argument('repeat', 10));
const port = Number(argument('port', 8411));
const originalModel = argument('original');
const threads = argument('threads', '1').split(',').map(Number);
const only = new Set(argument('only', 'accuracy,real,stages,inference,memory').split(','));
const root = fileURLToPath(new URL('../../public/', import.meta.url));
const bench = fileURLToPath(new URL('./', import.meta.url));
const types = { html: 'text/html', js: 'text/javascript', mjs: 'text/javascript', wasm: 'application/wasm', onnx: 'application/octet-stream', webp: 'image/webp', jpg: 'image/jpeg', png: 'image/png' };

function serve(listenPort, isolated) {
  const server = createServer((request, response) => {
    const path = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
    let file;
    let base = root;
    if (path === '/') [file, base] = [join(bench, 'index.html'), bench];
    else if (path.startsWith('/__bench/')) [file, base] = [join(bench, path.slice(9)), bench];
    else if (path === '/__original/isnet-general-use.onnx' && originalModel) [file, base] = [originalModel, originalModel];
    else file = join(root, path);
    if (!file.startsWith(base) || !existsSync(file) || !statSync(file).isFile()) {
      response.writeHead(404).end();
      return;
    }
    response.writeHead(200, {
      'Content-Type': types[file.split('.').pop()] ?? 'application/octet-stream',
      'Content-Length': statSync(file).size,
      ...(isolated && { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' }),
    });
    createReadStream(file).pipe(response);
  });
  return new Promise(resolve => server.listen(listenPort, '127.0.0.1', () => resolve(server)));
}

// Resident memory of Chromium's processes, from the operating system, sampled while the page works.
function processTree(rootPid) {
  const rows = execFileSync('ps', ['-axo', 'pid=,ppid=,rss=,command=']).toString().trim().split('\n').map(line => {
    const [pid, ppid, rss, ...command] = line.trim().split(/\s+/);
    return { pid: Number(pid), ppid: Number(ppid), rss: Number(rss) * 1024, type: (command.join(' ').match(/--type=([a-z-]+)/) ?? [, 'browser'])[1] };
  });
  const tree = new Set([rootPid]);
  for (let grown = true; grown;) {
    grown = false;
    for (const row of rows) if (tree.has(row.ppid) && !tree.has(row.pid)) tree.add(row.pid), grown = true;
  }
  return rows.filter(row => tree.has(row.pid));
}

function sampler(rootPid) {
  let peak = { total: 0, renderer: 0 };
  const take = () => {
    const tree = processTree(rootPid);
    const total = tree.reduce((sum, row) => sum + row.rss, 0);
    const renderer = Math.max(0, ...tree.filter(row => row.type === 'renderer').map(row => row.rss));
    peak = { total: Math.max(peak.total, total), renderer: Math.max(peak.renderer, renderer) };
    return { total, renderer };
  };
  const timer = setInterval(take, 100);
  return { now: take, peak: () => peak, reset: () => { peak = { total: 0, renderer: 0 }; }, stop: () => clearInterval(timer) };
}

mkdirSync(out, { recursive: true });
const plain = await serve(port, false);
const isolated = await serve(port + 1, true);
const server = await chromium.launchServer({ headless: true, args: ['--enable-precise-memory-info'] });
const browser = await chromium.connect(server.wsEndpoint());
const memoryWatch = sampler(server.process().pid);
const save = () => writeFileSync(join(out, 'results.json'), JSON.stringify(report, null, 2));
const report = {
  environment: {
    date: new Date().toISOString(), node: process.version, os: release() + ' ' + arch(), cpu: cpus()[0].model, cores: cpus().length,
    memoryGiB: Math.round(totalmem() / 2 ** 30), chromium: browser.version(), headless: true, repeat,
  },
};

async function open(listenPort) {
  const page = await browser.newPage();
  page.on('pageerror', error => console.error('page error', error.message));
  await page.goto(`http://127.0.0.1:${listenPort}/`);
  await page.waitForFunction(() => window.bench);
  return page;
}

try {
  const page = await open(port);
  report.fidelity = await page.evaluate(() => window.bench.sameAsProduct());
  if (report.fidelity.some(check => check.differentPixels)) throw new Error('bench worker differs from the product worker: ' + JSON.stringify(report.fidelity));
  if (only.has('accuracy')) {
    console.log('accuracy on synthetic scenes…');
    report.accuracy = await page.evaluate(withOriginal => window.bench.accuracy({ withOriginal }), Boolean(originalModel));
    save();
  }
  if (only.has('real')) {
    console.log('example photos…');
    const names = ['abbreviatus', 'dehaani', 'denticulata', 'digitalis', 'japonica', 'japonicus', 'macrodactylus', 'nipponense', 'penicillatus', 'planirostris', 'sanguineus']
      .map(name => name + '.webp').concat('paucidens-wu-2019-fig3.jpg');
    report.real = await page.evaluate(([list, withOriginal]) => window.bench.realPhotos(list, { withOriginal }), [names, Boolean(originalModel)]);
    mkdirSync(join(out, 'sheets'), { recursive: true });
    for (const row of report.real) {
      writeFileSync(join(out, 'sheets', row.photo.replace(/\.\w+$/, '.png')), Buffer.from(row.sheet, 'base64'));
      delete row.sheet;
    }
    save();
  }
  if (only.has('stages')) {
    console.log('pre- and post-processing…');
    report.stages = await page.evaluate(count => window.bench.stages({ repeat: count }), repeat);
    save();
  }
  await page.close();

  if (only.has('inference')) {
    console.log('model load and inference…');
    const fresh = await open(port);
    report.inference = await fresh.evaluate(count => window.bench.inference({ repeat: count }), repeat);
    await fresh.close();
    save();
    if (threads.some(count => count > 1)) {
      const isolatedPage = await open(port + 1);
      report.threadsExperiment = await isolatedPage.evaluate(([count, list]) => window.bench.inference({ repeat: count, cold: 0, threads: list }), [repeat, threads]);
      await isolatedPage.close();
    save();
    }
  }

  if (only.has('memory')) {
    console.log('memory…');
    // A fresh isolated page, so measureUserAgentSpecificMemory can attribute the worker's memory.
    const probe = await open(port + 1);
    const cdp = await probe.context().newCDPSession(probe);
    await cdp.send('Performance.enable');
    const metrics = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics
      .filter(metric => ['JSHeapUsedSize', 'JSHeapTotalSize'].includes(metric.name)).map(metric => [metric.name, metric.value]));
    await new Promise(resolve => setTimeout(resolve, 500));
    const before = { page: await probe.evaluate(() => window.bench.memory()), cdpMainThread: await metrics(), os: memoryWatch.now() };
    memoryWatch.reset();
    await probe.evaluate(() => window.bench.warmShared());
    const loadedPeak = memoryWatch.peak();
    await new Promise(resolve => setTimeout(resolve, 500));
    const after = { page: await probe.evaluate(() => window.bench.memory()), cdpMainThread: await metrics(), os: memoryWatch.now() };
    memoryWatch.reset();
    for (let round = 0; round < 3; round++) await probe.evaluate(() => window.bench.warmShared());
    const runPeak = memoryWatch.peak();
    await probe.evaluate(() => window.bench.release());
    await new Promise(resolve => setTimeout(resolve, 1500));
    const released = { page: await probe.evaluate(() => window.bench.memory()), os: memoryWatch.now() };
    report.memory = { before, afterModelLoad: after, peakDuringFirstLoad: loadedPeak, peakDuringThreeWarmRuns: runPeak, afterWorkerTerminated: released };
    await probe.close();
  }
} finally {
  memoryWatch.stop();
  await browser.close();
  await server.close();
  plain.close();
  isolated.close();
}
writeFileSync(join(out, 'results.json'), JSON.stringify(report, null, 2));
console.log('wrote', join(out, 'results.json'));
