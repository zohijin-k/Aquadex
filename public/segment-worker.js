import * as ort from './assets/segmentation/ort.wasm.min.mjs';
import { refineMatte } from './matte.js';

const modelSize = 1024;
// WebAssembly threads need SharedArrayBuffer, which browsers give only to cross-origin isolated pages
// (vercel.json's Cross-Origin-Opener-Policy and Cross-Origin-Embedder-Policy headers). Without them, or
// where the browser withholds it anyway, one thread; otherwise half the cores, at most 4.
const threads = self.crossOriginIsolated && typeof SharedArrayBuffer === 'function'
  ? Math.min(4, Math.max(1, Math.floor((navigator.hardwareConcurrency || 1) / 2)))
  : 1;
ort.env.wasm.numThreads = threads;
ort.env.wasm.wasmPaths = new URL('./assets/segmentation/', import.meta.url).href;
let session;
let queue = Promise.resolve();

self.addEventListener('message', ({ data }) => {
  queue = queue.then(async () => {
    try {
      const { confidence, colours } = await foreground(data.photo, data.backdrop);
      self.postMessage({ id: data.id, confidence, colours, threads }, [confidence.buffer, colours.buffer]);
    } catch (error) {
      self.postMessage({ id: data.id, error: String(error?.message ?? error), threads });
    }
  });
});

async function foreground(photo, backdrop) {
  if (!session) {
    session = ort.InferenceSession.create(new URL('./assets/segmentation/isnet-general-use.onnx', import.meta.url).href, {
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
  const prediction = await model.run({
    [model.inputNames[0]]: new ort.Tensor('float32', input, [1, 3, modelSize, modelSize]),
  }, [model.outputNames[0]]);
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
  return refineMatte(photo, probability, backdrop);
}
