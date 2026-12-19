// Turns a segmentation model's soft mask into a matte. The model knows which object is the specimen but
// draws its edge a few pixels wide; the photo knows exactly where the edge is. Inside the silhouette the
// matte is opaque. In a band around it, each pixel's opacity is read from where its colour sits between
// the specimen's colours and the backdrop's colours nearby, and the backdrop's share is taken back out
// of its colour so a feeler shot on black is not drawn black.

function boxSum(values, width, height, radius) {
  const along = new Float32Array(values.length);
  for (let y = 0; y < height; y++) {
    const row = y * width;
    let sum = 0;
    for (let x = 0; x < Math.min(width, radius); x++) sum += values[row + x];
    for (let x = 0; x < width; x++) {
      if (x + radius < width) sum += values[row + x + radius];
      along[row + x] = sum;
      if (x >= radius) sum -= values[row + x - radius];
    }
  }
  const total = new Float32Array(values.length);
  const column = new Float32Array(width);
  for (let y = 0; y < Math.min(height, radius); y++) {
    for (let x = 0; x < width; x++) column[x] += along[y * width + x];
  }
  for (let y = 0; y < height; y++) {
    const row = y * width;
    if (y + radius < height) {
      for (let x = 0; x < width; x++) column[x] += along[row + radius * width + x];
    }
    total.set(column, row);
    if (y >= radius) {
      for (let x = 0; x < width; x++) column[x] -= along[row - radius * width + x];
    }
  }
  return total;
}

// The weighted average colour around every pixel, and how much weight was found there.
function nearbyColour(data, weight, width, height, radius) {
  const channels = [0, 1, 2].map(channel => {
    const weighted = new Float32Array(weight.length);
    for (let index = 0; index < weight.length; index++) weighted[index] = weight[index] * data[index * 4 + channel];
    return boxSum(weighted, width, height, radius);
  });
  return { channels, weight: boxSum(weight, width, height, radius) };
}

export function spread(mask, width, height, radius, grow = true) {
  // Grow (or shrink) a 0/1 mask by `radius` pixels, one axis at a time. The frame is not an edge:
  // a shape cut off by the photo's border stays solid up to the border when shrunk.
  const wanted = Number(grow);
  let current = mask;
  for (const stride of [1, width]) {
    const next = new Uint8Array(current.length);
    const limit = stride === 1 ? width : height;
    for (let index = 0; index < current.length; index++) {
      const position = stride === 1 ? index % width : Math.floor(index / width);
      const last = Math.min(radius, limit - 1 - position);
      let value = current[index];
      for (let step = Math.max(-radius, -position); step <= last && value !== wanted; step++) {
        if (current[index + step * stride] === wanted) value = wanted;
      }
      next[index] = value;
    }
    current = next;
  }
  return current;
}

// Close what the model left half-decided inside the specimen, such as a see-through abdomen: a broad
// patch of doubt that is mostly walled in by the specimen. The same doubt trailing off into the backdrop,
// like a shadow beside a crab, is left alone, and so is the soft rim every silhouette has.
function closeGaps(solid, probability, width, height, backdrop) {
  const doubt = new Uint8Array(solid.length);
  for (let index = 0; index < solid.length; index++) doubt[index] = Number(!solid[index] && probability[index] >= 56);
  const broad = spread(spread(doubt, width, height, 2, false), width, height, 2);
  const seen = new Uint8Array(solid.length);
  const queue = new Int32Array(solid.length);
  for (let start = 0; start < solid.length; start++) {
    if (!doubt[start] || !broad[start] || seen[start]) continue;
    seen[start] = 1;
    queue[0] = start;
    let tail = 1;
    let walled = 0;
    let open = 0;
    for (let head = 0; head < tail; head++) {
      const index = queue[head];
      const x = index % width;
      for (const next of [x > 0 ? index - 1 : -1, x + 1 < width ? index + 1 : -1, index - width, index + width]) {
        if (next < 0 || next >= solid.length) open++;
        else if (solid[next]) walled++;
        else if (!broad[next]) open++;
        else if (!seen[next]) {
          seen[next] = 1;
          queue[tail++] = next;
        }
      }
    }
    if (walled < open * 2) continue;
    for (let i = 0; i < tail; i++) solid[queue[i]] = 1;
  }
  // A small hole sealed on every side is only left open where the model is sure it saw backdrop
  // through it, as between two legs, or where its colour is the plain dark backdrop's. A large one is
  // the backdrop framed by a claw or a feeler.
  let filled = 0;
  for (let index = 0; index < solid.length; index++) filled += solid[index];
  seen.fill(0);
  for (let start = 0; start < solid.length; start++) {
    if (solid[start] || seen[start]) continue;
    seen[start] = 1;
    queue[0] = start;
    let tail = 1;
    let sealed = true;
    let certainty = 0;
    let plain = 0;
    for (let head = 0; head < tail; head++) {
      const index = queue[head];
      const x = index % width;
      certainty += probability[index];
      plain += Number(backdrop?.[index] === 0);
      if (x === 0 || x === width - 1 || index < width || index >= solid.length - width) sealed = false;
      for (const next of [x > 0 ? index - 1 : -1, x + 1 < width ? index + 1 : -1, index - width, index + width]) {
        if (next < 0 || next >= solid.length || solid[next] || seen[next]) continue;
        seen[next] = 1;
        queue[tail++] = next;
      }
    }
    if (!sealed || certainty / tail < 30 || tail > filled * .02 || plain > tail / 2) continue;
    for (let i = 0; i < tail; i++) solid[queue[i]] = 1;
  }
}

// The model can be sure of a crab's shell and one side's legs and only half believe the rest. On a
// plain dark backdrop the photo settles it: whatever is not backdrop and hangs together with what the
// model is sure of is the same specimen. A ruler elsewhere in the frame is a shape of its own and stays out.
function wholeSpecimen(solid, backdrop, width) {
  const label = new Int32Array(solid.length);
  const queue = new Int32Array(solid.length);
  const shapes = [];
  for (let start = 0; start < solid.length; start++) {
    if (!backdrop[start] || label[start]) continue;
    const shape = { id: shapes.length + 1, area: 0, sure: 0 };
    label[start] = shape.id;
    queue[0] = start;
    let tail = 1;
    for (let head = 0; head < tail; head++) {
      const index = queue[head];
      const x = index % width;
      shape.sure += solid[index];
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (x + dx < 0 || x + dx >= width) continue;
          const next = index + dy * width + dx;
          if (next < 0 || next >= solid.length || !backdrop[next] || label[next]) continue;
          label[next] = shape.id;
          queue[tail++] = next;
        }
      }
    }
    shape.area = tail;
    shapes.push(shape);
  }
  // The shape holding most of what the model is sure of is the specimen, and so is any shape it is sure of a fair part of.
  const most = shapes.reduce((best, shape) => Math.max(best, shape.sure), 0);
  if (!most) return;
  const whole = new Uint8Array(shapes.length + 1);
  for (const shape of shapes) whole[shape.id] = Number(shape.sure === most || shape.sure >= shape.area * .2);
  for (let index = 0; index < solid.length; index++) solid[index] ||= whole[label[index]];
}

// The plain dark backdrop's colour as the photo has it: `above` is how far a pixel's colour lies from it,
// and `black` how far counts as being as black as the backdrop, going by how far the backdrop itself strays.
function plainBackdrop(data, backdrop) {
  const base = [0, 0, 0];
  let plain = 0;
  for (let index = 0; index < backdrop.length; index++) {
    if (backdrop[index]) continue;
    plain++;
    for (let channel = 0; channel < 3; channel++) base[channel] += data[index * 4 + channel];
  }
  if (!plain) return null;
  const above = index => Math.max(...base.map((sum, channel) => Math.abs(data[index * 4 + channel] - sum / plain)));
  const levels = new Uint32Array(256);
  for (let index = 0; index < backdrop.length; index++) {
    if (!backdrop[index]) levels[Math.min(255, Math.round(above(index)))]++;
  }
  let noise = 0;
  for (let below = levels[0]; below < plain * .95 && noise < 255;) below += levels[++noise];
  return { above, black: noise + 13 };
}

// The colour cutout reaches the backdrop from the photo's border and takes sizeable pockets of black
// walled in by the specimen for backdrop too, but not a narrow one, such as the wedge between a claw and
// the leg behind it: that could as well be a dark marking. Where the model did not take such a wedge
// for the specimen either, it is backdrop. Returns `backdrop` with those marked 0 as well. A dim feeler
// the model missed is not one: only black at least three pixels across counts.
function withCaughtBackdrop(probability, backdrop, width, { above, black }) {
  const count = probability.length;
  const dark = new Uint8Array(count);
  for (let index = 0; index < count; index++) {
    dark[index] = Number(backdrop[index] > 0 && probability[index] < 128 && above(index) <= black);
  }
  const caught = spread(spread(dark, width, count / width, 1, false), width, count / width, 1);
  return Uint8Array.from(backdrop, (value, index) => caught[index] && dark[index] ? 0 : value);
}

// On a plain dark backdrop, backdrop caught between the legs where the colour cutout did not reach, and
// the see-through plates of a glass shrimp, are as dark as the backdrop. Cut out and put in a bright tank,
// they are patches of black. A broad patch that dark is let through as far as it is dark, on three
// conditions: the model was not certain of it, most of it is truly the backdrop's black, and it is not
// an eye: it opens onto the backdrop, or is too large for one, or `backdrop` already has it as backdrop
// caught between a claw and the body. Feelers and legs are too thin to count, however dim, and the dark
// shell of a crayfish is dim all over but seldom that black.
function seeThrough(photo, confidence, colours, backdrop, certain) {
  const { width, height, data } = photo;
  const count = confidence.length;
  const base = [0, 0, 0];
  let plain = 0;
  for (let index = 0; index < count; index++) {
    if (confidence[index] || backdrop[index]) continue;
    plain++;
    for (let channel = 0; channel < 3; channel++) base[channel] += data[index * 4 + channel];
  }
  if (!plain) return;
  for (let channel = 0; channel < 3; channel++) base[channel] /= plain;
  const above = (pixels, index) => Math.max(...base.map((level, channel) => Math.abs(pixels[index * 4 + channel] - level)));
  const lift = index => above(colours, index);
  // How far the backdrop itself strays from its colour sets where "as dark as the backdrop" ends.
  const levels = new Uint32Array(256);
  for (let index = 0; index < count; index++) {
    if (!confidence[index] && !backdrop[index]) levels[Math.min(255, Math.round(above(data, index)))]++;
  }
  let noise = 0;
  for (let below = levels[0]; below < plain * .95 && noise < 255;) below += levels[++noise];
  const low = noise + 3;
  const high = low + 40;

  const dim = new Uint8Array(count);
  const outside = new Uint8Array(count);
  let specimen = 0;
  for (let index = 0; index < count; index++) {
    specimen += Number(confidence[index] > 0);
    dim[index] = Number(confidence[index] > 0 && !certain[index] && lift(index) < high);
    outside[index] = Number(!confidence[index]);
  }
  const wide = spread(spread(dim, width, height, 2, false), width, height, 2);
  const beside = spread(outside, width, height, 2);
  const seen = new Uint8Array(count);
  const queue = new Int32Array(count);
  const patches = [];
  let through = 0;
  for (let start = 0; start < count; start++) {
    if (!dim[start] || !wide[start] || seen[start]) continue;
    seen[start] = 1;
    queue[0] = start;
    let tail = 1;
    let open = false;
    let black = 0;
    let caught = 0;
    for (let head = 0; head < tail; head++) {
      const index = queue[head];
      const x = index % width;
      open ||= beside[index] === 1;
      black += Number(lift(index) <= low + 10);
      caught += Number(!backdrop[index]);
      for (const next of [x > 0 ? index - 1 : -1, x + 1 < width ? index + 1 : -1, index - width, index + width]) {
        if (next < 0 || next >= count || !dim[next] || !wide[next] || seen[next]) continue;
        seen[next] = 1;
        queue[tail++] = next;
      }
    }
    // A dark shell is lit, however dimly, and only its creases are as black as the backdrop. Glass and
    // caught backdrop are that black through most of the patch.
    if (black < tail / 2 || !open && tail < count * .0015 && caught < tail / 2) continue;
    patches.push(queue.slice(0, tail));
    through += tail;
  }
  // A specimen that dark all over is a dark animal, not a glass one.
  if (through > specimen * .3) return;
  for (const patch of patches) {
    for (const index of patch) {
      const share = Math.max(0, (lift(index) - low) / (high - low));
      const value = Math.min(confidence[index], Math.round(share * 255));
      confidence[index] = value < 10 ? 0 : value;
      // What light there is belongs to the specimen; shown at part strength, it has to be that much brighter.
      const gain = 1 / Math.max(share, .35);
      for (let channel = 0; channel < 3; channel++) {
        colours[index * 4 + channel] = base[channel] + (colours[index * 4 + channel] - base[channel]) * gain;
      }
    }
  }
}

// On a plain dark backdrop, how far each pixel is known to be the specimen, 0 to 1, whatever the colours
// along its edge make of it. They take a leg dimmer than the body for a sliver of the body: its own
// light is a fraction of the body's, so it comes out a fraction there, a ghost of a leg, and its dimmest
// stretch breaks off. But where the model is certain and the colour is not the backdrop's, the specimen
// is there, however dim. That holds in full inside its outline, and along the middle of a leg or feeler
// too thin to have an inside, where it is the brightest thing about. Along the outline it holds less
// for the dimmer fringe beside something brighter, which is partly backdrop. Where a leg meets the
// body, the body does not make a fringe of it: something thin is held against thin things only. A few
// pixels standing out from the body's edge are not a leg, and a few loose ones are noise in the photo.
// And none of it holds for a pixel about as black as the backdrop, such as the glow between two legs
// lying close: that would be a black dot.
function known(probability, backdrop, width, reach, { above, black }) {
  const count = probability.length;
  const height = count / width;
  const lift = new Float32Array(count);
  const lit = new Uint8Array(count);
  for (let index = 0; index < count; index++) {
    if (probability[index] < 230 || !backdrop[index]) continue;
    lift[index] = above(index);
    lit[index] = Number(lift[index] > 0);
  }
  const queue = new Int32Array(count);
  // Calls `each` with the size of every piece of `mask` that hangs together, its pixels being queue[0..size).
  const pieces = (mask, each) => {
    const seen = new Uint8Array(count);
    for (let start = 0; start < count; start++) {
      if (!mask[start] || seen[start]) continue;
      seen[start] = 1;
      queue[0] = start;
      let tail = 1;
      for (let head = 0; head < tail; head++) {
        const index = queue[head];
        const x = index % width;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (x + dx < 0 || x + dx >= width) continue;
            const next = index + dy * width + dx;
            if (next < 0 || next >= count || !mask[next] || seen[next]) continue;
            seen[next] = 1;
            queue[tail++] = next;
          }
        }
      }
      each(tail);
    }
  };
  const broad = spread(spread(lit, width, height, reach, false), width, height, reach);
  const thin = Uint8Array.from(lit, (value, index) => Number(value && !broad[index]));
  pieces(thin, size => {
    if (size < 12) for (let at = 0; at < size; at++) thin[queue[at]] = 0;
  });
  const strength = new Float32Array(count);
  pieces(lit, size => {
    if (size < 8) return;
    for (let at = 0; at < size; at++) {
      const index = queue[at];
      const x = index % width;
      const lighter = smooth(black, black + 17, lift[index]);
      if (x > 0 && x + 1 < width && backdrop[index - 1] && backdrop[index + 1] && backdrop[index - width] && backdrop[index + width]) {
        strength[index] = lighter;
        continue;
      }
      let brightest = 0;
      for (let dy = -reach; dy <= reach; dy++) {
        for (let dx = -reach; dx <= reach; dx++) {
          if (x + dx < 0 || x + dx >= width) continue;
          const near = index + dy * width + dx;
          if (near >= 0 && near < count && (!thin[index] || thin[near])) brightest = Math.max(brightest, lift[near]);
        }
      }
      strength[index] = lighter * (lift[index] / brightest) ** 2;
    }
  });
  return strength;
}

const smooth = (low, high, value) => {
  const t = Math.min(1, Math.max(0, (value - low) / (high - low)));
  return t * t * (3 - 2 * t);
};

// `photo` is an ImageData; `probability` holds the model's 0-255 foreground estimate per pixel.
// `backdrop`, when the photo was shot on a plain dark backdrop, marks with 0 the pixels whose colour is
// the backdrop's. The model blurs over the gaps between legs and feelers without being sure of them;
// those pixels say where the gaps are. What the model is certain of stays, whatever its colour.
// Returns the matte as 0-255 opacity and the photo's colours with the backdrop removed from edge pixels.
export function refineMatte(photo, probability, backdrop) {
  const { width, height, data } = photo;
  const count = width * height;
  const scale = Math.max(1, Math.max(width, height) / 960);
  const solid = new Uint8Array(count);
  for (let index = 0; index < count; index++) solid[index] = Number(probability[index] >= 128);
  // Where the model is certain it sees the specimen, that settles it, however much the colour looks like
  // the backdrop: a dark shell, a black eye and the membrane of a tail fan are all as black as the
  // backdrop in places. The colour only decides what the model left in doubt.
  const certain = Uint8Array.from(probability, value => Number(value >= 230));
  const plain = backdrop && plainBackdrop(data, backdrop);
  if (!plain) backdrop = undefined;
  if (backdrop) {
    backdrop = withCaughtBackdrop(probability, backdrop, width, plain);
    const sure = solid.slice();
    wholeSpecimen(solid, backdrop, width);
    probability = Uint8Array.from(probability, (value, index) => solid[index] && !sure[index] ? 255 : value);
    // Only a gap wider than a feeler counts: a dim feeler can read as backdrop along its whole width.
    const gap = new Uint8Array(count);
    for (let index = 0; index < count; index++) gap[index] = Number(solid[index] && !backdrop[index] && !certain[index]);
    const wide = spread(spread(gap, width, height, 2, false), width, height, 2);
    probability = Uint8Array.from(probability, (value, index) => gap[index] && wide[index] ? 0 : value);
    for (let index = 0; index < count; index++) solid[index] &&= Number(probability[index] >= 128);
  }
  const present = backdrop && known(probability, backdrop, width, Math.round(2 * scale), plain);
  closeGaps(solid, probability, width, height, backdrop);
  const core = spread(solid, width, height, Math.round(3 * scale), false);
  const near = spread(solid, width, height, Math.round(3 * scale));
  // Besides the silhouette's edge, anything thin the model half-believes may be a feeler worth resolving.
  // A broad patch of doubt is not: there the colours cannot say more than the model already did.
  const doubt = new Uint8Array(count);
  for (let index = 0; index < count; index++) doubt[index] = Number(probability[index] >= 30);
  const broad = spread(spread(doubt, width, height, 3, false), width, height, 3);

  const alpha = new Float32Array(count);
  const band = new Uint8Array(count);
  let banded = 0;
  for (let index = 0; index < count; index++) {
    alpha[index] = core[index] ? 1 : probability[index] / 255;
    band[index] = Number(!core[index] && (near[index] || doubt[index] && !broad[index]));
    banded += band[index];
  }
  const colours = new Uint8ClampedArray(data);
  const finish = confidence => {
    if (backdrop) seeThrough(photo, confidence, colours, backdrop, certain);
    return { confidence, colours };
  };
  if (!banded) return finish(Uint8Array.from(alpha, value => Math.round(value * 255)));

  const radii = [Math.round(6 * scale), Math.round(24 * scale)];
  const sure = new Float32Array(count);
  const likely = new Float32Array(count);
  const behind = new Float32Array(count);
  const trust = new Float32Array(count);
  const shift = new Float32Array(count * 3);
  // Colours are sampled from the closest pixels that hold enough of them, looking further out only when needed.
  const pick = (index, ...sources) => sources.find(source => source.weight[index] >= 2);
  for (let pass = 0; pass < 3; pass++) {
    // Only what is certainly backdrop may speak for it; a half-decided pixel could be the specimen itself.
    for (let index = 0; index < count; index++) behind[index] = Number(alpha[index] < .1 && !solid[index]);
    const around = radii.map(radius => nearbyColour(data, behind, width, height, radius));
    for (let index = 0; index < count; index++) {
      const value = alpha[index];
      sure[index] = Number(value >= .9);
      likely[index] = 0;
      if (value < .12) continue;
      // Away from the body, as along a feeler, the model's line is mostly the backdrop on either side of
      // it. The specimen's colour there is whatever in that line does not look like the backdrop.
      const back = pick(index, ...around);
      let apart = 1;
      if (back) {
        let distance = 0;
        for (let channel = 0; channel < 3; channel++) {
          distance += (data[index * 4 + channel] - back.channels[channel][index] / back.weight[index]) ** 2;
        }
        apart = smooth(8, 40, Math.sqrt(distance));
      }
      likely[index] = value * value * apart;
    }
    const specimen = radii.flatMap(radius => [sure, likely].map(weight => nearbyColour(data, weight, width, height, radius)));
    const final = pass === 2;
    for (let index = 0; index < count; index++) {
      if (!band[index]) continue;
      const from = pick(index, ...specimen);
      const back = pick(index, ...around);
      if (!from || !back) continue;
      const offset = index * 4;
      let along = 0;
      let length = 0;
      const difference = [0, 0, 0];
      const lift = [0, 0, 0];
      for (let channel = 0; channel < 3; channel++) {
        const base = back.channels[channel][index] / back.weight[index];
        difference[channel] = from.channels[channel][index] / from.weight[index] - base;
        lift[channel] = data[offset + channel] - base;
        along += lift[channel] * difference[channel];
        length += difference[channel] * difference[channel];
      }
      const share = Math.min(1, Math.max(0, along / (length + 1e-3)));
      let stray = 0;
      for (let channel = 0; channel < 3; channel++) stray += (lift[channel] - share * difference[channel]) ** 2;
      // Only believe the colours where specimen and backdrop differ and the pixel sits between them.
      const certain = smooth(18, 60, Math.sqrt(length)) * (1 - smooth(30, 90, Math.sqrt(stray)));
      alpha[index] += certain * (share - alpha[index]);
      if (!final) continue;
      trust[index] = certain;
      for (let channel = 0; channel < 3; channel++) shift[index * 3 + channel] = difference[channel];
    }
  }

  const confidence = new Uint8Array(count);
  for (let index = 0; index < count; index++) {
    let value = alpha[index] < .04 ? 0 : alpha[index];
    if (present) value = Math.max(value, present[index]);
    confidence[index] = Math.round(value * 255);
    if (!band[index] || value >= .995 || !trust[index]) continue;
    // A mixed pixel is specimen plus backdrop; swap the backdrop's share for more specimen.
    for (let channel = 0; channel < 3; channel++) {
      colours[index * 4 + channel] += trust[index] * (1 - value) * shift[index * 3 + channel];
    }
  }
  return finish(confidence);
}
