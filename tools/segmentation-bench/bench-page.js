// Runs inside Chromium. run.mjs calls these through page.evaluate and keeps only the numbers.
import { findPhotoCutout, illustrateCutout, pixelateOutline, readPhoto, renderSprite, subjectPixels, encodeSpriteImage } from '/sprite-renderer.js';
import { encodePhoto } from '/specimen-storage.js';
import { segmentPhoto } from '/segment-photo.js';
import { makeScene, scenes } from '/__bench/scenes.js';

const quantized = '/assets/segmentation/isnet-general-use.onnx';
const original = '/__original/isnet-general-use.onnx';
let nextId = 0;

function worker() {
  const instance = new Worker('/__bench/bench-worker.js', { type: 'module' });
  const pending = new Map();
  instance.addEventListener('message', ({ data }) => {
    const request = pending.get(data.id);
    pending.delete(data.id);
    if (data.error) request.reject(new Error(data.error));
    else request.resolve(data);
  });
  return {
    segment(photo, { backdrop, model = quantized, threads = 1 } = {}) {
      const id = ++nextId;
      return new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject });
        instance.postMessage({ id, photo, backdrop, model, threads });
      });
    },
    close: () => instance.terminate(),
  };
}

let shared;
const benchWorker = () => (shared ??= worker());

function score(mask, truth, thin, feeler = thin) {
  let both = 0, either = 0, thinKept = 0, thinAll = 0, feelerKept = 0, feelerAll = 0, falseBackdrop = 0, backdrop = 0;
  for (let index = 0; index < truth.length; index++) {
    const kept = mask[index] > 0;
    both += Number(kept && truth[index]);
    either += Number(kept || truth[index]);
    thinAll += thin[index];
    thinKept += Number(kept && thin[index]);
    feelerAll += feeler[index];
    feelerKept += Number(kept && feeler[index]);
    backdrop += Number(!truth[index]);
    falseBackdrop += Number(kept && !truth[index]);
  }
  return {
    iou: both / either,
    thinRecall: thinKept / thinAll,
    feelerRecall: feelerKept / feelerAll,
    backdropKept: falseBackdrop / backdrop,
  };
}

// The masks each way of cutting out produces, decided the way the product decides them.
async function cutouts(photo, { model = quantized, segmenter = benchWorker() } = {}) {
  const width = photo.width;
  const results = {};
  const colour = findPhotoCutout(photo);
  results.colour = colour
    ? subjectPixels(colour.confidence, { threshold: colour.preserveAlpha ? 1 : 97, width, isolate: colour.isolate })
    : null;
  let matte;
  try {
    matte = await segmenter.segment(photo, { model });
    results.modelRaw = Uint8Array.from(matte.probability, value => Number(value >= 128));
    results.model = subjectPixels(matte.confidence, { threshold: 128, width, isolate: true, softEdges: true });
  } catch (error) {
    results.modelError = error.message;
  }
  const dark = findPhotoCutout(photo, { darkOnly: true });
  if (dark) {
    results.darkColour = subjectPixels(dark.confidence, { threshold: dark.preserveAlpha ? 1 : 97, width, isolate: dark.isolate });
    try {
      const refined = await segmenter.segment(photo, { model, backdrop: dark.confidence });
      results.dark = subjectPixels(refined.confidence, { threshold: 128, width, isolate: dark.isolate, softEdges: true });
    } catch (error) {
      results.darkError = error.message;
    }
  }
  // What the editor sees after the automatic step and, if needed, one press of 배경 제거.
  results.product = results.dark ?? results.darkColour ?? results.model ?? results.colour;
  results.productPath = results.dark ? '검은 배경: 색 분리 → 모델로 다듬기'
    : results.darkColour ? '검은 배경: 색 분리(모델 실패)'
      : results.model ? '모델(IS-Net) + refineMatte' : results.colour ? '색 분리(모델 실패 시 대체)' : '실패';
  return { results, matte };
}

export async function accuracy({ withOriginal = false } = {}) {
  const rows = [];
  for (const name of Object.keys(scenes)) {
    const { photo, truth, thin, feeler } = makeScene(name);
    const { results, matte } = await cutouts(photo);
    const row = { scene: name, cause: scenes[name].cause, productPath: results.productPath };
    for (const method of ['colour', 'darkColour', 'modelRaw', 'model', 'dark', 'product']) {
      row[method] = results[method] ? score(results[method], truth, thin, feeler) : null;
    }
    if (results.modelError) row.modelError = results.modelError;
    if (withOriginal && matte) {
      const full = await benchWorker().segment(photo, { model: original });
      let difference = 0, largest = 0;
      for (let index = 0; index < full.probability.length; index++) {
        const gap = Math.abs(full.probability[index] - matte.probability[index]);
        difference += gap;
        largest = Math.max(largest, gap);
      }
      const fullMask = subjectPixels(full.confidence, { threshold: 128, width: photo.width, isolate: true, softEdges: true });
      row.originalModel = score(fullMask, truth, thin, feeler);
      row.quantization = {
        meanAbsProbability: difference / full.probability.length / 255,
        maxAbsProbability: largest / 255,
        maskAgreementIoU: score(results.model, fullMask, new Uint8Array(fullMask.length).fill(0)).iou,
      };
    }
    rows.push(row);
  }
  return rows;
}

// The bench worker must compute exactly what the product worker computes.
export async function sameAsProduct() {
  const checks = [];
  for (const name of ['white', 'black', 'busy']) {
    const { photo } = makeScene(name);
    const dark = findPhotoCutout(photo, { darkOnly: true });
    const product = await segmentPhoto(photo, dark?.confidence);
    const bench = await benchWorker().segment(photo, { backdrop: dark?.confidence });
    let different = 0;
    for (let index = 0; index < product.confidence.length; index++) different += Number(product.confidence[index] !== bench.confidence[index]);
    checks.push({ scene: name, differentPixels: different });
  }
  return checks;
}

function overlay(photo, mask) {
  const canvas = new OffscreenCanvas(photo.width, photo.height);
  const context = canvas.getContext('2d');
  const image = new ImageData(new Uint8ClampedArray(photo.data), photo.width, photo.height);
  for (let index = 0; index < mask.length; index++) {
    if (mask[index]) continue;
    const offset = index * 4;
    const checker = ((index % photo.width >> 4) + (Math.floor(index / photo.width) >> 4)) % 2 ? 235 : 200;
    image.data.set([checker, checker + 10, checker], offset);
  }
  context.putImageData(image, 0, 0);
  return canvas;
}

async function sheet(photo, panels) {
  const scale = 320 / photo.width;
  const cell = [320, Math.round(photo.height * scale)];
  const canvas = new OffscreenCanvas(cell[0] * panels.length, cell[1] + 18);
  const context = canvas.getContext('2d');
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.font = '13px sans-serif';
  context.fillStyle = '#000';
  panels.forEach(([label, source], at) => {
    context.drawImage(source, at * cell[0], 18, cell[0], cell[1]);
    context.fillText(label, at * cell[0] + 4, 13);
  });
  const blob = await canvas.convertToBlob({ type: 'image/png' });
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let text = '';
  for (let index = 0; index < bytes.length; index += 0x8000) text += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  return btoa(text);
}

// Real photos: no true outline exists, so the bench only reports what each way kept and draws it.
export async function realPhotos(names, { withOriginal = false } = {}) {
  const rows = [];
  for (const name of names) {
    const blob = await (await fetch('/assets/photos/' + name)).blob();
    const photo = await readPhoto(blob);
    const { results } = await cutouts(photo);
    const share = mask => mask ? mask.reduce((sum, value) => sum + (value > 0), 0) / mask.length : null;
    const source = new OffscreenCanvas(photo.width, photo.height);
    source.getContext('2d').putImageData(photo, 0, 0);
    const panels = [['원본 ' + name, source]];
    for (const [label, key] of [['색 분리', 'colour'], ['모델 원출력≥128', 'modelRaw'], ['모델+refineMatte', 'model'], ['검은 배경 경로', 'dark']]) {
      if (results[key]) panels.push([label, overlay(photo, results[key])]);
    }
    let originalShare = null;
    if (withOriginal) {
      const full = await benchWorker().segment(photo, { model: original });
      const fullMask = subjectPixels(full.confidence, { threshold: 128, width: photo.width, isolate: true, softEdges: true });
      panels.push(['원본 FP32 모델', overlay(photo, fullMask)]);
      originalShare = share(fullMask);
      let both = 0, either = 0;
      for (let index = 0; index < fullMask.length; index++) {
        both += Number(fullMask[index] > 0 && results.model[index] > 0);
        either += Number(fullMask[index] > 0 || results.model[index] > 0);
      }
      originalShare = { share: originalShare, agreementIoU: both / either };
    }
    rows.push({
      photo: name, width: photo.width, height: photo.height, productPath: results.productPath,
      kept: { colour: share(results.colour), modelRaw: share(results.modelRaw), model: share(results.model), dark: share(results.dark) },
      original: originalShare,
      sheet: await sheet(photo, panels),
    });
  }
  return rows;
}

function summary(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const at = share => sorted[Math.min(sorted.length - 1, Math.floor(share * (sorted.length - 1) + .5))];
  return { n: sorted.length, median: at(.5), p10: at(.1), p90: at(.9), min: sorted[0], max: sorted.at(-1) };
}

async function timed(repeat, run) {
  const times = [];
  for (let round = 0; round < repeat; round++) {
    const start = performance.now();
    await run(round);
    times.push(performance.now() - start);
  }
  return summary(times);
}

async function encodedScene(name, size, type) {
  const { photo } = makeScene(name);
  const source = new OffscreenCanvas(photo.width, photo.height);
  source.getContext('2d').putImageData(photo, 0, 0);
  const canvas = new OffscreenCanvas(...size);
  canvas.getContext('2d').drawImage(source, 0, 0, ...size);
  return canvas.convertToBlob({ type, quality: .9 });
}

export async function stages({ repeat = 10 } = {}) {
  const result = { crossOriginIsolated: self.crossOriginIsolated, hardwareConcurrency: navigator.hardwareConcurrency };
  result.readPhoto = {};
  for (const size of [[960, 640], [1600, 1067], [4032, 2688]]) {
    const blob = await encodedScene('sand', size, 'image/jpeg');
    result.readPhoto[size.join('x') + ' JPEG ' + Math.round(blob.size / 1024) + ' KiB'] = await timed(repeat, () => readPhoto(blob));
  }
  const black = makeScene('black').photo;
  const white = makeScene('white').photo;
  result.colourCutoutDark = await timed(repeat, () => findPhotoCutout(black, { darkOnly: true }));
  result.colourCutoutPlain = await timed(repeat, () => findPhotoCutout(white));
  const matte = await benchWorker().segment(white);
  const options = { ...matte, threshold: 128, isolate: true, softEdges: true };
  const cutout = renderSprite(white, matte.confidence, { ...options, pixels: 0 });
  result.render = {};
  for (const pixels of [0, 96, 128, 160]) {
    result.render['renderSprite ' + (pixels || '도트 없음')] = await timed(repeat, () => renderSprite(white, matte.confidence, { ...options, pixels }));
  }
  result.render.pixelateOutline = await timed(repeat, () => pixelateOutline(cutout));
  result.render.illustrateCutout = await timed(repeat, () => illustrateCutout(cutout));
  result.render['encodeSpriteImage (PNG)'] = await timed(repeat, () => encodeSpriteImage(cutout));
  result.render['encodePhoto (WebP)'] = await timed(repeat, () => encodePhoto(white));
  return result;
}

// Model timings. `fresh` workers each load the model once; the shared worker then runs it warm.
export async function inference({ repeat = 10, cold = 3, threads = [1] } = {}) {
  const { photo } = makeScene('white');
  const result = { crossOriginIsolated: self.crossOriginIsolated, cold: [], warm: {} };
  for (let round = 0; round < cold; round++) {
    const fresh = worker();
    const start = performance.now();
    const first = await fresh.segment(photo);
    result.cold.push({ total: performance.now() - start, ...first.times });
    fresh.close();
  }
  for (const count of threads) {
    const instance = worker();
    await instance.segment(photo, { threads: count });
    const steps = { total: [], preprocess: [], inference: [], postprocess: [], refine: [] };
    for (let round = 0; round < repeat; round++) {
      const start = performance.now();
      const { times } = await instance.segment(photo, { threads: count });
      steps.total.push(performance.now() - start);
      for (const step of ['preprocess', 'inference', 'postprocess', 'refine']) steps[step].push(times[step]);
    }
    instance.close();
    result.warm['threads=' + count] = Object.fromEntries(Object.entries(steps).map(([step, values]) => [step, summary(values)]));
  }
  return result;
}

export async function memory() {
  const reading = { mainHeapUsed: performance.memory?.usedJSHeapSize ?? null };
  if (self.crossOriginIsolated && performance.measureUserAgentSpecificMemory) {
    let measured;
    try {
      measured = await performance.measureUserAgentSpecificMemory();
    } catch (error) {
      // Headless Chromium can refuse it even when the page is cross-origin isolated.
      reading.userAgentSpecific = { unavailable: error.name + ': ' + error.message };
      return reading;
    }
    reading.userAgentSpecific = {
      bytes: measured.bytes,
      byScope: measured.breakdown.filter(item => item.bytes).map(item => ({
        bytes: item.bytes, types: item.types, scope: item.attribution.map(entry => entry.scope + ' ' + (entry.url ?? '').split('/').pop()).join(', '),
      })),
    };
  }
  return reading;
}

// Keep the shared worker and its model alive between memory readings.
export async function warmShared() {
  await benchWorker().segment(makeScene('white').photo);
}

export function release() {
  shared?.close();
  shared = undefined;
}
