import assert from 'node:assert/strict';
import test from 'node:test';
import { refineMatte } from '../public/matte.js';
import { subjectPixels } from '../public/sprite-renderer.js';

function canvas(width, height, value = 0) {
  const pixels = new Uint8Array(width * height).fill(value);
  const box = (left, top, right, bottom, fill) => {
    for (let y = top; y < bottom; y++) pixels.fill(fill, y * width + left, y * width + right);
  };
  return { pixels, box, at: (x, y) => y * width + x };
}

test('the specimen is kept rather than a larger ruler, along with a leg lying beside it', () => {
  const width = 300;
  const { pixels, box, at } = canvas(width, 200);
  // A tapering body with a leg two pixels away, a speck far off, and a ruler four times the body's area.
  for (let y = 40; y < 90; y++) box(120 + Math.abs(y - 65), y, 190 - Math.abs(y - 65), y + 1, 255);
  box(140, 91, 150, 110, 255);
  box(30, 30, 33, 33, 255);
  box(20, 150, 280, 180, 255);
  const cutout = { threshold: 128, width, isolate: true };

  const subject = subjectPixels(pixels, cutout);
  assert.equal(subject[at(150, 65)], 1, 'body');
  assert.equal(subject[at(145, 100)], 1, 'leg beside the body');
  assert.equal(subject[at(31, 31)], 0, 'speck');
  assert.equal(subject[at(150, 165)], 0, 'ruler');

  // Without a specimen in the frame, the ruler is all there is to keep.
  const alone = canvas(width, 200);
  alone.box(20, 150, 280, 180, 255);
  assert.equal(subjectPixels(alone.pixels, cutout)[at(150, 165)], 1);

  // One restoring stroke on the ruler brings all of it back; one erasing stroke removes only what it covers.
  const overrides = new Uint8Array(pixels.length);
  overrides[at(100, 160)] = 2;
  overrides[at(150, 65)] = 1;
  const corrected = subjectPixels(pixels, { ...cutout, overrides });
  assert.equal(corrected[at(250, 175)], 1, 'restored ruler');
  assert.equal(corrected[at(150, 65)], 0, 'erased pixel');
  assert.equal(corrected[at(160, 65)], 1, 'body around the erased pixel');
});

test('a faint feeler survives a matte threshold that a faint haze does not', () => {
  const width = 200;
  const { pixels, box, at } = canvas(width, 120);
  box(80, 40, 140, 80, 255);
  box(20, 59, 80, 61, 90);
  box(140, 20, 190, 100, 90);
  const options = { threshold: 128, width, isolate: true };

  const matte = subjectPixels(pixels, { ...options, softEdges: true });
  assert.equal(matte[at(40, 60)], 1, 'feeler');
  assert.equal(matte[at(141, 60)], 1, 'rim of the haze against the body');
  assert.equal(matte[at(170, 60)], 0, 'haze');
  // A colour mask has no in-between values to read, so its threshold stays a hard line.
  assert.equal(subjectPixels(pixels, options)[at(40, 60)], 0);
});

test('the matte follows the photo where the model drew an edge too wide', () => {
  const width = 120;
  const height = 80;
  const photo = { width, height, data: new Uint8ClampedArray(width * height * 4) };
  const probability = new Uint8Array(width * height);
  const at = (x, y) => y * width + x;
  const paint = (x, y, colour) => photo.data.set([...colour, 255], at(x, y) * 4);
  const orange = [230, 150, 60];
  const black = [6, 6, 6];
  const blend = share => orange.map((channel, at) => Math.round(channel * share + black[at] * (1 - share)));
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      paint(x, y, black);
      // A body whose left edge covers half a pixel, a one-pixel feeler, a backdrop gap inside the body,
      // and an eye as black as the backdrop.
      const body = x >= 50 && x < 100 && y >= 20 && y < 60;
      const gap = x >= 70 && x < 80 && y >= 30 && y < 50;
      const eye = x >= 86 && x < 94 && y >= 26 && y < 34;
      if (body && !gap && !eye) paint(x, y, orange);
      if (x === 49 && y >= 20 && y < 60) paint(x, y, blend(.5));
      if (y === 40 && x >= 10 && x < 49) paint(x, y, orange);
      // The model sees the body three pixels larger and the feeler three pixels wide. It is certain of
      // the eye, and blurs over the gap without being sure of it.
      if (x >= 47 && x < 103 && y >= 17 && y < 63) probability[at(x, y)] = gap ? 190 : 255;
      if (Math.abs(y - 40) <= 1 && x >= 10 && x < 50) probability[at(x, y)] = 200;
    }
  }

  const { confidence, colours } = refineMatte(photo, probability);
  const colour = (x, y) => [...colours.subarray(at(x, y) * 4, at(x, y) * 4 + 3)];
  assert.equal(confidence[at(60, 25)], 255, 'inside the body');
  assert.deepEqual(colour(60, 25), orange);
  assert.ok(confidence[at(47, 25)] < 20, 'backdrop the model counted as body');
  // A pixel the body half covers is half opaque, and painted as the body rather than half black.
  assert.ok(Math.abs(confidence[at(49, 25)] - 128) < 40, 'half-covered edge');
  assert.ok(colour(49, 25).every((channel, at) => Math.abs(channel - orange[at]) < 25), 'edge colour');
  assert.ok(confidence[at(30, 39)] < 20 && confidence[at(30, 41)] < 20, 'backdrop beside the feeler');
  assert.ok(confidence[at(30, 40)] > 230, 'feeler');
  assert.equal(confidence[at(75, 40)], 255, 'the model alone cannot see the gap');

  // On a plain dark backdrop the colour cutout knows where the backdrop shows through.
  const backdrop = Uint8Array.from(probability, (_, index) => Number(photo.data[index * 4] > 40) * 255);
  const opened = refineMatte(photo, probability, backdrop);
  assert.equal(opened.confidence[at(75, 40)], 0, 'gap');
  // Where the model is certain, black is the specimen's own: the colour cutout does not get a say.
  assert.equal(opened.confidence[at(90, 30)], 255, 'eye');
  assert.equal(opened.confidence[at(60, 25)], 255);
  assert.ok(opened.confidence[at(30, 40)] > 230, 'feeler');

  // A dim feeler reads as backdrop to the colour cutout. It is too thin to be a gap, so the model's word stands.
  for (let x = 10; x < 49; x++) backdrop[at(x, 40)] = 0;
  assert.ok(refineMatte(photo, probability, backdrop).confidence[at(30, 40)] > 230, 'feeler the colour cutout missed');
});

test('on a plain dark backdrop the specimen is whole even where the model saw half of it', () => {
  const width = 160;
  const height = 100;
  const photo = { width, height, data: new Uint8ClampedArray(width * height * 4) };
  const probability = new Uint8Array(width * height);
  const backdrop = new Uint8Array(width * height);
  const at = (x, y) => y * width + x;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      // A shell with legs on both sides, and a ruler apart from it. The model is sure of the shell
      // and the right legs, half believes the left legs, and ignores the ruler.
      const shell = x >= 60 && x < 100 && y >= 30 && y < 70;
      const legs = (x >= 20 && x < 60 || x >= 100 && x < 140) && y >= 40 && y < 60;
      const ruler = x >= 20 && x < 140 && y >= 84 && y < 94;
      photo.data.set(shell || legs ? [200, 120, 90, 255] : ruler ? [240, 240, 240, 255] : [5, 5, 5, 255], at(x, y) * 4);
      backdrop[at(x, y)] = shell || legs || ruler ? 255 : 0;
      probability[at(x, y)] = shell || legs && x >= 100 ? 255 : legs ? 50 : 0;
    }
  }

  assert.equal(refineMatte(photo, probability).confidence[at(40, 50)], 50, 'the model alone leaves the left legs faint');
  const { confidence } = refineMatte(photo, probability, backdrop);
  assert.equal(confidence[at(40, 50)], 255, 'left legs');
  assert.equal(confidence[at(120, 50)], 255, 'right legs');
  assert.equal(confidence[at(80, 50)], 255, 'shell');
  assert.equal(confidence[at(10, 50)], 0, 'backdrop');
  assert.equal(confidence[at(80, 89)], 0, 'a ruler the model did not pick stays out');
});

test('on a plain dark backdrop a broad black patch the model doubts is seen through, but not an eye, a feeler, a dark shell or what the model is certain of', () => {
  const width = 240;
  const height = 160;
  const at = (x, y) => y * width + x;
  const scene = body => {
    const photo = { width, height, data: new Uint8ClampedArray(width * height * 4) };
    const probability = new Uint8Array(width * height);
    const backdrop = new Uint8Array(width * height);
    // What the model is certain of it gives 255; what it only takes along with the body, about 190.
    const paint = (left, top, right, bottom, colour, model = 190) => {
      for (let y = top; y < bottom; y++) {
        for (let x = left; x < right; x++) {
          photo.data.set([...colour, 255], at(x, y) * 4);
          probability[at(x, y)] = model;
          backdrop[at(x, y)] = 255;
        }
      }
    };
    for (let index = 0; index < width * height; index++) photo.data.set([5, 5, 5, 255], index * 4);
    paint(60, 30, 180, 110, body, 255);
    // A glass plate hanging off the body: all but black, with one band that catches some light.
    paint(100, 110, 150, 130, [9, 9, 9]);
    paint(100, 118, 150, 122, [30, 30, 30]);
    // A pocket of shadow and an eye inside the body, and a dim feeler.
    paint(80, 50, 92, 62, [14, 14, 14]);
    paint(150, 50, 157, 57, [6, 6, 6]);
    paint(10, 70, 60, 72, [25, 25, 25]);
    // A dark red patch of shell at the body's edge, dim all over, with one crease of black.
    paint(150, 80, 180, 105, [40, 10, 10]);
    paint(160, 90, 180, 92, [6, 6, 6]);
    // The membrane of a tail fan: as black as the plate, but the model is certain of it.
    paint(60, 110, 90, 130, [9, 9, 9], 255);
    return { photo, probability, backdrop };
  };

  const { photo, probability, backdrop } = scene([200, 150, 90]);
  const { confidence, colours } = refineMatte(photo, probability, backdrop);
  assert.equal(confidence[at(120, 70)], 255, 'body');
  assert.ok(confidence[at(125, 126)] < 64, 'glass plate: ' + confidence[at(125, 126)]);
  assert.ok(confidence[at(125, 120)] > 64 && confidence[at(125, 120)] < 230, 'lit band of the plate: ' + confidence[at(125, 120)]);
  assert.ok(colours[at(125, 120) * 4] > 40, 'the band is lighter than it was against black');
  assert.ok(confidence[at(86, 56)] < 64, 'pocket of shadow: ' + confidence[at(86, 56)]);
  assert.equal(confidence[at(153, 53)], 255, 'eye');
  assert.ok(confidence[at(30, 70)] > 200 && confidence[at(30, 71)] > 200, 'feeler');
  assert.equal(confidence[at(165, 85)], 255, 'dark shell');
  assert.equal(confidence[at(165, 91)], 255, 'crease in the dark shell');
  assert.equal(confidence[at(75, 122)], 255, 'membrane the model is certain of');
  assert.equal(refineMatte(photo, probability).confidence[at(125, 126)], 255, 'without a plain backdrop the model is taken at its word');

  // A body that dark all over is not glass.
  const dark = scene([12, 12, 12]);
  assert.equal(refineMatte(dark.photo, dark.probability, dark.backdrop).confidence[at(120, 70)], 255, 'dark animal');
});
