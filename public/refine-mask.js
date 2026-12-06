import * as ort from './assets/segmentation/ort.wasm.min.mjs';

const encoderSize = 1024;
const maskSize = 256;
const channelMeans = [.485, .456, .406];
const channelDeviations = [.229, .224, .225];
let sessions;

function refinedSessions() {
  if (!sessions) {
    sessions = Promise.all(['sam-encoder.onnx', 'sam-decoder.onnx'].map(name => {
      const url = new URL(`./assets/segmentation/${name}`, import.meta.url).href;
      return ort.InferenceSession.create(url, { executionProviders: ['wasm'] });
    })).catch(error => {
      sessions = undefined;
      throw error;
    });
  }
  return sessions;
}

export function strongestSubject(values, size) {
  const claimed = new Uint8Array(values.length);
  const queue = new Int32Array(values.length);
  let best = new Int32Array(0);
  for (let start = 0; start < values.length; start++) {
    if (claimed[start] || values[start] < .52) continue;
    queue[0] = start;
    claimed[start] = 1;
    let tail = 1;
    for (let head = 0; head < tail; head++) {
      const index = queue[head];
      const x = index % size;
      const neighbors = [
        x > 0 ? index - 1 : -1,
        x + 1 < size ? index + 1 : -1,
        index - size,
        index + size,
      ];
      for (const neighbor of neighbors) {
        if (neighbor < 0 || neighbor >= values.length || claimed[neighbor] || values[neighbor] < .52) continue;
        queue[tail++] = neighbor;
        claimed[neighbor] = 1;
      }
    }
    if (tail > best.length) best = queue.slice(0, tail);
  }
  if (!best.length) return null;
  const mask = new Uint8Array(values.length);
  let x0 = size;
  let x1 = 0;
  let y0 = size;
  let y1 = 0;
  for (const index of best) {
    mask[index] = 1;
    const x = index % size;
    const y = Math.floor(index / size);
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    y0 = Math.min(y0, y);
    y1 = Math.max(y1, y);
  }
  return { mask, size, bounds: [x0, y0, x1 + 1, y1 + 1] };
}

export async function refineMask(source, seed) {
  if (!seed) return null;
  const [encoder, decoder] = await refinedSessions();
  const ratio = encoderSize / Math.max(source.width, source.height);
  const scaledWidth = Math.round(source.width * ratio);
  const scaledHeight = Math.round(source.height * ratio);
  const scaleCanvas = new OffscreenCanvas(scaledWidth, scaledHeight);
  const context = scaleCanvas.getContext('2d', { willReadFrequently: true });
  context.drawImage(source, 0, 0, scaledWidth, scaledHeight);
  const rgba = context.getImageData(0, 0, scaledWidth, scaledHeight).data;
  const area = encoderSize * encoderSize;
  const pixels = new Float32Array(area * 3);
  for (let channel = 0; channel < 3; channel++) {
    for (let y = 0; y < scaledHeight; y++) {
      for (let x = 0; x < scaledWidth; x++) {
        const sourceIndex = (y * scaledWidth + x) * 4 + channel;
        pixels[channel * area + y * encoderSize + x] = (rgba[sourceIndex] / 255 - channelMeans[channel]) / channelDeviations[channel];
      }
    }
  }

  const [left, top, right, bottom] = seed.bounds;
  const spanX = Math.max(8, right - left);
  const spanY = Math.max(8, bottom - top);
  const limit = (value, max) => Math.max(0, Math.min(max, value));
  const boxes = [[.28, .35], [.47, .52]].flatMap(([px, py]) => [
    limit((left - spanX * px) * scaledWidth / seed.size, scaledWidth - 1),
    limit((top - spanY * py) * scaledHeight / seed.size, scaledHeight - 1),
    limit((right + spanX * px) * scaledWidth / seed.size, scaledWidth - 1),
    limit((bottom + spanY * py) * scaledHeight / seed.size, scaledHeight - 1),
  ]);
  const embeddings = await encoder.run({ pixel_values: new ort.Tensor('float32', pixels, [1, 3, encoderSize, encoderSize]) });
  const { pred_masks, iou_scores } = await decoder.run({
    ...embeddings,
    input_boxes: new ort.Tensor('float32', Float32Array.from(boxes), [1, boxes.length / 4, 4]),
  });
  const maskWidth = Math.ceil(scaledWidth / 4);
  const maskHeight = Math.ceil(scaledHeight / 4);
  const projectedSeed = new Uint8Array(maskWidth * maskHeight);
  let seedArea = 0;
  for (let y = 0; y < maskHeight; y++) {
    for (let x = 0; x < maskWidth; x++) {
      const sourceX = Math.min(seed.size - 1, Math.floor(x * seed.size / maskWidth));
      const sourceY = Math.min(seed.size - 1, Math.floor(y * seed.size / maskHeight));
      const value = seed.mask[sourceY * seed.size + sourceX];
      projectedSeed[y * maskWidth + x] = value;
      seedArea += value;
    }
  }

  let chosen = -1;
  let best = -Infinity;
  const plane = maskSize * maskSize;
  for (let candidate = 0; candidate < iou_scores.data.length; candidate++) {
    let size = 0;
    let intersection = 0;
    for (let y = 0; y < maskHeight; y++) {
      for (let x = 0; x < maskWidth; x++) {
        if (pred_masks.data[candidate * plane + y * maskSize + x] <= 0) continue;
        size++;
        intersection += projectedSeed[y * maskWidth + x];
      }
    }
    const coverage = intersection / Math.max(1, seedArea);
    const extension = size / Math.max(1, seedArea);
    if (coverage < .58 || extension > 4 || size > projectedSeed.length * .83) continue;
    const score = coverage * 2.3 + iou_scores.data[candidate] * .7
      + Math.min(.31, (extension - 1) * .26) - Math.max(0, extension - 2.15) * .27;
    if (score > best) {
      best = score;
      chosen = candidate;
    }
  }
  if (chosen < 0) return null;

  const maskCanvas = new OffscreenCanvas(maskWidth, maskHeight);
  const maskContext = maskCanvas.getContext('2d');
  const maskImage = maskContext.createImageData(maskWidth, maskHeight);
  for (let y = 0; y < maskHeight; y++) {
    for (let x = 0; x < maskWidth; x++) {
      const logit = pred_masks.data[chosen * plane + y * maskSize + x];
      const confidence = 255 / (1 + Math.exp(-logit));
      maskImage.data.set([confidence, confidence, confidence, 255], (y * maskWidth + x) * 4);
    }
  }
  maskContext.putImageData(maskImage, 0, 0);
  return maskCanvas;
}
