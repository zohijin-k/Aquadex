// A profile picture of a few dozen pixels, as small pixel drawings are, turns to a blur when it is shown
// larger. This enlarges it eight times by the Scale2x rule, which carries slanted edges on instead of
// stepping them. `near` allows for the slight noise that compression leaves in flat colours.
const near = 42;

export function enlarge(pixels, width, height) {
  const wide = width * 2;
  const out = new Uint8ClampedArray(wide * height * 2 * 4);
  const at = (x, y) => (Math.min(height - 1, Math.max(0, y)) * width + Math.min(width - 1, Math.max(0, x))) * 4;
  const alike = (a, b) => Math.abs(pixels[a] - pixels[b]) + Math.abs(pixels[a + 1] - pixels[b + 1])
    + Math.abs(pixels[a + 2] - pixels[b + 2]) + Math.abs(pixels[a + 3] - pixels[b + 3]) < near;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const here = at(x, y);
      const up = at(x, y - 1);
      const right = at(x + 1, y);
      const down = at(x, y + 1);
      const left = at(x - 1, y);
      const edge = !alike(up, down) && !alike(left, right);
      const corners = [[up, left], [up, right], [down, left], [down, right]];
      corners.forEach(([one, other], i) => {
        const from = edge && alike(one, other) ? one : here;
        const to = ((y * 2 + (i >> 1)) * wide + x * 2 + i % 2) * 4;
        for (let c = 0; c < 4; c++) out[to + c] = pixels[from + c];
      });
    }
  }
  return out;
}

// Resolves to a larger picture, or to null for one that is large enough already.
export async function smoothSmallPicture(source) {
  const image = new Image();
  image.src = source;
  await image.decode();
  let { naturalWidth: width, naturalHeight: height } = image;
  if (Math.max(width, height) > 64) return null;
  const canvas = document.createElement('canvas');
  Object.assign(canvas, { width, height });
  const context = canvas.getContext('2d');
  context.drawImage(image, 0, 0);
  let { data } = context.getImageData(0, 0, width, height);
  for (let times = 0; times < 3; times++) {
    data = enlarge(data, width, height);
    width *= 2;
    height *= 2;
  }
  Object.assign(canvas, { width, height });
  context.putImageData(new ImageData(data, width, height), 0, 0);
  return canvas.toDataURL('image/png');
}
