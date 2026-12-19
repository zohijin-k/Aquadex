// How a cutout was photographed: from above, with its limbs to both sides of a straight body, or from the
// side; which way its body lies; at which end its head is; and whether a walker stands in it. Found from
// the outline alone.

const side = 160;

// The picture on a grid of at most `side` cells a side, with how deep each cell lies within the outline.
function outline(solid, width, height) {
  const step = Math.max(width, height) / side;
  const w = Math.ceil(width / step);
  const h = Math.ceil(height / step);
  const inside = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) inside[y * w + x] = solid(Math.min(width - 1, Math.floor((x + .5) * step)), Math.min(height - 1, Math.floor((y + .5) * step))) ? 1 : 0;
  }
  const depth = depths(inside, w, h);
  return { inside, depth, w, h, thickest: depth.reduce((most, value) => Math.max(most, value), 0) || 1 };
}

// Whether a walker was photographed standing, from the front or the side, rather than from above. Seen
// from above, claws and legs reach out ahead of the body, which is up in the picture. Standing, little
// but the eyes is above the body, unless it has raised its claws, and legs come down below it to the
// ground at both its sides: a body with a claw down at one side only lies there. `above` and `below` are
// how far the outline reaches past the body, in units of half the body's width, `limbs` is how much of
// the outline is limb, and `long` is how far the middle of the body runs, in the same units: under 2 for a
// body as broad as it is long, and 4 for one two and a half times as long as it is broad.
export function readStance(solid, width, height) {
  const { inside, depth, w, h, thickest } = outline(solid, width, height);
  let [top, bottom, bodyTop, bodyBottom, bodyLeft, bodyRight, middle, count] = [h, -1, h, -1, w, -1, 0, 0];
  for (let i = 0; i < inside.length; i++) {
    if (!inside[i]) continue;
    const y = Math.floor(i / w);
    top = Math.min(top, y);
    bottom = y;
    if (depth[i] <= thickest * .5) continue;
    bodyTop = Math.min(bodyTop, y);
    bodyBottom = y;
    bodyLeft = Math.min(bodyLeft, i % w);
    bodyRight = Math.max(bodyRight, i % w);
    middle += i % w;
    count++;
  }
  if (!count) return { above: 0, below: 0, footed: false, limbs: 0, long: 0, standing: false };
  middle /= count;
  // Legs further from the eye end higher in the picture, so a foot is whatever comes near the lowest. A
  // crab's legs go out sideways, so one that stands has its feet well clear of its body at both sides. Seen
  // from above with its legs folded in against it, their tips come as low but stay close beside it.
  let [left, right] = [false, false];
  for (let i = Math.max(0, Math.ceil(bottom - thickest * .5)) * w; i < inside.length; i++) {
    if (!inside[i]) continue;
    if (i % w < bodyLeft - thickest) left = true;
    if (i % w > bodyRight + thickest) right = true;
  }
  const above = (bodyTop - top) / thickest;
  const below = (bottom - bodyBottom) / thickest;
  const footed = left && right;
  // What lies well clear of the body is limb.
  const fromBody = depths(depth.map(value => (value > thickest * .5 ? 0 : 1)), w, h, 1e6);
  let [all, limb] = [0, 0];
  for (let i = 0; i < inside.length; i++) {
    all += inside[i];
    limb += Number(inside[i] === 1 && fromBody[i] > thickest * .62);
  }
  const limbs = limb / all;
  const long = Math.max(bodyRight - bodyLeft, bodyBottom - bodyTop) / thickest;
  // Legs carry a body no higher than about its own width; what reaches further down is a claw held out.
  // A crab that holds its claws up at the eye has as much above its body as one seen from above, but most
  // of its legs are behind it, where one seen from above has all ten limbs spread out around it. That is
  // so of a crab's broad body only: a crayfish seen from above is mostly body, however its legs lie.
  const raised = limbs < .47 && long < 4;
  return { above, below, footed, limbs, long, standing: (above < .9 || raised) && below > .7 && below < 2.5 && footed };
}

// `solid(x, y)` tells whether a pixel of the picture is part of the specimen.
export function readPose(solid, width, height) {
  const { inside, depth, w, h, thickest } = outline(solid, width, height);
  // The line through the body, by its wide parts only.
  let mass = 0;
  let cx = 0;
  let cy = 0;
  const body = [];
  for (let i = 0; i < depth.length; i++) {
    if (depth[i] < thickest * .4) continue;
    const point = { x: i % w, y: Math.floor(i / w), m: depth[i] };
    body.push(point);
    mass += point.m;
    cx += point.x * point.m;
    cy += point.y * point.m;
  }
  cx /= mass;
  cy /= mass;
  let [xx, xy, yy] = [0, 0, 0];
  for (const { x, y, m } of body) {
    xx += m * (x - cx) ** 2;
    xy += m * (x - cx) * (y - cy);
    yy += m * (y - cy) ** 2;
  }
  let angle = Math.atan2(2 * xy, xx - yy) / 2;
  const [ax, ay] = [Math.cos(angle), Math.sin(angle)];
  const along = (x, y) => (x - cx) * ax + (y - cy) * ay;
  const across = (x, y) => (y - cy) * ax - (x - cx) * ay;

  // A body seen from above is straight: the middle of each slice across it keeps to the line.
  const slices = new Map();
  let least = Infinity;
  let most = -Infinity;
  for (const { x, y, m } of body) {
    const u = along(x, y);
    least = Math.min(least, u);
    most = Math.max(most, u);
    const slice = slices.get(Math.round(u / 3)) ?? { m: 0, v: 0 };
    slice.m += m;
    slice.v += across(x, y) * m;
    slices.set(Math.round(u / 3), slice);
  }
  let bent = 0;
  for (const { m, v } of slices.values()) bent += Math.abs(v / m);
  bent /= slices.size * thickest;

  // Its limbs are to both sides, and most of them, the feelers with them, by the head.
  let [over, under, ahead, behind, limbs] = [0, 0, 0, 0, 0];
  const middle = (least + most) / 2;
  // What lies well clear of the body is limb, as in readStance. A feeler reaches far and is next to
  // nothing; legs are most of it, so the side with more of it is the one the legs are on.
  const fromBody = depths(depth.map(value => (value > thickest * .5 ? 0 : 1)), w, h, 1e6);
  for (let i = 0; i < inside.length; i++) {
    if (!inside[i]) continue;
    const x = i % w;
    const y = Math.floor(i / w);
    const v = across(x, y);
    const u = along(x, y) - middle;
    if (fromBody[i] > thickest * .62) limbs += Math.sign(v);
    if (Math.abs(v) < thickest * 1.5 && u > least - middle && u < most - middle) continue;
    if (Math.abs(v) >= thickest * 1.5) {
      if (v > 0) over += 1;
      else under += 1;
    }
    if (u > 0) ahead += 1;
    else behind += 1;
  }
  const balance = Math.min(over, under) / Math.max(1, over, under);
  const long = (most - least) / thickest;
  const lead = (ahead - behind) / Math.max(1, ahead + behind);
  // `beside` is the side most of its limbs are on: 1 a quarter turn on from `angle`, which is below a body
  // that lies along the picture, and -1 the other.
  return { angle, headAhead: lead > 0, lead, bent, balance, beside: limbs >= 0 ? 1 : -1, long, fromAbove: bent < .22 && balance > .35 && long > 3 };
}

// Steps from each cell to the outline, by the two-pass chamfer rule. `beyond` is how far the edge of the
// grid is from what lies past it: nothing, where the picture's frame is part of the outline.
function depths(inside, w, h, beyond = 0) {
  const field = Float32Array.from(inside, value => (value ? 1e6 : 0));
  const at = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? beyond : field[y * w + x]);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (field[i]) field[i] = Math.min(field[i], at(x - 1, y) + 1, at(x, y - 1) + 1, at(x - 1, y - 1) + 1.41, at(x + 1, y - 1) + 1.41);
    }
  }
  for (let y = h - 1; y >= 0; y--) {
    for (let x = w - 1; x >= 0; x--) {
      const i = y * w + x;
      if (field[i]) field[i] = Math.min(field[i], at(x + 1, y) + 1, at(x, y + 1) + 1, at(x + 1, y + 1) + 1.41, at(x - 1, y + 1) + 1.41);
    }
  }
  return field;
}
