import * as ort from './assets/segmentation/ort.wasm.min.mjs';
import { refineMask, strongestSubject } from './refine-mask.js';

const modelSize = 320;
ort.env.wasm.numThreads = 1;
ort.env.wasm.wasmPaths = new URL('./assets/segmentation/', import.meta.url).href;
let session;
let queue = Promise.resolve();

self.addEventListener('message', ({ data }) => {
  queue = queue.then(async () => {
    try {
      const alpha = await foreground(data.photo);
      self.postMessage({ id: data.id, alpha }, [alpha.buffer]);
    } catch (error) {
      self.postMessage({ id: data.id, error: String(error?.message ?? error) });
    }
  });
});

async function foreground(photo) {
  if (!session) {
    session = ort.InferenceSession.create(new URL('./assets/segmentation/u2netp.onnx', import.meta.url).href, {
      executionProviders: ['wasm'],
      graphOptimizationLevel: 'all',
    }).catch(error => {
      session = undefined;
      throw error;
    });
  }
  const model = await session;
  const source = new OffscreenCanvas(photo.width, photo.height);
  source.getContext('2d').putImageData(photo, 0, 0);
  const small = new OffscreenCanvas(modelSize, modelSize);
  const context = small.getContext('2d', { willReadFrequently: true });
  context.drawImage(source, 0, 0, modelSize, modelSize);
  const rgba = context.getImageData(0, 0, modelSize, modelSize).data;
  const area = modelSize * modelSize;
  const input = new Float32Array(area * 3);
  let highest = 1;
  for (let pixel = 0; pixel < area; pixel++) {
    highest = Math.max(highest, rgba[pixel * 4], rgba[pixel * 4 + 1], rgba[pixel * 4 + 2]);
  }
  const means = [.485, .456, .406];
  const deviations = [.229, .224, .225];
  for (let channel = 0; channel < 3; channel++) {
    for (let pixel = 0; pixel < area; pixel++) {
      input[channel * area + pixel] = (rgba[pixel * 4 + channel] / highest - means[channel]) / deviations[channel];
    }
  }
  const prediction = await model.run({
    [model.inputNames[0]]: new ort.Tensor('float32', input, [1, 3, modelSize, modelSize]),
  }, [model.outputNames[0]]);
  const values = prediction[model.outputNames[0]].data;
  let min = Infinity;
  let max = -Infinity;
  for (const value of values) {
    min = Math.min(min, value);
    max = Math.max(max, value);
  }
  if (!Number.isFinite(max - min) || max - min < .0001) throw new Error('No distinct foreground');
  const normalized = Float32Array.from(values, value => (value - min) / (max - min));
  const seed = strongestSubject(normalized, modelSize);
  let refined = null;
  try {
    refined = await refineMask(source, seed);
  } catch (error) {
    console.warn('Foreground refinement unavailable', error);
  }
  if (!refined) {
    const grayscale = context.createImageData(modelSize, modelSize);
    const region = neighborhood(seed);
    for (let pixel = 0; pixel < area; pixel++) {
      const opacity = (!region || region[pixel]) ? 255 * normalized[pixel] : 0;
      grayscale.data.set([opacity, opacity, opacity, 255], pixel * 4);
    }
    context.putImageData(grayscale, 0, 0);
  }
  const output = source.getContext('2d');
  output.drawImage(refined ?? small, 0, 0, photo.width, photo.height);
  const mask = output.getImageData(0, 0, photo.width, photo.height).data;
  return Uint8Array.from({ length: photo.width * photo.height }, (_, index) => mask[index * 4]);
}


function neighborhood(seed) {
  if (!seed) return null;
  const size = seed.size;
  const marked = new Uint8Array(size * size);
  const queue = new Int32Array(marked.length);
  const radius = 10;
  let end = 0;
  for (let index = 0; index < seed.mask.length; index++) {
    if (seed.mask[index]) {
      queue[end++] = index;
      marked[index] = 1;
    }
  }
  let start = 0;
  for (let expansion = 0; expansion < radius; expansion++) {
    const batchEnd = end;
    while (start < batchEnd) {
      const index = queue[start++];
      const x = index % size;
      for (const neighbor of [index - size, index + size, x > 0 ? index - 1 : -1, x < size - 1 ? index + 1 : -1]) {
        if (neighbor < 0 || neighbor >= marked.length || marked[neighbor]) continue;
        marked[neighbor] = 1;
        queue[end++] = neighbor;
      }
    }
  }
  return marked;
}
