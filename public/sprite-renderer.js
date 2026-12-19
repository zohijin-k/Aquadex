import { spread } from './matte.js?v=55e21b03159b';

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

// A photograph as PNG is hundreds of kilobytes, and a tank is sent with every specimen's picture in it. As
// WebP it is about a fifth of that, its outline kept as it is. A small pixel drawing, a few kilobytes as PNG,
// stays exactly as drawn, and so does whatever `exact` asks for: the cutout a specimen is drawn again from.
// A browser that cannot write WebP answers with PNG, which is then what is kept.
function encodePicture(canvas, exact) {
  const png = canvas.toDataURL('image/png');
  if (exact || png.length < 64 * 1024) return png;
  const webp = canvas.toDataURL('image/webp', .9);
  return webp.startsWith('data:image/webp') && webp.length < png.length ? webp : png;
}

export function encodeSprite(canvas, { exact = false } = {}) {
  // Match the API's 384 KiB limit for an encoded specimen image.
  const maximumLength = 'data:image/webp;base64,'.length + 512 * 1024;
  let source = canvas;
  let encoded = encodePicture(source, exact);
  while (encoded.length > maximumLength) {
    const scale = Math.min(.9, Math.sqrt(maximumLength / encoded.length) * .96);
    const resized = document.createElement('canvas');
    resized.width = Math.max(1, Math.floor(source.width * scale));
    resized.height = Math.max(1, Math.floor(source.height * scale));
    const context = resized.getContext('2d');
    context.imageSmoothingQuality = 'high';
    context.drawImage(source, 0, 0, resized.width, resized.height);
    source = resized;
    encoded = encodePicture(source, exact);
  }
  return encoded;
}

export function encodeSpriteImage(image, options) {
  const canvas = document.createElement('canvas');
  canvas.width = image.width;
  canvas.height = image.height;
  canvas.getContext('2d').putImageData(image, 0, 0);
  return encodeSprite(canvas, options);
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
  // A photo saved from a screen or cropped from a plate can carry a line of another colour along a side.
  // The backdrop is then looked for just inside it; the line is left as a piece apart from the specimen.
  const inside = Math.max(2, Math.round(Math.max(photo.width, photo.height) / 200));
  return uniformBackground(photo, darkOnly) ?? uniformBackground(photo, darkOnly, inside);
}

function uniformBackground(photo, darkOnly, inside = 0) {
  const { width, height, data } = photo;
  if (width <= inside * 4 || height <= inside * 4) return null;
  const edge = [];
  const step = Math.max(1, Math.floor(Math.max(width, height) / 64));
  for (let x = inside; x < width - inside; x += step) edge.push(inside * width + x, (height - 1 - inside) * width + x);
  for (let y = inside; y < height - inside; y += step) edge.push(y * width + inside, y * width + width - 1 - inside);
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

  // On black, a bright limb is ringed by its own glow: dim pixels far weaker than the limb beside them.
  // Treat that ring as backdrop, but leave thin dim strokes such as feelers, which outshine both their sides.
  const glowReach = 5;
  const glowCeiling = 48;
  const brightestNearby = nearBlack ? nearbyMaximum(fillDistance, width, height, glowReach) : null;
  function dimStroke(index) {
    const own = fillDistance(index);
    const margin = Math.max(3, own * .4);
    const x = index % width;
    for (const [dx, dy] of [[1, 0], [0, 1], [1, 1], [1, -1]]) {
      let sides = 0;
      for (const sign of [-1, 1]) {
        let dimmest = Infinity;
        for (const reach of [2, 3]) {
          const nx = x + sign * reach * dx;
          const next = index + sign * reach * (dy * width + dx);
          dimmest = Math.min(dimmest, nx < 0 || nx >= width || next < 0 || next >= mask.length ? 0 : fillDistance(next));
        }
        sides += Number(own - dimmest >= margin);
      }
      if (sides === 2) return true;
    }
    return false;
  }

  const mask = new Uint8Array(width * height).fill(255);
  const queue = new Int32Array(mask.length);
  let end = 0;
  function visit(index) {
    if (mask[index] === 0) return;
    const excess = fillDistance(index);
    if (excess > fillTolerance) {
      const glow = brightestNearby && excess <= glowCeiling && excess < brightestNearby[index] * .3;
      if (!glow || dimStroke(index)) return;
    }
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
  const enclosed = (nearBlack ? removeBlackPockets(mask, width, distance, backgroundNoise, queue, .00007, 12) : 0)
    + (darkBackdrop ? removeBlackPockets(mask, width, fillDistance, backgroundNoise, queue, .0015)
      : removeBackdropPockets(mask, width, distance, backgroundNoise, queue, fillTolerance));
  const kept = 1 - (end + enclosed) / mask.length;
  const matte = nearBlack || !strongHue
    ? { color, distance: fillDistance, low: fillTolerance, high: nearBlack ? Math.max(34, fillTolerance * 2) : 76 }
    : undefined;
  return kept >= .012 && kept <= .94 ? { confidence: mask, isolate: true, preserveDetails: nearBlack, matte } : null;
}

function nearbyMaximum(value, width, height, reach) {
  // The largest value within `reach` pixels of each pixel, one axis at a time.
  let current = Float32Array.from({ length: width * height }, (_, index) => value(index));
  for (const stride of [1, width]) {
    const next = new Float32Array(current.length);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const index = y * width + x;
        const along = stride === 1 ? x : y;
        const limit = stride === 1 ? width : height;
        let best = 0;
        for (let step = Math.max(-reach, -along); step <= reach && along + step < limit; step++) {
          best = Math.max(best, current[index + step * stride]);
        }
        next[index] = best;
      }
    }
    current = next;
  }
  return current;
}

function removeBlackPockets(mask, width, distance, backgroundNoise, queue, minimumShare, glow = 0) {
  // Strip enclosed patches of the same black as the backdrop, while keeping small dark markings.
  // With `glow`, a patch also takes in the dim light around it, but only if it holds true backdrop black:
  // a marking that is merely dark all over stays.
  const backdrop = Math.min(6, backgroundNoise + 2);
  const tolerance = Math.max(backdrop, glow);
  const minimumArea = Math.max(12, Math.round(mask.length * minimumShare));
  const visited = new Uint8Array(mask.length);
  let removed = 0;
  let end = 0;
  let core = 0;
  function visit(index) {
    if (!mask[index] || visited[index]) return;
    const level = distance(index);
    if (level > tolerance) return;
    visited[index] = 1;
    queue[end++] = index;
    if (level <= backdrop) core++;
  }
  for (let seed = 0; seed < mask.length; seed++) {
    end = 0;
    core = 0;
    visit(seed);
    for (let start = 0; start < end; start++) {
      const index = queue[start];
      const x = index % width;
      if (x > 0) visit(index - 1);
      if (x + 1 < width) visit(index + 1);
      if (index >= width) visit(index - width);
      if (index + width < mask.length) visit(index + width);
    }
    if (end < minimumArea || core < minimumArea / 2) continue;
    for (let i = 0; i < end; i++) mask[queue[i]] = 0;
    removed += end;
  }
  return removed;
}

// On a plain backdrop that is not dark, the fill from the photo's edge cannot reach backdrop the specimen
// walls in, as between a crab's legs, and it would stay as a patch of the backdrop's colour. Such a patch
// is taken out when a good part of it is the backdrop's own colour, the rest being its soft rim and the
// blur of a leg behind it. The catchlight in an eye is too small to count, and a pale belly is near the
// backdrop's colour without being it. A glare as large and as plain as the backdrop cannot be told from
// a gap and goes too; the editor's brush restores it.
function removeBackdropPockets(mask, width, distance, backgroundNoise, queue, tolerance) {
  const backdrop = Math.min(tolerance / 2, Math.max(4, backgroundNoise + 3));
  const minimumArea = Math.max(24, Math.round(mask.length * .00012));
  const visited = new Uint8Array(mask.length);
  let removed = 0;
  let end = 0;
  let core = 0;
  function visit(index) {
    if (!mask[index] || visited[index]) return;
    const level = distance(index);
    if (level > tolerance) return;
    visited[index] = 1;
    queue[end++] = index;
    if (level <= backdrop) core++;
  }
  for (let seed = 0; seed < mask.length; seed++) {
    end = 0;
    core = 0;
    visit(seed);
    for (let start = 0; start < end; start++) {
      const index = queue[start];
      const x = index % width;
      if (x > 0) visit(index - 1);
      if (x + 1 < width) visit(index + 1);
      if (index >= width) visit(index - width);
      if (index + width < mask.length) visit(index + width);
    }
    if (end < minimumArea || core < end * .4) continue;
    for (let i = 0; i < end; i++) mask[queue[i]] = 0;
    removed += end;
  }
  return removed;
}

// Which pixels belong to the specimen. `overrides` holds the editor's brush strokes: 1 erases, 2 restores.
// With `softEdges` the confidence is a matte, so a pixel at half the threshold still counts where it is
// part of something thin, like a feeler, or lies along the specimen's edge. With `isolate` only the
// specimen is kept, together with loose pieces beside it and anything the editor restored by hand.
export function subjectPixels(confidence, { overrides, threshold, width, isolate = false, softEdges = false }) {
  const height = confidence.length / width;
  const subject = new Uint8Array(confidence.length);
  const floor = softEdges ? threshold / 2 : threshold;
  let faint = 0;
  for (let index = 0; index < subject.length; index++) {
    if (overrides?.[index]) subject[index] = Number(overrides[index] === 2);
    else if (confidence[index] >= threshold) subject[index] = 1;
    else if (confidence[index] >= floor) {
      subject[index] = 2;
      faint++;
    }
  }
  if (faint) {
    // A wide faint patch is haze the model was unsure about; opening the mask finds those.
    const any = Uint8Array.from(subject, value => Number(value > 0));
    const broad = spread(spread(any, width, height, 2, false), width, height, 2);
    const rim = spread(Uint8Array.from(subject, value => Number(value === 1)), width, height, 2);
    for (let index = 0; index < subject.length; index++) {
      if (subject[index] === 2) subject[index] = Number(!broad[index] || rim[index]);
    }
  }
  if (!isolate) return subject;

  const label = new Int32Array(subject.length);
  const queue = new Int32Array(subject.length);
  const pieces = [];
  for (let start = 0; start < subject.length; start++) {
    if (!subject[start] || label[start]) continue;
    const piece = { id: pieces.length + 1, area: 0, x: 0, y: 0, xx: 0, yy: 0, xy: 0, restored: false };
    label[start] = piece.id;
    queue[0] = start;
    let tail = 1;
    for (let head = 0; head < tail; head++) {
      const index = queue[head];
      const x = index % width;
      const y = (index - x) / width;
      piece.x += x;
      piece.y += y;
      piece.xx += x * x;
      piece.yy += y * y;
      piece.xy += x * y;
      piece.restored ||= overrides?.[index] === 2;
      // Diagonal links preserve slender legs that otherwise break apart.
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (x + dx < 0 || x + dx >= width) continue;
          const neighbor = index + dy * width + dx;
          if (neighbor < 0 || neighbor >= subject.length || !subject[neighbor] || label[neighbor]) continue;
          label[neighbor] = piece.id;
          queue[tail++] = neighbor;
        }
      }
    }
    piece.area = tail;
    piece.x /= tail;
    piece.y /= tail;
    // The spread of the piece along its long and short axes.
    const a = piece.xx / tail - piece.x * piece.x;
    const b = piece.xy / tail - piece.x * piece.y;
    const c = piece.yy / tail - piece.y * piece.y;
    const mean = (a + c) / 2;
    const swing = Math.hypot((a - c) / 2, b);
    piece.long = mean + swing;
    piece.short = Math.max(1 / 12, mean - swing);
    piece.angle = Math.atan2(2 * b, a - c) / 2;
    pieces.push(piece);
  }
  if (pieces.length < 2) return subject;

  // A scale bar or ruler is a long filled rectangle: its area matches its spread exactly and its
  // mass is even from end to end. A fish or a straight shrimp tapers, so it never passes both tests.
  const bars = pieces.filter(piece => piece.area >= 60 && piece.long / piece.short >= 9
    && Math.abs(piece.area / (12 * Math.sqrt(piece.long * piece.short)) - .97) <= .08);
  if (bars.length) {
    const fourth = new Float64Array(pieces.length + 1);
    const candidate = new Uint8Array(pieces.length + 1);
    for (const bar of bars) candidate[bar.id] = 1;
    for (let index = 0; index < label.length; index++) {
      if (!candidate[label[index]]) continue;
      const piece = pieces[label[index] - 1];
      const x = index % width;
      const along = (x - piece.x) * Math.cos(piece.angle) + ((index - x) / width - piece.y) * Math.sin(piece.angle);
      fourth[piece.id] += along ** 4;
    }
    for (const bar of bars) bar.bar = fourth[bar.id] / bar.area / (bar.long * bar.long) < 1.9;
  }

  const middle = [(width - 1) / 2, (height - 1) / 2];
  const reach = Math.hypot(...middle);
  let main = null;
  for (const piece of pieces) {
    piece.score = piece.area * (1 - .5 * Math.hypot(piece.x - middle[0], piece.y - middle[1]) / reach) * (piece.bar ? .03 : 1);
    if (!main || piece.score > main.score) main = piece;
  }
  const kept = new Uint8Array(pieces.length + 1);
  kept[main.id] = 1;
  // A leg lying apart from the body in the photo is still the specimen.
  const gap = Math.max(2, Math.round(Math.max(width, height) * .008));
  // Specks are not legs: a loose piece has to be a visible share of the specimen.
  const least = Math.max(6, main.area * .002);
  const loose = pieces.filter(piece => piece !== main && !piece.bar && piece.area >= least && piece.area <= main.area * .35);
  for (let round = 0; round < 2 && loose.length; round++) {
    const beside = new Uint8Array(pieces.length + 1);
    const wanted = new Uint8Array(pieces.length + 1);
    for (const piece of loose) wanted[piece.id] = Number(!kept[piece.id]);
    for (let index = 0; index < label.length; index++) {
      const id = label[index];
      if (!wanted[id] || beside[id]) continue;
      const x = index % width;
      const y = (index - x) / width;
      search: for (let ny = Math.max(0, y - gap); ny <= Math.min(height - 1, y + gap); ny++) {
        for (let nx = Math.max(0, x - gap); nx <= Math.min(width - 1, x + gap); nx++) {
          if (!kept[label[ny * width + nx]]) continue;
          beside[id] = 1;
          break search;
        }
      }
    }
    let joined = false;
    for (const piece of loose) {
      if (!beside[piece.id]) continue;
      kept[piece.id] = 1;
      joined = true;
    }
    if (!joined) break;
  }
  // Painting over another piece, such as the specimen itself when a ruler was picked, brings all of it back.
  for (const piece of pieces) kept[piece.id] ||= Number(piece.restored);
  for (let index = 0; index < subject.length; index++) subject[index] = kept[label[index]];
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

// `colours`, when the cutout came from the segmentation model, is the photo with the backdrop already
// taken out of its edge pixels; the specimen is painted from it instead of the photo.
export function renderSprite(photo, confidence, {
  threshold, overrides, pixels, isolate, preserveDetails = false, matte, softEdges = false, colours,
}) {
  const { width } = photo;
  const data = colours ?? photo.data;
  const subject = subjectPixels(confidence, { overrides, threshold, width, isolate, softEdges });
  // The threshold slider leaves a matte as it is at the midpoint, trims its faint fringe above, and firms it below.
  const trim = Math.max(0, 2 * (threshold - 128));
  const gain = Math.max(1, 128 / Math.max(1, threshold));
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
          if (softEdges) result.data[offset + 3] *= Math.min(1, Math.max(0, (confidence[index] - trim) / (255 - trim)) * gain);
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

// Turn a cutout into an inked drawing: paint the photo into calm patches that keep its edges, add light
// and shade from the larger forms, then ink the silhouette and the strongest inner edges. A limb too thin
// to hold the outline inside its edge gets part of it outside, never more ink than half its thickness,
// and a feeler becomes a single dark stroke. Every colour and line comes from the photo.
export function illustrateCutout(cutout, maxEdge = 480) {
  // A slender subject with long feelers fills little of its frame, and at the usual size its body would be
  // a few pixels wide. Draw it larger, until the body is about as thick as a crab's would be.
  const longest = Math.max(cutout.width, cutout.height);
  const opaque = new Uint8Array(cutout.width * cutout.height);
  for (let index = 0; index < opaque.length; index++) opaque[index] = Number(cutout.data[index * 4 + 3] >= 24);
  const body = edgeDepth(opaque, cutout.width, cutout.height).reduce((most, value) => Math.max(most, value), 0);
  const scale = Math.max(Math.min(1, maxEdge / longest), Math.min(1.5, maxEdge * 2 / longest, 46 / Math.max(1, body)));
  const width = Math.max(1, Math.round(cutout.width * scale));
  const height = Math.max(1, Math.round(cutout.height * scale));
  // Sizes below are tuned at 240 px and grow with the drawing, but stay in proportion to a slender body.
  const unit = Math.max(1, Math.min(Math.max(width, height) / 240, body * scale / 23));
  // The outline keeps its weight on a slender body. A leg has no room for all of it inside, so some is
  // drawn around the leg, and the drawing keeps a margin for that.
  const rimLimit = Math.max(2, Math.round(2 * unit));
  const outside = Math.ceil(rimLimit / 2);
  const margin = Math.min(outside + 1, Math.floor((Math.min(width, height) - 1) / 2));
  const source = new OffscreenCanvas(cutout.width, cutout.height);
  source.getContext('2d').putImageData(cutout, 0, 0);
  const context = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true });
  context.imageSmoothingQuality = 'high';
  context.drawImage(source, margin, margin, width - 2 * margin, height - 2 * margin);
  const image = context.getImageData(0, 0, width, height);
  const { data } = image;
  const count = width * height;
  const solid = new Uint8Array(count);
  for (let index = 0; index < count; index++) solid[index] = Number(data[index * 4 + 3] >= 24);
  // A feeler may be faint in the cutout and is still drawn. A broad faint patch is the tank showing through
  // the subject, as between the plates of a glass shrimp's head; inked, it would be a blot.
  const faint = Uint8Array.from(solid, (value, index) => Number(value && data[index * 4 + 3] < 128));
  const veil = spread(spread(faint, width, height, 2, false), width, height, 2);
  for (let index = 0; index < count; index++) solid[index] &&= Number(!faint[index] || !veil[index]);
  let area = solid.reduce((sum, value) => sum + value, 0);
  if (!area) throw new Error('No subject');
  // Crumbs split off from the subject would turn into blots of ink, so leave them out of the drawing.
  clearSmallRegions(solid, width, Math.max(8, area * .004), true);
  area = solid.reduce((sum, value) => sum + value, 0);

  paintPatches(data, solid, width, height, Math.max(1, Math.round(unit)));
  const shade = Float32Array.from({ length: count }, (_, index) =>
    lightness(data[index * 4], data[index * 4 + 1], data[index * 4 + 2]));
  const form = maskedBlur(shade, solid, width, height, Math.round(3 * unit));
  const surroundings = maskedBlur(shade, solid, width, height, Math.round(14 * unit));

  // -1 shadow, 0 base colour, 1 highlight; then let each pixel follow its neighbours to drop speckles.
  // A pale or evenly lit body has faint shading, so the step between tones follows the subject's own contrast.
  const relief = new Float32Array(count);
  for (let index = 0; index < count; index++) relief[index] = form[index] - surroundings[index];
  const toneStep = Math.max(10, Math.min(18, .375 * (shareBelow(relief, solid, .95) - shareBelow(relief, solid, .05))));
  const tone = new Int8Array(count);
  for (let index = 0; index < count; index++) {
    tone[index] = !solid[index] ? 0 : relief[index] < -toneStep ? -1 : relief[index] > toneStep ? 1 : 0;
  }
  for (let pass = 0; pass < 3; pass++) settleTones(tone, solid, width, height);
  // Small flecks of light or shade read as noise in a drawing; keep only the broader shapes.
  clearSmallRegions(tone, width, Math.max(12, area * .006));

  // How far each pixel sits inside the subject, and how thick the subject is around it.
  const depth = edgeDepth(solid, width, height);
  const thickness = spreadMax(depth, width, height, Math.round(2 * unit) + 2);
  // Inside the subject the outline takes a third of the local thickness, up to a weight that still reads
  // at tank size. What is missing from that weight on a slender part is inked outside its edge instead.
  const rim = index => Math.min(rimLimit, Math.max(Number(thickness[index] >= 3), Math.floor(thickness[index] / 3)));
  // Ink never outweighs the limb it is on: with what lies inside, it stays within half the limb's thickness.
  // A feeler or a hair gets none, or a fringe of hairs would close up into a band of ink.
  const ink = strokeAround(solid, width, height, index =>
    Math.min(outside, rimLimit - rim(index), (thickness[index] >> 1) - rim(index)));

  // Inner lines where the painted lightness changes sharply, such as joints, eyes and segment borders.
  const lines = new Uint8Array(count);
  const inner = new Uint8Array(count);
  const change = new Float32Array(count);
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const index = y * width + x;
      if (!solid[index] || thickness[index] <= 2 || depth[index] <= rim(index) + 1) continue;
      const at = (dx, dy) => shade[index + dy * width + dx];
      const across = at(1, -1) + 2 * at(1, 0) + at(1, 1) - at(-1, -1) - 2 * at(-1, 0) - at(-1, 1);
      const down = at(-1, 1) + 2 * at(0, 1) + at(1, 1) - at(-1, -1) - 2 * at(0, -1) - at(1, -1);
      inner[index] = 1;
      change[index] = Math.hypot(across, down) / 4;
    }
  }
  // Draw the sharpest eighth of the changes, but never noise on a flat body nor every mark on a patterned one.
  const lineStep = Math.max(16, Math.min(30, shareBelow(change, inner, .88)));
  // A glint is a small spot far brighter than the body under it. Outlining each one litters a wet, shiny body
  // with rings, so leave glints as plain highlights.
  const reach = Math.max(1, Math.round(2 * unit));
  const dimmed = Float32Array.from(shade, (value, index) => solid[index] ? 255 - value : 0);
  const floor = spreadMax(dimmed, width, height, reach).map((value, index) => solid[index] ? 255 - value : 0);
  const under = spreadMax(floor, width, height, reach);
  const glint = spreadMax(Float32Array.from(shade, (value, index) => Number(solid[index] && value > 165 && value - under[index] > 38)), width, height, 1);
  for (let index = 0; index < count; index++) lines[index] = Number(inner[index] && !glint[index] && change[index] > lineStep);
  clearSmallRegions(lines, width, Math.round(14 * unit));

  // A pale body washes out to white; deepen its mid tones so its shading shows.
  const middle = shareBelow(shade, solid, .5);
  const deepen = middle > 200 ? Math.min(1.35, Math.log(200 / 255) / Math.log(middle / 255)) : 1;
  const lift = deepen > 1 ? 128 : 134;
  // A dark body is lifted a little, and a grey one gets more colour, so both read as clearly as a vivid crab.
  const brighten = middle < 70 ? Math.max(.8, Math.log(70 / 255) / Math.log(Math.max(1, middle) / 255)) : 1;
  const colourful = new Float32Array(count);
  for (let index = 0; index < count; index++) {
    const offset = index * 4;
    colourful[index] = Math.max(data[offset], data[offset + 1], data[offset + 2]) - Math.min(data[offset], data[offset + 1], data[offset + 2]);
  }
  const gain = Math.max(1.5, Math.min(2.2, 1.5 * 31 / Math.max(1, shareBelow(colourful, solid, .8))));
  for (let index = 0; index < count; index++) {
    const offset = index * 4;
    if (!solid[index]) {
      data.set(ink[index] ? [32, 27, 25, 255] : [0, 0, 0, 0], offset);
      continue;
    }
    let color = [data[offset], data[offset + 1], data[offset + 2]];
    const curve = deepen > 1 ? deepen : brighten;
    if (curve !== 1) {
      const before = Math.max(1, lightness(...color));
      const after = 255 * (before / 255) ** curve;
      color = color.map(part => part * after / before);
    }
    const value = lightness(...color);
    // Strengthen the colour only as far as no channel clips, so a pale body does not turn yellow.
    const spread = Math.max(...color) - value;
    const fall = value - Math.min(...color);
    const vivid = Math.max(1, Math.min(gain, spread ? (250 - value) / spread : gain, fall ? value / fall : gain));
    color = color.map(part => Math.max(0, Math.min(255, (value + (part - value) * vivid - 128) * 1.08 + lift)));
    if (tone[index] < 0) color = color.map(part => part * .78);
    else if (tone[index] > 0) color = color.map(part => part + (255 - part) * .2);
    const thin = thickness[index] <= 2;
    if (thin) color = color.map(part => part * .6);
    else if (depth[index] <= rim(index)) color = [32, 27, 25];
    else if (lines[index]) color = color.map(part => part * .5);
    for (let part = 0; part < 3; part++) data[offset + part] = Math.round(color[part]);
    data[offset + 3] = 255;
  }
  return image;
}

function strokeAround(solid, width, height, reach) {
  // The pixels outside the subject that lie within `reach(index)` of an edge pixel `index`. Each edge pixel
  // carries its reach in half pixels; a step sideways costs two and a diagonal step three, so corners stay round.
  const left = new Uint8Array(solid.length);
  let most = 0;
  for (let index = 0; index < solid.length; index++) {
    if (!solid[index]) continue;
    const x = index % width;
    const edge = !x || x === width - 1 || index < width || index >= solid.length - width
      || !solid[index - 1] || !solid[index + 1] || !solid[index - width] || !solid[index + width];
    if (!edge) continue;
    left[index] = Math.max(0, reach(index)) * 2 + 1;
    most = Math.max(most, left[index]);
  }
  const visit = index => {
    if (solid[index]) return;
    const x = index % width;
    let best = 0;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const neighbor = index + dy * width + dx;
        if (x + dx < 0 || x + dx >= width || neighbor < 0 || neighbor >= solid.length) continue;
        best = Math.max(best, left[neighbor] - (dx && dy ? 3 : 2));
      }
    }
    if (best > left[index]) left[index] = best;
  };
  for (let pass = 0; pass * 2 < most; pass++) {
    for (let index = 0; index < solid.length; index++) visit(index);
    for (let index = solid.length - 1; index >= 0; index--) visit(index);
  }
  return Uint8Array.from(left, (value, index) => Number(!solid[index] && value > 0));
}

function paintPatches(data, solid, width, height, radius) {
  // Kuwahara filter: each pixel takes the mean of its calmest neighbouring quadrant, so texture
  // flattens into patches while edges stay where they are.
  const source = Float32Array.from(data);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const index = y * width + x;
      if (!solid[index]) continue;
      let calmest = Infinity;
      let mean;
      for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        let red = 0;
        let green = 0;
        let blue = 0;
        let sum = 0;
        let squares = 0;
        let samples = 0;
        for (let a = 0; a <= radius; a++) {
          for (let b = 0; b <= radius; b++) {
            const px = x + sx * a;
            const py = y + sy * b;
            if (px < 0 || py < 0 || px >= width || py >= height || !solid[py * width + px]) continue;
            const offset = (py * width + px) * 4;
            const value = lightness(source[offset], source[offset + 1], source[offset + 2]);
            red += source[offset];
            green += source[offset + 1];
            blue += source[offset + 2];
            sum += value;
            squares += value * value;
            samples++;
          }
        }
        if (!samples) continue;
        const variance = squares / samples - (sum / samples) ** 2;
        if (variance < calmest) {
          calmest = variance;
          mean = [red / samples, green / samples, blue / samples];
        }
      }
      if (mean) data.set(mean.map(Math.round), index * 4);
    }
  }
}

function shareBelow(values, included, share) {
  // The value that `share` of the included pixels fall below.
  const picked = [];
  for (let index = 0; index < values.length; index++) if (included[index]) picked.push(values[index]);
  if (!picked.length) return 0;
  const sorted = Float32Array.from(picked).sort();
  return sorted[Math.floor(share * (sorted.length - 1))];
}

function edgeDepth(solid, width, height) {
  // City-block distance to the nearest pixel outside the subject; the picture's border counts as outside.
  const depth = new Uint16Array(solid.length);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const index = y * width + x;
      if (solid[index]) depth[index] = Math.min(x ? depth[index - 1] : 0, y ? depth[index - width] : 0) + 1;
    }
  }
  for (let y = height - 1; y >= 0; y--) {
    for (let x = width - 1; x >= 0; x--) {
      const index = y * width + x;
      if (!solid[index]) continue;
      const after = Math.min(x + 1 < width ? depth[index + 1] : 0, y + 1 < height ? depth[index + width] : 0) + 1;
      if (after < depth[index]) depth[index] = after;
    }
  }
  return depth;
}

function spreadMax(values, width, height, radius) {
  // The largest value within `radius` pixels, one axis at a time.
  let current = values;
  for (const horizontal of [true, false]) {
    const next = new Uint16Array(current.length);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        let best = 0;
        for (let step = -radius; step <= radius; step++) {
          const px = horizontal ? x + step : x;
          const py = horizontal ? y : y + step;
          if (px < 0 || py < 0 || px >= width || py >= height) continue;
          const value = current[py * width + px];
          if (value > best) best = value;
        }
        next[y * width + x] = best;
      }
    }
    current = next;
  }
  return current;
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

function clearSmallRegions(values, width, limit, diagonal = false) {
  // Zero every connected region of one non-zero value that covers fewer than `limit` pixels.
  // Diagonal links keep a slanted one-pixel feeler in one piece.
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
      const left = x > 0;
      const right = x + 1 < width;
      const around = [left ? index - 1 : -1, right ? index + 1 : -1, index - width, index + width];
      if (diagonal) {
        around.push(left ? index - width - 1 : -1, right ? index - width + 1 : -1,
          left ? index + width - 1 : -1, right ? index + width + 1 : -1);
      }
      for (const next of around) {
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
