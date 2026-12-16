// How a cutout was photographed: from above, with its limbs to both sides of a straight body, or from the
// side; which way its body lies; and at which end its head is. Found from the outline alone.

const side = 160;

// `solid(x, y)` tells whether a pixel of the picture is part of the specimen.
export function readPose(solid, width, height) {
  const step = Math.max(width, height) / side;
  const w = Math.ceil(width / step);
  const h = Math.ceil(height / step);
  const inside = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) inside[y * w + x] = solid(Math.min(width - 1, Math.floor((x + .5) * step)), Math.min(height - 1, Math.floor((y + .5) * step))) ? 1 : 0;
  }
  const depth = depths(inside, w, h);
  const thickest = depth.reduce((most, value) => Math.max(most, value), 0) || 1;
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
  let [over, under, ahead, behind] = [0, 0, 0, 0];
  const middle = (least + most) / 2;
  for (let i = 0; i < inside.length; i++) {
    if (!inside[i]) continue;
    const x = i % w;
    const y = Math.floor(i / w);
    const v = across(x, y);
    const u = along(x, y) - middle;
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
  return { angle, headAhead: lead > 0, lead, bent, balance, long, fromAbove: bent < .22 && balance > .35 && long > 3 };
}

// Steps from each cell to the outline, by the two-pass chamfer rule.
function depths(inside, w, h) {
  const field = Float32Array.from(inside, value => (value ? 1e6 : 0));
  const at = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : field[y * w + x]);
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
