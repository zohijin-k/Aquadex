// Turns a specimen's cutout, the only picture there is of it, into a body with depth that can swim or
// walk. The outline tells body from limbs: wide parts are body and swell, thin ones are legs, claws
// and feelers, which move. Nothing is fetched beyond the cutout the flat tank already shows.
import * as THREE from './assets/three-0.187.0/three.min.js';
import { distances } from './tank3d-distance.js?v=fa99c3743c0e';
import { readPose, readStance } from './tank3d-pose.js?v=7e9dc09622df';
import { shared, underwater } from './tank3d-water.js?v=311354a254f5';

const solid = 96;
const smooth = (from, to, value) => {
  const t = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

// A loop, since Uint8Array.from with a function takes several times as long.
function marks(count, test) {
  const marked = new Uint8Array(count);
  for (let i = 0; i < count; i++) if (test(i)) marked[i] = 1;
  return marked;
}

function blurred(field, width, height, radius, passes = 2) {
  let current = Float64Array.from(field);
  for (let pass = 0; pass < passes * 2; pass++) {
    const next = new Float64Array(current.length);
    const along = pass % 2 ? width : 1;
    const limit = pass % 2 ? height : width;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const at = pass % 2 ? y : x;
        let sum = 0;
        for (let d = -radius; d <= radius; d++) {
          if (at + d >= 0 && at + d < limit) sum += current[y * width + x + d * along];
        }
        next[y * width + x] = sum / (radius * 2 + 1);
      }
    }
    current = next;
  }
  return current;
}

function readPixels(image) {
  const across = image.naturalWidth ?? image.width;
  const up = image.naturalHeight ?? image.height;
  const scale = Math.min(1, 1024 / Math.max(across, up));
  const width = Math.max(1, Math.round(across * scale));
  const height = Math.max(1, Math.round(up * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.drawImage(image, 0, 0, width, height);
  const { data } = context.getImageData(0, 0, width, height);
  let [left, top, right, bottom] = [width, height, -1, -1];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] < solid) continue;
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      bottom = y;
    }
  }
  if (right < left) throw new Error('The cutout is empty.');
  // A margin of clear pixels keeps the outline off the edge of the picture.
  const margin = 3;
  const w = right - left + 1 + margin * 2;
  const h = bottom - top + 1 + margin * 2;
  const pixels = new Uint8Array(w * h * 4);
  for (let y = 0; y <= bottom - top; y++) {
    const from = ((y + top) * width + left) * 4;
    pixels.set(data.subarray(from, from + (right - left + 1) * 4), ((y + margin) * w + margin) * 4);
  }
  return { pixels, width: w, height: h };
}

// Clear pixels hold no colour, and filtering would draw that in as a dark fringe, so each takes the
// colour of the nearest solid one.
function cutoutTexture({ pixels, width, height }, crisp) {
  const marked = marks(width * height, i => pixels[i * 4 + 3] >= 200);
  if (marked.includes(1)) {
    const { nearest } = distances(marked, width, height);
    for (let i = 0; i < marked.length; i++) {
      if (marked[i]) continue;
      const from = nearest[i] * 4;
      pixels[i * 4] = pixels[from];
      pixels[i * 4 + 1] = pixels[from + 1];
      pixels[i * 4 + 2] = pixels[from + 2];
    }
  }
  const texture = new THREE.DataTexture(pixels, width, height, THREE.RGBAFormat);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = crisp ? THREE.NearestFilter : THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}

// How wide the outline is around each cell: the radius of the largest disc inside it that covers the cell.
function girths(depth, w, h) {
  const girth = Float64Array.from(depth);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const radius = depth[y * w + x];
      if (radius < 1.5) continue;
      let ridge = true;
      for (let j = -1; j <= 1 && ridge; j++) for (let i = -1; i <= 1 && ridge; i++) ridge = depth[(y + j) * w + x + i] <= radius + .01;
      if (!ridge) continue;
      const reach = Math.floor(radius);
      for (let j = Math.max(-reach, -y); j <= reach && y + j < h; j++) {
        for (let i = Math.max(-reach, -x); i <= reach && x + i < w; i++) {
          const at = (y + j) * w + x + i;
          if (i * i + j * j < radius * radius && girth[at] < radius) girth[at] = radius;
        }
      }
    }
  }
  return girth;
}

// The largest value up to three cells before or after each one, in steps of `along` cells.
function widest(field, w, h, along) {
  const next = new Float64Array(field.length);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const at = along === 1 ? x : y;
      const limit = along === 1 ? w : h;
      const here = y * w + x;
      let most = 0;
      for (let d = Math.max(-3, -at), end = Math.min(3, limit - 1 - at); d <= end; d++) {
        if (field[here + d * along] > most) most = field[here + d * along];
      }
      next[here] = most;
    }
  }
  return next;
}

// Each limb on its own, as one connected piece beyond the body: where it joins the body, which way it
// points, how far it reaches, whether it is a claw, and how freely it swings. `axis` is the way the body lies;
// a thick piece in line with it is the tail, or the claws held together, and keeps still.
function limbsApart(limb, inside, depth, w, h, { thickest, cx, cy, axis }) {
  const which = new Int16Array(w * h).fill(-1);
  const limbs = [];
  const queue = new Int32Array(w * h);
  for (let first = 0; first < which.length; first++) {
    if (!inside[first] || !limb[first] || which[first] >= 0) continue;
    let count = 1;
    queue[0] = first;
    which[first] = limbs.length;
    let [x, y, longest, shortest, thick] = [0, 0, 0, Infinity, 0];
    for (let next = 0; next < count; next++) {
      const i = queue[next];
      x += i % w;
      y += Math.floor(i / w);
      longest = Math.max(longest, limb[i]);
      shortest = Math.min(shortest, limb[i]);
      thick = Math.max(thick, depth[i]);
      for (const j of [i - 1, i + 1, i - w, i + w, i - w - 1, i - w + 1, i + w - 1, i + w + 1]) {
        if (!inside[j] || !limb[j] || which[j] >= 0) continue;
        which[j] = limbs.length;
        queue[count++] = j;
      }
    }
    let [jointX, jointY, joined] = [0, 0, 0];
    for (let next = 0; next < count; next++) {
      const i = queue[next];
      if (limb[i] > shortest + 3) continue;
      jointX += i % w;
      jointY += Math.floor(i / w);
      joined++;
    }
    const [dx, dy] = [x / count - cx, y / count - cy];
    const heavy = thick > thickest * .3;
    const inLine = heavy && Math.abs(dy * Math.cos(axis) - dx * Math.sin(axis)) < thickest * .8;
    limbs.push({
      x: jointX / joined, y: jointY / joined, angle: Math.atan2(-dy, dx),
      // What hardly stands out, as a leg folded against the body, hardly moves.
      longest: Math.max(longest, thickest * 1.5),
      claw: heavy ? 1 : 0, free: (inLine ? 0 : heavy ? .3 : 1) * smooth(.4, 1.2, longest / thickest),
    });
  }
  return { which, limbs };
}

// The body is one unit long along its wider side, centred, with the head toward -x for a swimmer. Every
// part of it is round in section, the body itself `round` times as deep as it is wide: a shrimp is a
// barrel, a crab a low dome. `fan` flattens the far end, where a swimmer has its tail fan. With `axis`, the
// way a long body lies, every limb is told apart and gets a joint of its own. `relief` is how far the face
// toward the viewer and the one away from it stand out, as shares of that roundness.
export function shapeFromCutout({ pixels, width, height }, { round = 1, fan = false, axis = null, relief = [1, 1] } = {}) {
  const long = Math.max(width, height);
  const step = Math.max(1, long / 300);
  const w = Math.ceil(width / step) + 2;
  const h = Math.ceil(height / step) + 2;
  const inside = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const px = Math.floor((x - .5) * step);
      const py = Math.floor((y - .5) * step);
      if (px >= 0 && py >= 0 && px < width && py < height && pixels[(py * width + px) * 4 + 3] >= solid) inside[y * w + x] = 1;
    }
  }
  const { distance: depth } = distances(inside.map(value => 1 - value), w, h);
  const thickest = depth.reduce((most, value) => Math.max(most, value), 0) || 1;
  // The core is where the outline is at least half as wide as at its widest; what lies beyond it is limb.
  const { distance: fromCore } = distances(marks(depth.length, i => depth[i] > thickest * .5), w, h);
  const limb = new Float64Array(w * h);
  let longest = 1;
  for (let i = 0; i < limb.length; i++) {
    limb[i] = Math.max(0, fromCore[i] - thickest * .62);
    if (inside[i]) longest = Math.max(longest, limb[i]);
  }
  let mass = 0;
  let cx = 0;
  let cy = 0;
  const lowest = Math.floor(inside.lastIndexOf(1) / w);
  for (let i = 0; i < depth.length; i++) {
    if (depth[i] <= thickest * .5) continue;
    mass += depth[i];
    cx += (i % w) * depth[i];
    cy += Math.floor(i / w) * depth[i];
  }
  cx = mass ? cx / mass : w / 2;
  cy = mass ? cy / mass : h / 2;

  const girth = girths(depth, w, h);
  const raised = blurred(depth.map((value, i) => {
    const deep = 1 + (round - 1) * smooth(.35, .7, girth[i] / thickest);
    const flat = fan ? 1 - .6 * smooth(.86, .95, (i % w) / w) : 1;
    return Math.sqrt(Math.max(0, girth[i] ** 2 - (girth[i] - value) ** 2)) * deep * flat;
  }), w, h, 1, 2);
  // Drawings have a dark line around them, which on a round body would be a band along its side. There the
  // colour is taken from within the line instead.
  const ink = 6;
  // No large disc reaches into the notches of a rough outline, so a cell counts as part of the thickest
  // thing within a few cells of it.
  const part = widest(widest(girth, w, h, 1), w, h, w);
  const { nearest: within } = distances(marks(depth.length, i => depth[i] > Math.max(1, Math.min(ink, part[i] * .58))), w, h);
  const { nearest: closest, distance: outside } = distances(inside, w, h);
  const { nearest: opaque } = distances(marks(depth.length, i => depth[i] > 2.2), w, h);
  // Measured past the outline as well, so the edge of a leg moves with the leg.
  const limbs = limb.map(value => Math.min(1, value / longest));

  const apart = axis === null ? null : limbsApart(limb, inside, depth, w, h, { thickest, cx, cy, axis });

  const cells = 2;
  const columns = Math.floor((w - 1) / cells);
  const rows = Math.floor((h - 1) / cells);
  const unit = 1 / Math.max(w, h);
  const ids = new Int32Array((columns + 1) * (rows + 1)).fill(-1);
  const positions = [];
  const normals = [];
  const uvs = [];
  const skins = [];
  const traits = [];
  const joints = [];
  const index = [];
  const sample = (field, x, y) => field[Math.min(h - 1, Math.max(0, y)) * w + Math.min(w - 1, Math.max(0, x))];
  const vertex = (column, row) => {
    const key = row * (columns + 1) + column;
    if (ids[key] >= 0) return ids[key];
    let x = column * cells;
    let y = row * cells;
    const id = positions.length / 3;
    ids[key] = id;
    const z = sample(inside, x, y) ? sample(raised, x, y) : 0;
    // Around a thick part the two faces meet on the outline itself: cut out of its steep side by the
    // picture instead, the edge would be a row of teeth. A thin feeler would vanish that way.
    const edge = closest[y * w + x];
    const thick = part[edge] > 4;
    if (!z && thick) {
      x = edge % w;
      y = Math.floor(edge / w);
    }
    // There the picture's soft edge must not cut into it either, so whether it is solid is read further in.
    const firm = opaque[y * w + x];
    const [solidX, solidY] = thick && Math.hypot(firm % w - x, Math.floor(firm / w) - y) < 5 ? [firm % w, Math.floor(firm / w)] : [x, y];
    const slopeX = (sample(raised, x + 2, y) - sample(raised, x - 2, y)) / 4;
    const slopeY = (sample(raised, x, y + 2) - sample(raised, x, y - 2)) / 4;
    let reach = sample(limbs, x, y);
    let angle = Math.atan2(cy - y, x - cx);
    let along = x / w;
    const own = apart?.limbs[apart.which[edge]];
    if (own) {
      reach = Math.min(1, limb[y * w + x] / own.longest);
      angle = own.angle;
    }
    if (apart) along = own ? own.claw : 0;
    let skinX = x;
    let skinY = y;
    const at = within[y * w + x];
    const inner = { x: at % w, y: Math.floor(at / w) };
    if (part[y * w + x] > 4 && Math.hypot(inner.x - x, inner.y - y) < ink * 2) ({ x: skinX, y: skinY } = inner);
    for (const side of [1, -1]) {
      const out = relief[side > 0 ? 0 : 1];
      const steep = 1 / Math.hypot(slopeX * out, slopeY * out, 1);
      positions.push((x - w / 2) * unit, (h / 2 - y) * unit, side * z * out * unit);
      normals.push(-slopeX * out * steep, slopeY * out * steep, side * steep);
      uvs.push((solidX - .5) * step / width, (solidY - .5) * step / height);
      skins.push((skinX - .5) * step / width, (skinY - .5) * step / height);
      traits.push(reach, angle, along, side);
      if (apart) joints.push(own ? (own.x - w / 2) * unit : 0, own ? (h / 2 - own.y) * unit : 0, own ? own.free : 0);
    }
    return id;
  };
  // Limbs that move on their own must not be joined across the water between them, nor to the body.
  const parted = (column, row) => {
    let first = null;
    let most = 0;
    let mixed = false;
    for (const [i, j] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
      const at = (row + j) * cells * w + (column + i) * cells;
      const own = apart.which[closest[at]];
      if (first !== null && own !== first) mixed = true;
      first ??= own;
      if (own >= 0) most = Math.max(most, limb[at] / apart.limbs[own].longest);
    }
    return mixed && most > .12;
  };
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      // Most of the grid is clear water, or well within the body.
      const gap = outside[(row * cells + 1) * w + column * cells + 1];
      if (gap > 3) continue;
      let used = gap === 0;
      for (let j = -1; j <= cells + 1 && !used; j++) {
        for (let i = -1; i <= cells + 1 && !used; i++) used = Boolean(sample(inside, column * cells + i, row * cells + j));
      }
      if (!used || apart && parted(column, row)) continue;
      const a = vertex(column, row);
      const b = vertex(column + 1, row);
      const c = vertex(column, row + 1);
      const d = vertex(column + 1, row + 1);
      index.push(a, c, b, b, c, d, a + 1, b + 1, c + 1, b + 1, d + 1, c + 1);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute('skin', new THREE.Float32BufferAttribute(skins, 2));
  geometry.setAttribute('trait', new THREE.Float32BufferAttribute(traits, 4));
  if (apart) geometry.setAttribute('joint', new THREE.Float32BufferAttribute(joints, 3));
  geometry.setIndex(index);
  return {
    geometry, across: w * unit, up: h * unit, thick: thickest * unit, reach: longest * unit,
    core: new THREE.Vector2((cx - w / 2) * unit, (h / 2 - cy) * unit),
    // How far below the middle of the picture its lowest part is.
    foot: (lowest - h / 2) * unit,
  };
}

// trait: x how far out along a limb (0 body, 1 tip), y the way it points, z head to tail, w face or back.
const motionHead = /* glsl */`
  attribute vec4 trait;
  attribute vec2 skin;
  varying vec2 vSkin;
  uniform float uTime;
  uniform float uBeat;
  uniform float uGo;
  uniform float uSeed;
  uniform vec2 uCore;
  uniform float uLift;
  uniform float uSpread;
  uniform float uBend;
  uniform float uFear;
  uniform float uFoot;
  uniform vec2 uLean;
`;

// A walker's cutout shows its back, so it is laid down, the back raised and leaned a little toward the
// front glass, with the legs coming down from it to the sand. A wave of steps runs around the legs.
// uSpread is 0 where the limbs are folded in against a stout body: lifting claws and knees there would pull
// the outline up into horns, so its whole front stays as it lies in the picture.
// uLean is the sine and cosine of that lean, which raises the upper side of the picture. A crab keeps it
// as it is. A long body that turns as it goes is leaned about its length only, toward wherever the eye is.
export const lean = .62;
const walkerGlsl = /* glsl */`
  {
    vSkin = skin;
    float limb = trait.x;
    float phase = uBeat + trait.y * 3. + uSeed;
    vec2 flatPlace = position.xy - uCore;
    float swing = sin(phase) * .13 * uGo * smoothstep(.04, .5, limb) + sin(uTime * .9 + uSeed + trait.y * 2.) * .018 * limb;
    float c = cos(swing);
    float s = sin(swing);
    flatPlace = mat2(c, s, -s, c) * flatPlace;
    float claw = smoothstep(.25, 1., limb) * smoothstep(.55, 1.2, trait.y) * smoothstep(2.6, 1.9, trait.y);
    float step_ = max(0., cos(phase)) * .05 * uGo * smoothstep(.2, 1., limb);
    float breath = sin(uTime * 1.7 + uSeed) * .004;
    float down = smoothstep(.05, .95, limb);
    float bodyHeight = uLift + breath + flatPlace.y * uLean.x;
    float arch = sin(limb * 3.14159) * uLift * mix(.2, .75, uSpread);
    float raise = claw * uSpread * (uLift * 1.1 + sin(uTime * .8 + uSeed * 2.) * .02 + uFear * .12);
    float held = mix(smoothstep(-.2, .45, sin(trait.y)), claw, uSpread);
    float height = mix(bodyHeight, .012, down * (1. - held)) + arch + step_ + raise;
    float thick = position.z * (trait.w > 0. ? 1. : .45);
    transformed = vec3(flatPlace.x, height + thick * uLean.y, -flatPlace.y * uLean.y + thick * uLean.x);
  }
`;
// On a long body the limbs lie beside it rather than around it, and a wave by direction would run along each
// arm and make it ripple. So there every limb swings as one piece about its own joint: joint.xy is where that
// is, joint.z how freely it swings, trait.y its direction and trait.z whether it is a claw.
const jointedGlsl = /* glsl */`
  {
    vSkin = skin;
    float limb = trait.x;
    float phase = uBeat + trait.y * 3. + uSeed;
    float free = joint.z * smoothstep(0., .16, limb);
    float swing = (sin(phase) * .2 * uGo + sin(uTime * .9 + uSeed + trait.y * 2.) * .03) * free;
    float c = cos(swing);
    float s = sin(swing);
    vec2 flatPlace = joint.xy + mat2(c, s, -s, c) * (position.xy - joint.xy) - uCore;
    float breath = sin(uTime * 1.7 + uSeed) * .004;
    float bodyHeight = uLift + breath + flatPlace.y * uLean.x;
    float down = smoothstep(.05, .95, limb) * (1. - .45 * trait.z);
    float arch = sin(limb * 3.14159) * uLift * .4;
    float height = mix(bodyHeight, .012, down) + arch + max(0., cos(phase)) * .035 * uGo * free + trait.z * limb * uFear * .12;
    float thick = position.z * (trait.w > 0. ? 1. : .45);
    transformed = vec3(flatPlace.x, height + thick * uLean.y, -flatPlace.y * uLean.y + thick * uLean.x);
  }
`;
// How far a standing walker's face and its back stand out. Equally round on both sides, the body is a
// ball, and seen from a little above, the face drawn over the top of that ball reads as the shell.
const standingRelief = [.38, 1.3];

// A walker photographed standing, from the front or the side, stands in the tank as it does in its picture:
// upright on the sand, its face toward the glass and its shell behind it. The picture shows nothing of that
// shell, so the far side of the body takes the picture's colours without its features. Each leg swings about its own joint in the
// plane of the picture and lifts as it comes forward, which is how a crab seen from the front walks. The
// near and the far face of a leg part a little, so that from the side there are legs behind legs.
// One photographed from the side shows the same on its far side, and has no shell to paint there.
const standingGlsl = sideOn => /* glsl */`
  {
    vSkin = skin;
    float limb = trait.x;
    ${sideOn ? '' : 'vShell = step(trait.w, 0.) * (1. - smoothstep(.02, .3, limb));'}
    float phase = uBeat + trait.y * 3. + uSeed;
    float free = joint.z * smoothstep(0., .16, limb);
    float swing = (sin(phase) * .16 * uGo + sin(uTime * .9 + uSeed + trait.y * 2.) * .02) * free;
    float c = cos(swing);
    float s = sin(swing);
    vec2 flatPlace = joint.xy + mat2(c, s, -s, c) * (position.xy - joint.xy);
    float lift = max(0., cos(phase)) * .03 * uGo * free;
    float body = 1. - smoothstep(.1, .8, limb);
    float rise = (sin(uTime * 1.7 + uSeed) * .004 + abs(sin(uBeat * .5)) * .008 * uGo + uFear * .04) * body;
    transformed = vec3(flatPlace.x, flatPlace.y + uFoot + lift + rise, position.z + trait.w * smoothstep(.1, .7, limb) * ${sideOn ? '.05' : '.03'});
  }
`;
const walkerNormal = /* glsl */`
  objectNormal = vec3(normal.x, normal.z * uLean.y + normal.y * uLean.x, normal.z * uLean.x - normal.y * uLean.y);
`;

// A swimmer seen from the side keeps the plane of its cutout. A wave runs back along it, its swimming legs
// beat under it and its feelers trail, all the stronger the faster it goes. The near and the far face of
// each limb part, which gives it a pair of every one.
const swimmerGlsl = /* glsl */`
  {
    vSkin = skin;
    float limb = trait.x;
    transformed.z += trait.w * smoothstep(.03, .6, limb) * .055;
    float along = trait.z;
    float tail = along * along;
    float wave = sin(uBeat * .55 - along * 5. + uSeed);
    transformed.z += wave * tail * (.018 + .05 * uGo);
    transformed.y += sin(uBeat * .4 - along * 3. + uSeed) * tail * .022 * (.4 + uGo) + uFear * tail * .09;
    float below = smoothstep(.02, -.1, position.y - uCore.y) * limb;
    float paddle = sin(uBeat * 1.6 + position.x * 34.);
    transformed.x += paddle * below * .03 * (.35 + uGo);
    transformed.z += cos(uBeat * 1.6 + position.x * 34.) * below * .022 * (.35 + uGo) * trait.w;
    float feeler = limb * limb * smoothstep(.55, .1, along);
    transformed.z += sin(uTime * 1.3 + uSeed + limb * 3.) * feeler * .1;
    transformed.y += sin(uTime * .9 + uSeed * 1.7 + limb * 4.) * feeler * .05;
    float turn = (along - .4) * uBend;
    transformed.z += turn * (along - .4) * .5;
  }
`;

// A swimmer seen from above lies flat in the water, its back (the picture's near side) up. Its tail dips and
// beats up and down, its legs reach down at both sides, and it bends sideways into a turn.
const aboveGlsl = /* glsl */`
  {
    vSkin = skin;
    float limb = trait.x;
    float along = trait.z;
    float tail = along * along;
    float beside = position.y - uCore.y;
    float legs = smoothstep(.04, .5, limb) * smoothstep(.12, .4, along) * smoothstep(.96, .8, along);
    float feeler = limb * limb * (1. - smoothstep(.12, .4, along));
    float stroke = sin(uBeat * 1.3 + position.x * 30. + step(0., beside) * 1.6);
    transformed.z += sin(legs * 3.14159) * .012 - legs * .085;
    transformed.x += stroke * legs * .028 * (.3 + uGo);
    transformed.y -= beside * legs * .22;
    transformed.z += sin(uTime * 1.2 + uSeed + limb * 3. + step(0., beside) * 1.3) * feeler * .05 + feeler * .035;
    transformed.z += sin(uBeat * .55 - along * 5. + uSeed) * tail * (.012 + .03 * uGo) - tail * along * (.05 + uFear * .12);
    transformed.y -= (along - .4) * (along - .4) * uBend * .5 * sign(along - .4);
  }
`;

// The picture turned by `turn`, and after that mirrored left to right if `mirrored` says so.
function turned(picture, turn, mirrored, crisp) {
  if (!mirrored && Math.abs(Math.sin(turn)) < .03 && Math.cos(turn) > 0) return picture;
  const { pixels, width, height } = picture;
  const from = document.createElement('canvas');
  Object.assign(from, { width, height });
  from.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(pixels), width, height), 0, 0);
  const to = document.createElement('canvas');
  to.width = Math.ceil(Math.abs(width * Math.cos(turn)) + Math.abs(height * Math.sin(turn)));
  to.height = Math.ceil(Math.abs(width * Math.sin(turn)) + Math.abs(height * Math.cos(turn)));
  const context = to.getContext('2d');
  context.imageSmoothingEnabled = !crisp;
  context.translate(to.width / 2, to.height / 2);
  if (mirrored) context.scale(-1, 1);
  context.rotate(turn);
  context.drawImage(from, -width / 2, -height / 2);
  return readPixels(to);
}

const poseOf = ({ pixels, width, height }) => readPose((x, y) => pixels[(y * width + x) * 4 + 3] >= solid, width, height);

// A picture taken from above is turned until the body lies level with its head to the left. `headKnown`
// says that its owner has set which end that is, and that it has been turned to the left already.
function level(picture, headKnown, crisp, pose = poseOf(picture)) {
  if (!pose.fromAbove) return { picture, above: false };
  return { picture: turned(picture, -pose.angle + (!headKnown && pose.headAhead ? Math.PI : 0), false, crisp), above: true };
}

// A crayfish has a long body, with limbs to both sides of it when its back is seen. A crab has a broad one.
// Either may have been photographed standing instead, and is then as deep as it is wide. `picture` is the
// one to build it from, turned where the way it goes asks for that.
function walkerForm(picture, crisp) {
  const { pixels, width, height } = picture;
  const filled = (x, y) => pixels[(y * width + x) * 4 + 3] >= solid;
  // Its body lies across the picture, and each leg gets a joint of its own. The picture is of its face,
  // which stands out little; the shell behind the face is the deep part of it.
  if (readStance(filled, width, height).standing) return { picture, standing: true, shape: { round: .9, axis: 0, relief: standingRelief } };
  const pose = poseOf(picture);
  if (pose.long <= 3.4) return { picture, shape: { round: .78, axis: null } };
  // Seen from above, a long body is laid level with its head to the left, and crawls the way its head points.
  if (pose.fromAbove) return { picture: level(picture, false, crisp, pose).picture, crawling: true, shape: { round: 1, axis: 0 } };
  // With its legs all to one side of it, it was seen from the side: it stands on them as it does in its
  // picture, turned until they are under it and its head is to the left, and walks the way its head points.
  // Its body is straight and several times as long as it is deep, which a crab's never is, though the thick
  // arms of one may be counted to its body and make that long.
  if (pose.balance < .35 && pose.bent < .22 && pose.long > 5) {
    const over = pose.beside < 0;
    const headRight = pose.headAhead !== over;
    return { picture: turned(picture, -pose.angle + (over ? Math.PI : 0), headRight, crisp), standing: true, sideOn: true, shape: { round: .86, axis: 0 } };
  }
  return { picture, shape: { round: 1, axis: null } };
}

// The colour of the shell behind a standing walker's face, which its picture does not show: the picture's
// own colour all in all, a little darker, as a back is beside a belly.
function shellColour({ pixels }) {
  const sum = [0, 0, 0];
  let count = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i + 3] < 200) continue;
    count++;
    for (let channel = 0; channel < 3; channel++) sum[channel] += pixels[i + channel];
  }
  return new THREE.Color().setRGB(...sum.map(value => value / Math.max(1, count) / 255 * .88), THREE.SRGBColorSpace);
}

// Draws one specimen. `swimmer` chooses how it moves, `crisp` keeps a pixel drawing's pixels.
export async function makeCreature(source, { swimmer, crisp, headKnown = false }) {
  const image = new Image();
  image.src = source;
  await image.decode();
  const original = readPixels(image);
  const walker = swimmer ? null : walkerForm(original, crisp);
  const { picture, above } = swimmer ? level(original, headKnown, crisp) : { picture: walker.picture, above: false };
  const standing = Boolean(walker?.standing);
  const sideOn = Boolean(walker?.sideOn);
  const crawling = Boolean(walker?.crawling);
  // Only one that faces the eye has a shell behind its face.
  const shelled = standing && !sideOn;
  const shape = shapeFromCutout(picture, walker?.shape ?? { round: above ? 1 : .86, fan: true });
  const jointed = Boolean(shape.geometry.attributes.joint);
  const map = cutoutTexture(picture, crisp);
  const uniforms = {
    uBeat: { value: 0 }, uGo: { value: 0 }, uSeed: { value: Math.random() * 6.283 }, uCore: { value: shape.core },
    uLift: { value: Math.max(.05, shape.thick * .86) }, uSpread: { value: Math.min(1, Math.max(0, (shape.reach / shape.thick - .9) / .6)) }, uBend: { value: 0 }, uFear: { value: 0 }, uChosen: { value: 0 }, uThere: { value: 1 },
    // Its lowest part goes a little into the sand, so that it stands on it and not over it.
    uFoot: { value: shape.foot - .004 },
    uLean: { value: new THREE.Vector2(Math.sin(lean), Math.cos(lean)) },
    ...(shelled && { uShell: { value: shellColour(picture) } }),
  };
  const look = { head: (jointed ? 'attribute vec3 joint;' : '') + (shelled ? 'varying float vShell;' : '') + motionHead.replace('uniform float uTime;', ''), vertex: above ? aboveGlsl : swimmer ? swimmerGlsl : standing ? standingGlsl(sideOn) : jointed ? jointedGlsl : walkerGlsl, normal: swimmer || standing ? '' : walkerNormal };
  const material = underwater(new THREE.MeshStandardMaterial({
    map, alphaTest: .42, alphaToCoverage: true, roughness: .4, metalness: 0,
    ...((swimmer || standing) && { side: THREE.DoubleSide }),
  }), {
    ...look, uniforms, nearness: .5,
    fragmentHead: 'uniform float uChosen; uniform float uThere; varying vec2 vSkin;' + (shelled ? 'uniform vec3 uShell; varying float vShell;' : ''),
    // In the way of the view, it thins out pixel by pixel, which needs no sorting as see-through skin would.
    albedo: (shelled ? 'diffuseColor.rgb = mix(texture2D(map, vSkin).rgb, uShell, vShell);' : 'diffuseColor.rgb = texture2D(map, vSkin).rgb;') + '\nif (uThere < .99 && fract(52.98 * fract(dot(gl_FragCoord.xy, vec2(.0671, .00584)))) > uThere) discard;',
    // Photographs are already lit; a little of their own light keeps the colours a specimen is known by.
    // There is less of it underneath, so that light and shade show how round a body is.
    glow: `outgoingLight *= mix(.62, 1.08, smoothstep(-.7, .6, facing.y));
      outgoingLight += diffuseColor.rgb * mix(.06, .24, smoothstep(-.8, .5, facing.y));
      float rim = pow(1. - abs(dot(normal, normalize(vViewPosition))), 2.5);
      // By night they go dark with the water and take some of the colour of its moonlight, as they do of the
      // glow of a low sun, but less than the scenery does. One brought close, or pointed at, is shown in its own colours.
      outgoingLight += diffuseColor.rgb * uNight * (.14 + uChosen * .52) * smoothstep(-.9, .5, facing.y);
      outgoingLight *= mix(vec3(1.), mix(vec3(1.), uMoon, .5) * .78, uNight * (1. - uChosen));
      outgoingLight *= mix(vec3(1.), uCast, .6 * (1. - uChosen));
      outgoingLight += uTop * rim * (.12 + uChosen * .4) * smoothstep(-.35, .25, facing.y);`,
  });
  const shadow = new THREE.MeshDepthMaterial({ map, alphaTest: .42, side: THREE.DoubleSide });
  shadow.customProgramCacheKey = () => 'creature-shadow-' + swimmer + above + jointed + standing + sideOn;
  shadow.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms, { uTime: shared.uTime });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n' + (jointed ? 'attribute vec3 joint;' : '') + (shelled ? 'varying float vShell;' : '') + motionHead)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + look.vertex);
  };
  const mesh = new THREE.Mesh(shape.geometry, material);
  mesh.customDepthMaterial = shadow;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  return {
    mesh, uniforms, above, standing, sideOn, crawling, across: shape.across, up: shape.up, thick: shape.thick,
    // As wide as it is tall in the picture it came from, by which its size in the tank goes.
    aspect: original.width / original.height,
    dispose() {
      shape.geometry.dispose();
      map.dispose();
      material.dispose();
      shadow.dispose();
    },
  };
}
