function lightness(red, green, blue) {
  return .213 * red + .715 * green + .072 * blue;
}

export async function readPhoto(file, maxEdge = 960) {
  if (file.type && !file.type.startsWith('image/')) throw new Error('이미지 파일을 선택해 주세요.');
  if (!file.size || file.size > 20 * 1024 * 1024) throw new Error('20 MB 이하의 사진을 선택해 주세요.');
  let bitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new Error('사진을 읽을 수 없습니다. 브라우저에서 열 수 있는 이미지 파일을 선택해 주세요.');
  }
  try {
    const ratio = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * ratio));
    const height = Math.max(1, Math.round(bitmap.height * ratio));
    const canvas = new OffscreenCanvas(width, height);
    const context = canvas.getContext('2d', { willReadFrequently: true });
    context.drawImage(bitmap, 0, 0, width, height);
    return context.getImageData(0, 0, width, height);
  } finally {
    bitmap.close();
  }
}

export function faceLeft(source, head) {
  if (head === 'none' || head === 'left' || !head) return Promise.resolve(source);

  const image = new Image();
  image.src = source;
  return image.decode().then(() => {
    const canvas = document.createElement('canvas');
    const width = image.naturalWidth;
    const height = image.naturalHeight;
    const upright = head === 'top' || head === 'bottom';
    canvas.width = upright ? height : width;
    canvas.height = upright ? width : height;
    const context = canvas.getContext('2d');
    context.translate(canvas.width / 2, canvas.height / 2);
    if (upright) context.rotate(head === 'top' ? -Math.PI / 2 : Math.PI / 2);
    if (head === 'right') context.scale(-1, 1);
    context.drawImage(image, -width / 2, -height / 2);
    return canvas.toDataURL('image/png');
  });
}

export function rotateSprite(image, degrees) {
  const width = image.naturalWidth ?? image.width;
  const height = image.naturalHeight ?? image.height;
  const sideways = degrees % 180 !== 0;
  const canvas = document.createElement('canvas');
  canvas.width = sideways ? height : width;
  canvas.height = sideways ? width : height;
  const context = canvas.getContext('2d');
  context.imageSmoothingEnabled = false;
  context.translate(canvas.width / 2, canvas.height / 2);
  context.rotate(degrees * Math.PI / 180);
  context.drawImage(image, -width / 2, -height / 2);
  return encodeSprite(canvas);
}

export function encodeSprite(canvas) {
  // Match the API's 384 KiB limit for an encoded specimen image.
  const maximumLength = 'data:image/png;base64,'.length + 512 * 1024;
  let source = canvas;
  let encoded = source.toDataURL('image/png');
  while (encoded.length > maximumLength) {
    const scale = Math.min(.9, Math.sqrt(maximumLength / encoded.length) * .96);
    const resized = document.createElement('canvas');
    resized.width = Math.max(1, Math.floor(source.width * scale));
    resized.height = Math.max(1, Math.floor(source.height * scale));
    const context = resized.getContext('2d');
    context.imageSmoothingQuality = 'high';
    context.drawImage(source, 0, 0, resized.width, resized.height);
    source = resized;
    encoded = source.toDataURL('image/png');
  }
  return encoded;
}

export function encodeSpriteImage(image) {
  const canvas = document.createElement('canvas');
  canvas.width = image.width;
  canvas.height = image.height;
  canvas.getContext('2d').putImageData(image, 0, 0);
  return encodeSprite(canvas);
}

export function renderPixelPhoto(photo, pixels) {
  if (pixels === 0) return photo;
  const scale = Math.min(1, pixels / Math.max(photo.width, photo.height));
  const width = Math.max(1, Math.round(photo.width * scale));
  const height = Math.max(1, Math.round(photo.height * scale));
  const source = new OffscreenCanvas(photo.width, photo.height);
  source.getContext('2d').putImageData(photo, 0, 0);
  const output = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true });
  output.imageSmoothingQuality = 'high';
  output.drawImage(source, 0, 0, width, height);
  const dots = output.getImageData(0, 0, width, height);
  for (let offset = 0; offset < dots.data.length; offset += 4) {
    for (let channel = 0; channel < 3; channel++) {
      dots.data[offset + channel] = Math.round(dots.data[offset + channel] / 15) * 15;
    }
  }
  return dots;
}

export function existingAlpha(photo) {
  const { width, height, data } = photo;
  const opacity = new Uint8Array(width * height);
  let clear = 0;
  let solid = 0;
  for (let index = 0; index < opacity.length; index++) {
    const alpha = data[index * 4 + 3];
    opacity[index] = alpha;
    clear += Number(alpha < 24);
    solid += Number(alpha > 120);
  }
  return clear >= Math.max(16, opacity.length * .006) && solid > 0 ? opacity : null;
}

export function renderCutoutDots(photo, pixels) {
  const confidence = Uint8Array.from({ length: photo.width * photo.height }, (_, index) => photo.data[index * 4 + 3]);
  return renderSprite(photo, confidence, { threshold: 96, pixels, preserveDetails: true });
}

export function findPhotoCutout(photo, { darkOnly = false } = {}) {
  const confidence = existingAlpha(photo);
  if (confidence) return { confidence, isolate: false, preserveDetails: true, preserveAlpha: true };
  return uniformBackground(photo, darkOnly);
}

function uniformBackground(photo, darkOnly) {
  const { width, height, data } = photo;
  const edge = [];
  const step = Math.max(1, Math.floor(Math.max(width, height) / 64));
  for (let x = 0; x < width; x += step) edge.push(x, (height - 1) * width + x);
  for (let y = 0; y < height; y += step) edge.push(y * width, y * width + width - 1);
  const color = [0, 1, 2].map(channel => {
    const samples = edge.map(index => data[index * 4 + channel]).sort((a, b) => a - b);
    return samples[Math.floor(samples.length / 2)];
  });
  const strongHue = Math.max(...color) - Math.min(...color) > 35;
  const sum = color[0] + color[1] + color[2] + 9;
  const normalized = color.map(channel => channel / sum);
  const backgroundLightness = lightness(...color);
  function distance(index) {
    const offset = index * 4;
    const red = data[offset];
    const green = data[offset + 1];
    const blue = data[offset + 2];
    if (!strongHue) return Math.hypot(red - color[0], green - color[1], blue - color[2]);
    // Shadows and highlights can change value without changing a colored backdrop's hue.
    const total = red + green + blue + 9;
    return 230 * Math.hypot(red / total - normalized[0], green / total - normalized[1], blue / total - normalized[2])
      + .13 * Math.abs(lightness(red, green, blue) - backgroundLightness);
  }
  const nearBlack = Math.max(...color) <= 22;
  const darkBackdrop = nearBlack || !strongHue && backgroundLightness <= 40;
  // A dark backdrop gets darker, never brighter, in the specimen's shadow, so only brightness above it counts.
  const fillDistance = darkBackdrop ? index => {
    const offset = index * 4;
    return Math.hypot(...color.map((channel, at) => Math.max(0, data[offset + at] - channel)));
  } : distance;
  const borderTolerance = nearBlack ? 18 : strongHue ? 43 : 31;
  const edgeDistances = edge.map(distance).sort((a, b) => a - b);
  const backgroundNoise = edgeDistances[Math.floor(edgeDistances.length * .9)];
  if (darkOnly && !nearBlack) return null;
  // With a clean black backdrop, use a narrow tolerance to keep dim fins and feelers.
  const fillTolerance = nearBlack ? Math.min(20, backgroundNoise + (backgroundNoise < 6 ? 4 : 8)) : strongHue ? 55 : 43;
  if (edgeDistances.filter(value => value <= borderTolerance).length < edge.length * .91) return null;

  const mask = new Uint8Array(width * height).fill(255);
  const queue = new Int32Array(mask.length);
  let end = 0;
  function visit(index) {
    if (mask[index] === 0 || fillDistance(index) > fillTolerance) return;
    mask[index] = 0;
    queue[end++] = index;
  }
  for (const index of edge) visit(index);
  for (let start = 0; start < end; start++) {
    const index = queue[start];
    const x = index % width;
    if (x > 0) visit(index - 1);
    if (x + 1 < width) visit(index + 1);
    if (index >= width) visit(index - width);
    if (index + width < mask.length) visit(index + width);
  }
  // Large enclosed shadows, such as the gap between a claw and the body, are backdrop too; eyes are far smaller.
  const enclosed = (nearBlack ? removeBlackPockets(mask, width, distance, backgroundNoise, queue, .00007) : 0)
    + (darkBackdrop ? removeBlackPockets(mask, width, fillDistance, backgroundNoise, queue, .0015) : 0);
  const kept = 1 - (end + enclosed) / mask.length;
  const matte = nearBlack || !strongHue
    ? { color, distance: fillDistance, low: fillTolerance, high: nearBlack ? Math.max(34, fillTolerance * 2) : 76 }
    : undefined;
  return kept >= .012 && kept <= .94 ? { confidence: mask, isolate: true, preserveDetails: nearBlack, matte } : null;
}

function removeBlackPockets(mask, width, distance, backgroundNoise, queue, minimumShare) {
  // Strip enclosed patches of the same black as the backdrop, while keeping small dark markings.
  const tolerance = Math.min(6, backgroundNoise + 2);
  const minimumArea = Math.max(12, Math.round(mask.length * minimumShare));
  const visited = new Uint8Array(mask.length);
  let removed = 0;
  let end = 0;
  function visit(index) {
    if (!mask[index] || visited[index] || distance(index) > tolerance) return;
    visited[index] = 1;
    queue[end++] = index;
  }
  for (let seed = 0; seed < mask.length; seed++) {
    end = 0;
    visit(seed);
    for (let start = 0; start < end; start++) {
      const index = queue[start];
      const x = index % width;
      if (x > 0) visit(index - 1);
      if (x + 1 < width) visit(index + 1);
      if (index >= width) visit(index - width);
      if (index + width < mask.length) visit(index + width);
    }
    if (end < minimumArea) continue;
    for (let i = 0; i < end; i++) mask[queue[i]] = 0;
    removed += end;
  }
  return removed;
}

export function subjectPixels(confidence, overrides, threshold, connectedWidth) {
  const subject = Uint8Array.from(confidence, (value, index) => {
    if (overrides?.[index]) return Number(overrides[index] === 2);
    return Number(value >= threshold);
  });
  if (!connectedWidth) return subject;

  const claimed = new Uint8Array(subject.length);
  const queue = new Int32Array(subject.length);
  let largest = new Int32Array(0);
  for (let start = 0; start < subject.length; start++) {
    if (!subject[start] || claimed[start]) continue;
    claimed[start] = 1;
    queue[0] = start;
    let tail = 1;
    for (let head = 0; head < tail; head++) {
      const index = queue[head];
      const x = index % connectedWidth;
      // Diagonal links preserve slender legs that otherwise break apart.
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (x + dx < 0 || x + dx >= connectedWidth) continue;
          const neighbor = index + dy * connectedWidth + dx;
          if (neighbor < 0 || neighbor >= subject.length || !subject[neighbor] || claimed[neighbor]) continue;
          claimed[neighbor] = 1;
          queue[tail++] = neighbor;
        }
      }
    }
    if (tail > largest.length) largest = queue.slice(0, tail);
  }
  subject.fill(0);
  for (const index of largest) subject[index] = 1;
  // Explicit corrections still count if the photographed appendage is partly hidden.
  if (overrides) {
    for (let index = 0; index < overrides.length; index++) {
      if (overrides[index] === 2) subject[index] = 1;
    }
  }
  return subject;
}

function removeEdgeMatte(data, offset, subject, index, x, width, matte) {
  const distance = matte.distance(index);
  if (distance >= matte.high) return;
  // Keep dark markings inside the subject. Only fade low-contrast pixels by the cutout edge.
  if (x >= 2 && x < width - 2 && subject[index - 1] && subject[index + 1]
    && subject[index - width] && subject[index + width] && subject[index - 2] && subject[index + 2]
    && subject[index - 2 * width] && subject[index + 2 * width]) return;

  const opacity = Math.max(0, (distance - matte.low) / (matte.high - matte.low));
  data[offset + 3] *= opacity;
  if (data[offset + 3]) {
    for (let channel = 0; channel < 3; channel++) {
      data[offset + channel] = (data[offset + channel] - (1 - opacity) * matte.color[channel]) / opacity;
    }
  }
}

export function renderSprite(photo, confidence, {
  threshold, overrides, pixels, isolate, preserveDetails = false, matte, softEdges = false,
}) {
  const { data, width } = photo;
  const subject = subjectPixels(confidence, overrides, threshold, isolate ? width : 0);
  let left = width;
  let top = photo.height;
  let right = -1;
  let bottom = -1;
  let count = 0;
  for (let index = 0; index < subject.length; index++) {
    if (!subject[index]) continue;
    const x = index % width;
    const y = Math.floor(index / width);
    left = Math.min(left, x);
    right = Math.max(right, x);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
    count++;
  }
  if (count < 12 || right <= left || bottom <= top) throw new Error('개체 윤곽을 찾기 어렵습니다. 배경 제거 강도를 낮추거나 윤곽을 보정해 주세요.');

  const widthIn = right - left + 1;
  const heightIn = bottom - top + 1;
  if (pixels === 0) {
    const result = new ImageData(widthIn + 2, heightIn + 2);
    let visible = 0;
    for (let y = 0; y < heightIn; y++) {
      const source = (top + y) * width + left;
      const destination = (y + 1) * result.width + 1;
      result.data.set(data.subarray(source * 4, (source + widthIn) * 4), destination * 4);
      for (let x = 0; x < widthIn; x++) {
        const index = source + x;
        const offset = (destination + x) * 4;
        if (!subject[index]) {
          result.data[offset + 3] = 0;
        } else if (!overrides?.[index]) {
          if (matte) removeEdgeMatte(result.data, offset, subject, index, left + x, width, matte);
          if (softEdges) result.data[offset + 3] *= Math.min(1, (confidence[index] - threshold) / 64);
        }
        visible += Number(result.data[offset + 3] > 0);
      }
    }
    if (visible < 12) throw new Error('개체 윤곽을 찾기 어렵습니다.');
    return result;
  }
  const step = Math.max(widthIn, heightIn) / (pixels - 2);
  const columns = Math.ceil(widthIn / step) + 2;
  const rows = Math.ceil(heightIn / step) + 2;
  const result = new ImageData(columns, rows);
  const grid = 5;
  const minimumSamples = preserveDetails ? 2 : 4;
  const sampleOffsets = new Int32Array(grid * grid);
  const sampleLuma = new Float32Array(grid * grid);

  for (let y = 1; y < rows - 1; y++) {
    for (let x = 1; x < columns - 1; x++) {
      let sampleCount = 0;
      let red = 0;
      let green = 0;
      let blue = 0;
      for (let dy = 0; dy < grid; dy++) {
        const sourceY = Math.min(bottom, Math.floor(top + (y - 1 + (dy + .5) / grid) * step));
        for (let dx = 0; dx < grid; dx++) {
          const sourceX = Math.min(right, Math.floor(left + (x - 1 + (dx + .5) / grid) * step));
          const index = sourceY * width + sourceX;
          if (!subject[index]) continue;
          const offset = index * 4;
          red += data[offset];
          green += data[offset + 1];
          blue += data[offset + 2];
          sampleOffsets[sampleCount] = offset;
          sampleLuma[sampleCount++] = lightness(data[offset], data[offset + 1], data[offset + 2]);
        }
      }
      if (sampleCount < minimumSamples) continue;
      const average = lightness(red, green, blue) / sampleCount;
      let darkRed = 0;
      let darkGreen = 0;
      let darkBlue = 0;
      let darkCount = 0;
      for (let i = 0; i < sampleCount; i++) {
        if (sampleLuma[i] > average - 14) continue;
        const offset = sampleOffsets[i];
        darkRed += data[offset];
        darkGreen += data[offset + 1];
        darkBlue += data[offset + 2];
        darkCount++;
      }
      // Give darker markings a vote even when one pixel covers part of a spot or band.
      const ink = darkCount >= Math.ceil(sampleCount * .16) && darkCount < sampleCount * .7 ? .62 : 0;
      const output = (y * columns + x) * 4;
      result.data[output] = quantize(red, darkRed);
      result.data[output + 1] = quantize(green, darkGreen);
      result.data[output + 2] = quantize(blue, darkBlue);
      result.data[output + 3] = Math.min(255, Math.round(sampleCount * 255 / 4));
      function quantize(total, darkTotal) {
        const color = total / sampleCount * (1 - ink) + (ink ? darkTotal / darkCount * ink : 0);
        return Math.min(255, Math.round(color / 15) * 15);
      }
    }
  }

  const original = new Uint8ClampedArray(result.data);
  let visible = 0;
  for (let index = 0; index < columns * rows; index++) {
    if (!original[index * 4 + 3]) continue;
    visible++;
    if (original[index * 4 + 3] < 230) continue;
    const x = index % columns;
    const y = Math.floor(index / columns);
    if (x === 0 || x + 1 === columns || y === 0 || y + 1 === rows) continue;
    for (const neighbor of [index - 1, index + 1, index - columns, index + columns]) {
      if (original[neighbor * 4 + 3]) continue;
      result.data.set([31, 34, 33, 238], neighbor * 4);
    }
  }
  if (!visible) throw new Error('윤곽이 너무 가늘게 잡혔습니다. 더 큰 도트 크기를 선택해 주세요.');
  return result;
}

export function pixelateOutline(cutout) {
  const step = Math.max(2, Math.round(Math.max(cutout.width, cutout.height) / 112));
  // Pad to complete blocks so even an edge at the tips of an antenna can step outward.
  const width = Math.ceil((cutout.width + step * 2) / step) * step;
  const height = Math.ceil((cutout.height + step * 2) / step) * step;
  const result = new ImageData(width, height);
  const { data } = result;
  for (let y = 0; y < cutout.height; y++) {
    const start = y * cutout.width * 4;
    data.set(cutout.data.subarray(start, start + cutout.width * 4), ((y + step) * width + step) * 4);
  }

  for (let top = 0; top < height; top += step) {
    for (let left = 0; left < width; left += step) {
      let filled = 0;
      let alpha = 0;
      let red = 0;
      let green = 0;
      let blue = 0;
      for (let y = top; y < top + step; y++) {
        for (let x = left; x < left + step; x++) {
          const offset = (y * width + x) * 4;
          const opacity = data[offset + 3];
          filled += Number(opacity >= 96);
          alpha += opacity;
          red += data[offset] * opacity;
          green += data[offset + 1] * opacity;
          blue += data[offset + 2] * opacity;
        }
      }
      if (!alpha || filled === step * step) continue;
      // Keep all fully covered blocks at photo resolution. Only tiles across the silhouette change.
      const block = filled >= Math.ceil(step * .8)
        ? [red, green, blue].map(channel => Math.round(channel / alpha / 15) * 15).concat(255)
        : [0, 0, 0, 0];
      for (let y = top; y < top + step; y++) {
        for (let x = left; x < left + step; x++) data.set(block, (y * width + x) * 4);
      }
    }
  }
  return result;
}

// Turn a cutout into a cel-shaded drawing: broad colour fields from the photo, three tones of light and
// shade from its larger forms, and an inked silhouette. Every colour and stroke comes from the photo.
export function illustrateCutout(cutout, maxEdge = 240) {
  const scale = Math.min(1, maxEdge / Math.max(cutout.width, cutout.height));
  const width = Math.max(1, Math.round(cutout.width * scale));
  const height = Math.max(1, Math.round(cutout.height * scale));
  const source = new OffscreenCanvas(cutout.width, cutout.height);
  source.getContext('2d').putImageData(cutout, 0, 0);
  const context = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true });
  context.imageSmoothingQuality = 'high';
  context.drawImage(source, 0, 0, width, height);
  const image = context.getImageData(0, 0, width, height);
  const { data } = image;
  const count = width * height;
  const solid = new Uint8Array(count);
  for (let index = 0; index < count; index++) solid[index] = Number(data[index * 4 + 3] >= 64);
  let area = solid.reduce((sum, value) => sum + value, 0);
  if (!area) throw new Error('No subject');
  // Crumbs split off from the subject would turn into blots of ink, so leave them out of the drawing.
  clearSmallRegions(solid, width, Math.max(8, area * .004));
  area = solid.reduce((sum, value) => sum + value, 0);

  const channel = offset => Float32Array.from({ length: count }, (_, index) => data[index * 4 + offset]);
  const shade = Float32Array.from({ length: count }, (_, index) =>
    lightness(data[index * 4], data[index * 4 + 1], data[index * 4 + 2]));
  const base = [0, 1, 2].map(offset => maskedBlur(channel(offset), solid, width, height, 4));
  const form = maskedBlur(shade, solid, width, height, 3);
  const surroundings = maskedBlur(shade, solid, width, height, 14);

  // -1 shadow, 0 base colour, 1 highlight; then let each pixel follow its neighbours to drop speckles.
  const tone = new Int8Array(count);
  for (let index = 0; index < count; index++) {
    const difference = form[index] - surroundings[index];
    tone[index] = !solid[index] ? 0 : difference < -18 ? -1 : difference > 18 ? 1 : 0;
  }
  for (let pass = 0; pass < 3; pass++) settleTones(tone, solid, width, height);
  // Small flecks of light or shade read as noise in a drawing; keep only the broader shapes.
  clearSmallRegions(tone, width, Math.max(12, area * .006));

  const neighbours = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const rim = new Uint8Array(count);
  for (let index = 0; index < count; index++) {
    if (!solid[index]) continue;
    const x = index % width;
    const y = (index - x) / width;
    for (const [dx, dy] of neighbours) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= width || ny >= height || !solid[ny * width + nx]) rim[index] = 1;
    }
  }
  // Thicken the ink to two pixels so it still reads when the tank shows the drawing at about 100 px.
  const outer = Uint8Array.from(rim);
  for (let index = 0; index < count; index++) {
    if (!solid[index] || outer[index]) continue;
    const x = index % width;
    if ((x > 0 && outer[index - 1]) || (x + 1 < width && outer[index + 1]) || outer[index - width] || outer[index + width]) rim[index] = 1;
  }
  for (let index = 0; index < count; index++) {
    const offset = index * 4;
    if (!solid[index]) {
      data[offset + 3] = 0;
      continue;
    }
    let color = base.map(values => values[index]);
    const value = lightness(...color);
    color = color.map(part => Math.max(0, Math.min(255, (value + (part - value) * 1.6 - 128) * 1.1 + 134)));
    if (tone[index] < 0) color = color.map(part => part * .7);
    else if (tone[index] > 0) color = color.map(part => part + (255 - part) * .28);
    if (rim[index]) color = [32, 27, 25];
    for (let part = 0; part < 3; part++) data[offset + part] = Math.round(color[part]);
    data[offset + 3] = 255;
  }
  return image;
}

function maskedBlur(values, solid, width, height, radius) {
  // Box blur that only averages the subject, so the backdrop never tints its edges.
  let current = values;
  for (const horizontal of [true, false]) {
    const next = new Float32Array(current.length);
    for (let line = 0; line < (horizontal ? height : width); line++) {
      const length = horizontal ? width : height;
      const at = step => horizontal ? line * width + step : step * width + line;
      let sum = 0;
      let samples = 0;
      for (let step = -radius; step < length + radius; step++) {
        const entering = step + radius;
        const leaving = step - radius - 1;
        if (entering < length && solid[at(entering)]) {
          sum += current[at(entering)];
          samples++;
        }
        if (leaving >= 0 && solid[at(leaving)]) {
          sum -= current[at(leaving)];
          samples--;
        }
        if (step >= 0 && step < length) next[at(step)] = samples ? sum / samples : current[at(step)];
      }
    }
    current = next;
  }
  return current;
}

function clearSmallRegions(values, width, limit) {
  // Zero every 4-connected region of one non-zero value that covers fewer than `limit` pixels.
  const seen = new Uint8Array(values.length);
  const queue = new Int32Array(values.length);
  for (let seed = 0; seed < values.length; seed++) {
    if (!values[seed] || seen[seed]) continue;
    const value = values[seed];
    let end = 0;
    queue[end++] = seed;
    seen[seed] = 1;
    for (let start = 0; start < end; start++) {
      const index = queue[start];
      const x = index % width;
      for (const next of [x > 0 ? index - 1 : -1, x + 1 < width ? index + 1 : -1, index - width, index + width]) {
        if (next < 0 || next >= values.length || seen[next] || values[next] !== value) continue;
        seen[next] = 1;
        queue[end++] = next;
      }
    }
    if (end < limit) for (let at = 0; at < end; at++) values[queue[at]] = 0;
  }
}

function settleTones(tone, solid, width, height) {
  const before = Int8Array.from(tone);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const index = y * width + x;
      if (!solid[index]) continue;
      const votes = [0, 0, 0];
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const px = x + dx;
          const py = y + dy;
          if (px >= 0 && py >= 0 && px < width && py < height && solid[py * width + px]) votes[before[py * width + px] + 1]++;
        }
      }
      const winner = votes.indexOf(Math.max(...votes)) - 1;
      if (votes[winner + 1] >= 5) tone[index] = winner;
    }
  }
}
