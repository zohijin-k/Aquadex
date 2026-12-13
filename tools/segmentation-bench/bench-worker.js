// The product's segmentation pipeline (public/segment-worker.js), step for step, with a clock on each
// step and the model's raw output returned as well. run.mjs checks that its matte is identical to the
// product worker's before it trusts any number from here.
import * as ort from '/assets/segmentation/ort.wasm.min.mjs';
import { refineMatte } from '/matte.js';

const modelSize = 1024;
const sessions = new Map();
ort.env.wasm.wasmPaths = new URL('/assets/segmentation/', location.origin).href;

self.addEventListener('message', async ({ data }) => {
  try {
    self.postMessage({ id: data.id, ...await foreground(data) });
  } catch (error) {
    self.postMessage({ id: data.id, error: String(error?.message ?? error) });
  }
});

async function foreground({ photo, backdrop, model: modelURL, threads = 1 }) {
  const times = {};
  let clock = performance.now();
  const lap = name => {
    const now = performance.now();
    times[name] = now - clock;
    clock = now;
  };
  ort.env.wasm.numThreads = threads;
  const key = modelURL + '#' + threads;
  if (!sessions.has(key)) {
    sessions.set(key, await ort.InferenceSession.create(modelURL, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' }));
    lap('load');
  }
  const model = sessions.get(key);
  const source = new OffscreenCanvas(photo.width, photo.height);
  source.getContext('2d').putImageData(photo, 0, 0);
  const scaled = new OffscreenCanvas(modelSize, modelSize);
  const context = scaled.getContext('2d', { willReadFrequently: true });
  context.imageSmoothingQuality = 'high';
  context.drawImage(source, 0, 0, modelSize, modelSize);
  const rgba = context.getImageData(0, 0, modelSize, modelSize).data;
  const area = modelSize * modelSize;
  const input = new Float32Array(area * 3);
  for (let channel = 0; channel < 3; channel++) {
    for (let pixel = 0; pixel < area; pixel++) input[channel * area + pixel] = rgba[pixel * 4 + channel] / 255 - .5;
  }
  lap('preprocess');
  const prediction = await model.run({
    [model.inputNames[0]]: new ort.Tensor('float32', input, [1, 3, modelSize, modelSize]),
  }, [model.outputNames[0]]);
  lap('inference');
  const values = prediction[model.outputNames[0]].data;
  let min = Infinity;
  let max = -Infinity;
  for (let pixel = 0; pixel < area; pixel++) {
    min = Math.min(min, values[pixel]);
    max = Math.max(max, values[pixel]);
  }
  if (!Number.isFinite(max - min) || max - min < .2) throw new Error('No distinct foreground');
  const grayscale = context.createImageData(modelSize, modelSize);
  for (let pixel = 0; pixel < area; pixel++) {
    const opacity = 255 * (values[pixel] - min) / (max - min);
    grayscale.data.set([opacity, opacity, opacity, 255], pixel * 4);
  }
  context.putImageData(grayscale, 0, 0);
  const output = new OffscreenCanvas(photo.width, photo.height).getContext('2d', { willReadFrequently: true });
  output.imageSmoothingQuality = 'high';
  output.drawImage(scaled, 0, 0, photo.width, photo.height);
  const mask = output.getImageData(0, 0, photo.width, photo.height).data;
  const probability = Uint8Array.from({ length: photo.width * photo.height }, (_, index) => mask[index * 4]);
  lap('postprocess');
  const { confidence, colours } = refineMatte(photo, probability, backdrop);
  lap('refine');
  return { probability, confidence, colours, times, raw: { min, max } };
}
