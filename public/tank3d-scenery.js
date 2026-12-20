// The ground and what grows and lies on it, for each of the three habitats. Every shape is worked
// out here from numbers, so there is no model file to load and none whose rights are in question.
import * as THREE from './assets/three-0.187.0/three.min.js';
import { seeded, underwater } from './tank3d-water.js?v=311354a254f5';

// --- noise in the round --------------------------------------------------------------------------
function hash(x, y, z) {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function noise3(x, y, z) {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const z0 = Math.floor(z);
  const ease = t => t * t * (3 - 2 * t);
  const fx = ease(x - x0);
  const fy = ease(y - y0);
  const fz = ease(z - z0);
  let sum = 0;
  for (let k = 0; k < 2; k++) {
    for (let j = 0; j < 2; j++) {
      for (let i = 0; i < 2; i++) {
        sum += hash(x0 + i, y0 + j, z0 + k) * (i ? fx : 1 - fx) * (j ? fy : 1 - fy) * (k ? fz : 1 - fz);
      }
    }
  }
  return sum * 2 - 1;
}

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const smooth = (from, to, value) => {
  const t = clamp((value - from) / (to - from), 0, 1);
  return t * t * (3 - 2 * t);
};

// The middle, where the specimens walk, is nearly level; the ground climbs toward the sides, and slowly
// toward the back, so that what stands far off is seen over what stands nearer.
export function groundHeight(x, z) {
  const rolling = noise3(x * .22, 3.7, z * .26) * .34 + noise3(x * .6, 9.1, z * .7) * .09;
  const bank = smooth(3.8, 9.5, Math.abs(x)) * .85 + smooth(3.5, 13, -z) * .4 + smooth(11, 27, -z) * .7;
  const calm = smooth(1.5, 6, Math.hypot(x * .8, z));
  return rolling * (.3 + calm * .9) + bank * (.8 + noise3(x * .35, 1.3, z * .35) * .6) - .1;
}

// --- shapes --------------------------------------------------------------------------------------
function joined(parts) {
  const total = parts.reduce((sum, part) => sum + part.getAttribute('position').count, 0);
  const names = ['position', 'normal', 'uv', 'color'].filter(name => parts.every(part => part.getAttribute(name)));
  const geometry = new THREE.BufferGeometry();
  for (const name of names) {
    const size = parts[0].getAttribute(name).itemSize;
    const data = new Float32Array(total * size);
    let offset = 0;
    for (const part of parts) {
      data.set(part.getAttribute(name).array, offset);
      offset += part.getAttribute(name).array.length;
    }
    geometry.setAttribute(name, new THREE.BufferAttribute(data, size));
  }
  const index = [];
  let first = 0;
  for (const part of parts) {
    const { count } = part.getAttribute('position');
    const own = part.index ? part.index.array : Array.from({ length: count }, (_, i) => i);
    for (const i of own) index.push(i + first);
    first += count;
    part.dispose();
  }
  geometry.setIndex(index);
  return geometry;
}

// A ball pushed in and out by `radius(direction)`, with the normals worked out from the same rule so
// that no seam shows.
function lump(radius, detail = 14) {
  const geometry = new THREE.IcosahedronGeometry(1, detail);
  const position = geometry.getAttribute('position');
  const normal = geometry.getAttribute('normal');
  const direction = new THREE.Vector3();
  const [a, b, u, v, p] = Array.from({ length: 5 }, () => new THREE.Vector3());
  const place = (target, from) => target.copy(from).normalize().multiply(radius(target));
  for (let i = 0; i < position.count; i++) {
    direction.fromBufferAttribute(position, i).normalize();
    u.set(direction.y, direction.z, -direction.x).cross(direction).normalize();
    v.crossVectors(direction, u);
    place(p, direction);
    place(a, u.multiplyScalar(.03).add(direction));
    place(b, v.multiplyScalar(.03).add(direction));
    position.setXYZ(i, p.x, p.y, p.z);
    a.sub(p).cross(b.sub(p)).normalize();
    if (a.dot(direction) < 0) a.negate();
    normal.setXYZ(i, a.x, a.y, a.z);
  }
  return geometry;
}

// `detail` is how finely it is cut; one seen from far off needs less.
function rockShape(seed, { squash = .72, rough = 1, detail } = {}) {
  const scale = new THREE.Vector3(1, squash, .86);
  const result = new THREE.Vector3();
  return lump(direction => {
    const { x, y, z } = direction;
    // Flat faces cut by a few planes, then worn by noise, read as stone rather than clay.
    let reach = 1.12;
    for (let i = 0; i < 9; i++) {
      const angle = hash(seed, i, 1) * 6.283;
      const lift = hash(seed, i, 2) * 1.7 - .7;
      const flat = Math.sqrt(Math.max(0, 1 - Math.min(1, lift * lift)));
      const facing = x * Math.cos(angle) * flat + y * lift + z * Math.sin(angle) * flat;
      if (facing > .05) reach = Math.min(reach, (.74 + hash(seed, i, 3) * .3) / facing);
    }
    const worn = 1 + rough * (noise3(x * 2 + seed, y * 2, z * 2) * .1 + noise3(x * 5, y * 5 + seed, z * 5) * .05 + noise3(x * 11, y * 11, z * 11 + seed) * .02);
    return result.copy(scale).multiplyScalar((reach * .75 + .25) * worn);
  }, detail ?? 15);
}

function tube(points, radii, sides = 7) {
  const curve = new THREE.CatmullRomCurve3(points);
  const steps = Math.max(4, (points.length - 1) * 5);
  const geometry = new THREE.TubeGeometry(curve, steps, 1, sides, false);
  const position = geometry.getAttribute('position');
  const centre = new THREE.Vector3();
  const p = new THREE.Vector3();
  for (let i = 0; i <= steps; i++) {
    curve.getPointAt(i / steps, centre);
    const at = i / steps * (radii.length - 1);
    const low = Math.floor(at);
    const radius = radii[low] + ((radii[low + 1] ?? radii[low]) - radii[low]) * (at - low);
    for (let j = 0; j <= sides; j++) {
      const n = i * (sides + 1) + j;
      p.fromBufferAttribute(position, n).sub(centre).multiplyScalar(radius).add(centre);
      position.setXYZ(n, p.x, p.y, p.z);
    }
  }
  return geometry;
}

function painted(geometry, colour) {
  const position = geometry.getAttribute('position');
  const colours = new Float32Array(position.count * 3);
  const result = new THREE.Color();
  for (let i = 0; i < position.count; i++) {
    colour(result, position.getX(i), position.getY(i), position.getZ(i), i);
    result.toArray(colours, i * 3);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  return geometry;
}

// A ribbon leaf one unit tall, folded a little along its middle, `curl` leaning it over at the tip.
function ribbon({ width = .06, curl = .25, steps = 12, wave = 0, shape = t => Math.sin(Math.PI * Math.min(1, t * .92 + .08)) ** .6 }) {
  const places = [];
  const normals = [];
  const uvs = [];
  const index = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const half = width * shape(t);
    const lean = curl * t * t;
    const ruffle = Math.sin(t * 19) * wave;
    for (const side of [-1, 0, 1]) {
      places.push(side * half, t, lean + (side ? half * .35 : 0) + side * ruffle);
      normals.push(side * .35, -curl * t * .8, 1);
      uvs.push(side * .5 + .5, t);
    }
    if (i < steps) {
      const at = i * 3;
      index.push(at, at + 1, at + 3, at + 1, at + 4, at + 3, at + 1, at + 2, at + 4, at + 2, at + 5, at + 4);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(places, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(index);
  return geometry;
}

// --- surfaces ------------------------------------------------------------------------------------
const grainGlsl = /* glsl */`
  vec4 grainAt(vec3 place, vec3 up, float size) {
    vec3 weight = pow(abs(up), vec3(4.));
    weight /= weight.x + weight.y + weight.z;
    return texture2D(uWaterMap, place.zy * size) * weight.x
      + texture2D(uWaterMap, place.xz * size) * weight.y
      + texture2D(uWaterMap, place.xy * size) * weight.z;
  }
`;

function stoneSurface({ moss = '#5d7a3a', amount = .5 } = {}) {
  return underwater(new THREE.MeshStandardMaterial({ roughness: .92, metalness: 0 }), {
    fragmentHead: grainGlsl + 'uniform vec3 uMoss; uniform float uMossAmount;',
    uniforms: { uMoss: { value: new THREE.Color(moss) }, uMossAmount: { value: amount } },
    albedo: `
      vec3 stoneUp = normalize(inverseTransformDirection(normalize(vNormal), viewMatrix));
      vec4 coarse = grainAt(vPlace, stoneUp, .33);
      vec4 close = grainAt(vPlace, stoneUp, 1.7);
      diffuseColor.rgb *= .5 + coarse.r * .62 + (close.g - .5) * .55;
      diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.18, 1.02, .82), smoothstep(.45, .7, coarse.g));
      float growth = smoothstep(.25, .85, stoneUp.y + (coarse.g - .5) * 1.5 + (close.r - .5) * .6) * uMossAmount;
      diffuseColor.rgb = mix(diffuseColor.rgb, uMoss * (.45 + close.g * .9), growth);`,
    bump: 'return grainAt(place, up, .8).g * .16 + grainAt(place, up, 2.3).g * .035;',
  });
}

const swayHead = /* glsl */`
  uniform float uSway;
  varying float vHeight;
  vec3 drift(vec3 root, float t) {
    float slow = sin(uTime * .7 + root.x * .55 + root.z * .4);
    float quick = sin(uTime * 1.5 + root.x * 1.7 + root.z * 1.3 - t * 3.2);
    return vec3(slow * .7 + quick * .3, 0., cos(uTime * .6 + root.x * .8 - root.z * .6) * .5 + quick * .18) * t * t * uSway;
  }
`;

// Leaves bend with the swell. Light comes through them, so the side away from the sun glows as well.
function leafSurface({ sway = .22, colour = '#ffffff', glow = .35 } = {}) {
  return underwater(new THREE.MeshStandardMaterial({ roughness: .62, side: THREE.DoubleSide, color: colour }), {
    head: swayHead,
    uniforms: { uSway: { value: sway } },
    vertex: `
      vec3 root = (modelMatrix * vec4(0., 0., 0., 1.)).xyz;
      float tall = 1.;
      #ifdef USE_INSTANCING
        root = (modelMatrix * instanceMatrix * vec4(0., 0., 0., 1.)).xyz;
        tall = length(instanceMatrix[1].xyz);
      #endif
      vHeight = position.y;
      transformed += drift(root, position.y) * min(1.6, 1. / max(.4, tall) + .35);`,
    fragmentHead: 'varying float vHeight;',
    albedo: 'diffuseColor.rgb *= mix(.42, 1.12, smoothstep(0., .75, vHeight));',
    glow: `outgoingLight += diffuseColor.rgb * uSunColour * ${glow.toFixed(2)} * smoothstep(.1, 1., vHeight);`,
  });
}

function coralSurface({ colour, bumpy = .05, size = 2.2, glow = .16 }) {
  return underwater(new THREE.MeshStandardMaterial({ roughness: .78, color: colour, side: THREE.DoubleSide }), {
    fragmentHead: grainGlsl,
    albedo: `
      vec4 polyps = grainAt(vPlace, normalize(inverseTransformDirection(normalize(vNormal), viewMatrix)), ${size.toFixed(2)});
      diffuseColor.rgb *= .62 + polyps.g * .8;`,
    bump: `return grainAt(place, up, ${size.toFixed(2)}).g * ${bumpy.toFixed(3)};`,
    glow: `outgoingLight += diffuseColor.rgb * ${glow.toFixed(2)};`,
  });
}

// --- the scene -----------------------------------------------------------------------------------
function ground({ pale, dark, ripples, speckle }) {
  // It reaches well past where the eye can go, so that its edge is never seen.
  const geometry = new THREE.PlaneGeometry(76, 62, 200, 164).rotateX(-Math.PI / 2).translate(0, 0, -14);
  const position = geometry.getAttribute('position');
  for (let i = 0; i < position.count; i++) position.setY(i, groundHeight(position.getX(i), position.getZ(i)));
  geometry.computeVertexNormals();
  const material = underwater(new THREE.MeshStandardMaterial({ roughness: .96, color: '#ffffff' }), {
    fragmentHead: 'uniform vec3 uPale; uniform vec3 uDark; uniform float uRipples; uniform float uSpeckle;',
    uniforms: {
      uPale: { value: new THREE.Color(pale) }, uDark: { value: new THREE.Color(dark) },
      uRipples: { value: ripples }, uSpeckle: { value: speckle },
    },
    albedo: `
      vec4 patches = texture2D(uWaterMap, vPlace.xz * .07);
      vec4 grains = texture2D(uWaterMap, vPlace.xz * 1.3);
      vec4 stones = texture2D(uWaterMap, vPlace.xz * .47 + .4);
      float tone = smoothstep(.3, .72, patches.r + (grains.g - .5) * .35);
      diffuseColor.rgb = mix(uDark, uPale, tone) * (.86 + grains.b * .26);
      diffuseColor.rgb *= 1. - uSpeckle * smoothstep(.6, .74, stones.g) * .3;
      diffuseColor.rgb += uSpeckle * smoothstep(.55, .9, grains.b * .6 + stones.g * .5) * .07;`,
    bump: `
      vec4 wander = texture2D(uWaterMap, place.xz * .09);
      float ridges = sin(place.z * 7.5 + place.x * 1.6 + wander.r * 15.);
      return ridges * .02 * uRipples * smoothstep(.35, .6, wander.g)
        + texture2D(uWaterMap, place.xz * .5).g * .07 + texture2D(uWaterMap, place.xz * 1.9).g * .012;`,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.receiveShadow = true;
  return mesh;
}

export function buildHabitat(habitat, { light = false } = {}) {
  const random = seeded({ freshwater: 11, brackish: 23, marine: 47 }[habitat]);
  const between = (min, max) => min + (max - min) * random();
  const group = new THREE.Group();
  // What a walking specimen has to go around, as circles on the ground.
  const obstacles = [];
  // What the specimens keep near, as circles on the ground too: the stones, and the stands of weed with how
  // tall each is.
  const stones = [];
  const weeds = [];
  const matrix = new THREE.Matrix4();
  const spin = new THREE.Quaternion();
  const turn = new THREE.Euler();
  const place = new THREE.Vector3();
  const size = new THREE.Vector3();
  const tint = new THREE.Color();

  // `items`: [x, z, scale, options]. They sit on the ground, sunk by `sunk` of their size.
  function scatter(geometry, material, items, { sunk = 0, colour, cast = true } = {}) {
    const mesh = new THREE.InstancedMesh(geometry, material, items.length);
    items.forEach(([x, z, scale, { yaw = random() * 6.283, lean = 0, roll = 0, tall = 1, y = 0 } = {}], i) => {
      place.set(x, groundHeight(x, z) - sunk * scale + y, z);
      spin.setFromEuler(turn.set(lean, yaw, roll));
      size.set(scale, scale * tall, scale);
      mesh.setMatrixAt(i, matrix.compose(place, spin, size));
      if (colour) mesh.setColorAt(i, colour(tint, i));
    });
    mesh.castShadow = cast;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    group.add(mesh);
    return mesh;
  }

  // `top` is how high a rock reaches, for what swims to go over it. `distant` ones stand far back, where a
  // device with little to spare gets a plainer shape.
  function rocks(items, colours, surfaceOptions, { distant = false } = {}) {
    const material = stoneSurface(surfaceOptions);
    const shapes = [3, 8, 14, 21].map(seed => rockShape(seed, { squash: .62 + hash(seed, 5, 5) * .3, ...(distant && light && { detail: 7 }) }));
    shapes.forEach((shape, kind) => {
      const own = items.filter((_, i) => i % shapes.length === kind);
      if (own.length) {
        scatter(shape, material, own, { sunk: .22, colour: (c, i) => c.set(colours[i % colours.length]).offsetHSL(0, 0, between(-.04, .04)) });
      }
    });
    for (const [x, z, scale] of items) {
      if (scale <= .28) continue;
      obstacles.push({ x, z, radius: scale * 1.02, top: groundHeight(x, z) + scale * .75 });
      stones.push({ x, z, radius: scale * 1.02 });
    }
  }

  // `back` ones lie further in, where the eye can go, and are larger for the wider ground they lie on.
  function pebbles(count, colours, largest = .13, { back = false } = {}) {
    const items = Array.from({ length: light ? Math.round(count * .55) : count }, () => {
      const x = back ? between(-17, 17) : between(-9, 9);
      return [x, back ? between(-23, -7) : between(-7, 6), .025 + random() ** 3 * largest, { tall: between(.5, .85) }];
    });
    scatter(new THREE.IcosahedronGeometry(1, 2), underwater(new THREE.MeshStandardMaterial({ roughness: .7 })), items,
      { sunk: .2, colour: c => c.set(colours[Math.floor(random() * colours.length)]).offsetHSL(0, 0, between(-.06, .06)) });
  }

  // A stand of leaves around a point, taller in the middle.
  function stand(x, z, count, spread, height) {
    weeds.push({ x, z, radius: spread, height });
    return Array.from({ length: light ? Math.ceil(count * .7) : count }, () => {
      const angle = random() * 6.283;
      const away = Math.sqrt(random());
      const tall = between(height * .55, height) * (1.1 - away * .45);
      return [x + Math.cos(angle) * away * spread, z + Math.sin(angle) * away * spread * .7, 1,
        { tall, lean: Math.sin(angle) * away * .22, roll: -Math.cos(angle) * away * .22 }];
    });
  }

  function leaves(shape, items, colours, options) {
    return scatter(ribbon(shape), leafSurface(options), items,
      { colour: c => c.set(colours[Math.floor(random() * colours.length)]).offsetHSL(between(-.015, .015), 0, between(-.05, .05)) });
  }

  // A stem ringed with whorls of fine leaves.
  function feathery(items, colours, { whorls = 20, needles = 9, reach = .13 } = {}) {
    const parts = [tube([new THREE.Vector3(0, 0, 0), new THREE.Vector3(.01, .5, 0), new THREE.Vector3(0, 1, .01)], [.012, .006], 4)];
    for (let i = 1; i <= whorls; i++) {
      const t = i / whorls;
      for (let j = 0; j < needles; j++) {
        const leaf = ribbon({ width: .009, curl: .25, steps: 2, shape: s => 1 - s * .7 });
        leaf.scale(1, reach * (1.15 - t * .65), reach);
        leaf.rotateX(1.05 - t * .55).rotateY(j / needles * 6.283 + i * .4).translate(0, t, 0);
        parts.push(leaf);
      }
    }
    return scatter(joined(parts), leafSurface({ sway: .2, glow: .28 }), items,
      { colour: c => c.set(colours[Math.floor(random() * colours.length)]).offsetHSL(0, 0, between(-.05, .05)) });
  }

  function driftwood(x, z, yaw, scale) {
    const limb = (points, radii) => tube(points.map(p => new THREE.Vector3(...p)), radii, 10);
    const wood = joined([
      limb([[-1.9, .1, .1], [-.9, .42, 0], [.1, .5, .12], [1.1, .95, -.05], [1.9, 1.5, .1]], [.3, .27, .22, .13, .04]),
      limb([[-.3, .45, .05], [.1, .9, .4], [.15, 1.45, .75], [.5, 1.9, .9]], [.17, .12, .07, .02]),
      limb([[.6, .7, 0], [1.1, .6, -.5], [1.7, .75, -.9]], [.13, .09, .02]),
      limb([[-1.2, .32, 0], [-1.5, .7, -.4], [-1.45, 1.15, -.7]], [.14, .09, .02]),
    ]);
    const position = wood.getAttribute('position');
    const normal = wood.getAttribute('normal');
    for (let i = 0; i < position.count; i++) {
      const push = noise3(position.getX(i) * 2.5, position.getY(i) * 6, position.getZ(i) * 6) * .045;
      position.setXYZ(i, position.getX(i) + normal.getX(i) * push, position.getY(i) + normal.getY(i) * push, position.getZ(i) + normal.getZ(i) * push);
    }
    const mesh = new THREE.Mesh(wood, stoneSurface({ moss: '#58702f', amount: .55 }));
    mesh.material.color.set('#7b5334');
    mesh.position.set(x, groundHeight(x, z) - .12 * scale, z);
    mesh.rotation.y = yaw;
    mesh.scale.setScalar(scale);
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
    for (const along of [-1.4, -.5, .4]) {
      obstacles.push({ x: x + Math.cos(yaw) * along * scale, z: z - Math.sin(yaw) * along * scale, radius: .5 * scale });
    }
  }

  function single(geometry, material, x, z, scale, { yaw = 0, y = 0, lean = 0, blocks = .5, top } = {}) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, groundHeight(x, z) + y, z);
    mesh.rotation.set(lean, yaw, 0);
    mesh.scale.setScalar(scale);
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
    if (blocks) obstacles.push({ x, z, radius: blocks * scale, top });
    return mesh;
  }

  const springs = [];
  if (habitat === 'freshwater') freshwater();
  else if (habitat === 'brackish') brackish();
  else marine();
  return { group, obstacles, stones, weeds, springs: springs.map(([x, z]) => [x, groundHeight(x, z) + .05, z]) };

  // A clear stream-fed pond: rounded grey stones, sunken wood, eelgrass, hornwort and lily pads overhead.
  function freshwater() {
    group.add(ground({ pale: '#e6d2aa', dark: '#b39b75', ripples: .35, speckle: 1 }));
    rocks([[-5.1, -2.2, 1.25], [-6.6, -.9, .8], [-4.1, -1.2, .48], [5.6, -2.8, 1.35], [4.5, -1.6, .6], [6.9, -1.3, .9], [-1.6, -6.6, 1.1],
      [2.4, -7.4, 1.5], [-8.6, -5.2, 2.1], [8.9, -5.6, 2.3], [-3.2, -3.4, .4], [3.6, -3.9, .5], [-4.6, 1.5, .32], [4.9, 1.8, .34], [.4, -5.2, .42]],
    ['#8b8d88', '#777c7c', '#9a9384', '#6d7473'], { moss: '#5f7d35', amount: .6 });
    driftwood(-2.9, -3.1, .35, 1.1);
    pebbles(420, ['#a89a82', '#7f7a70', '#c9b99a', '#8c6f55', '#5f6462', '#b98f62']);
    leaves({ width: .045, curl: .5 }, [
      ...stand(-6.2, -2.9, 46, 1.15, 3.4), ...stand(6.4, -3.6, 52, 1.3, 3.8), ...stand(1.1, -6.4, 34, 1.2, 3),
      ...stand(-9, -3.2, 26, 1.3, 3.6), ...stand(9.4, -3, 26, 1.2, 3.4)], ['#5f9b35', '#78b340', '#4b8534', '#93bd4e'], { sway: .42 });
    feathery([...stand(-4.2, -2.4, 9, .7, 2), ...stand(4.5, -2.6, 10, .75, 2.3), ...stand(-.4, -5.6, 8, .8, 1.7), ...stand(7.6, -.8, 6, .6, 1.5), ...stand(-7.5, .3, 6, .6, 1.3)],
      ['#3f7f35', '#58963a', '#6fa63f']);
    leaves({ width: .05, curl: .75, steps: 6 }, [...stand(-3.5, -.9, 22, .6, .55), ...stand(3.7, -.9, 24, .7, .6), ...stand(-5.4, .8, 18, .6, .5), ...stand(5.8, .6, 18, .6, .5), ...stand(1.4, -4.2, 18, .7, .5)],
      ['#7cb83f', '#93c94f', '#62a23a'], { sway: .14 });
    lilies([[-5.4, -3.6, .95], [-4.1, -4.8, .75], [-6.9, -4.6, 1.1], [5.2, -4.4, 1], [6.8, -5.4, .8], [4, -6, .85], [-2.4, -6.4, .7], [8, -3.4, 1.05]]);
    springs.push([-3.6, -2.2], [4.9, -1], [.9, -4.6]);
    // Further back the pond keeps on, for the specimens to wander into and the eye to follow: boulders and
    // beds of eelgrass, each row paler in the water than the one before it.
    rocks([[-12.5, -10.5, 2.4], [12.8, -11.2, 2.7], [-4.6, -12.6, 1.7], [5.6, -13.8, 2.1], [-18, -14.5, 3.3], [18.6, -15.2, 3.5],
      [.8, -17, 2.6], [-9.6, -18.6, 3.1], [10.4, -19.4, 3.4], [-2.4, -23, 3.9], [23, -21, 4.2], [-24, -20.5, 4.2]],
    ['#8b8d88', '#777c7c', '#9a9384', '#6d7473'], { moss: '#5f7d35', amount: .6 }, { distant: true });
    leaves({ width: .1, curl: .5, steps: 8 }, [
      ...stand(-9.6, -9.8, 26, 1.7, 4.2), ...stand(10.6, -10.4, 26, 1.7, 4.4), ...stand(-2.2, -11.6, 20, 1.5, 3.8), ...stand(3.6, -14.6, 22, 1.8, 4.4),
      ...stand(-14.6, -15.6, 24, 2, 4.8), ...stand(15.2, -16.4, 24, 2, 5), ...stand(-6.2, -19.6, 20, 2.1, 5), ...stand(7.2, -20.6, 20, 2.1, 5.2)],
    ['#5f9b35', '#78b340', '#4b8534', '#93bd4e'], { sway: .42 });
    lilies([[-10.5, -9.5, 1.2], [9.6, -10.6, 1.15], [-.6, -12.4, 1.3], [-15.5, -14, 1.5], [14.6, -15, 1.5], [3.4, -17.5, 1.7]]);
    pebbles(240, ['#a89a82', '#7f7a70', '#c9b99a', '#8c6f55', '#5f6462', '#b98f62'], .2, { back: true });
    leaves({ width: .05, curl: .75, steps: 6 }, [...stand(-7.4, -8.4, 20, .7, .6), ...stand(6.2, -9.6, 20, .7, .6), ...stand(-1.4, -13.6, 20, .8, .65), ...stand(9.4, -13.4, 18, .8, .6), ...stand(-9.8, -12.6, 18, .8, .6)],
      ['#7cb83f', '#93c94f', '#62a23a'], { sway: .14 });
    springs.push([-6.6, -10.2], [5.2, -15.4]);
    // Out in the open by the glass, two small stones and two tufts of weed, for the specimens to keep by
    // where they are best seen. A narrow screen shows nothing of what lies to the sides.
    rocks([[-1.2, -1.6, .4], [1.4, -.4, .33]], ['#8b8d88', '#777c7c', '#9a9384', '#6d7473'], { moss: '#5f7d35', amount: .6 });
    feathery(stand(1, -2.4, 5, .45, 1.3), ['#3f7f35', '#58963a', '#6fa63f']);
    leaves({ width: .045, curl: .5 }, stand(-1.9, .2, 14, .42, .95), ['#5f9b35', '#78b340', '#4b8534', '#93bd4e'], { sway: .42 });
  }

  function lilies(items) {
    const pad = new THREE.CircleGeometry(1, 40, .16, 5.96).rotateX(Math.PI / 2);
    const position = pad.getAttribute('position');
    for (let i = 0; i < position.count; i++) {
      const away = Math.hypot(position.getX(i), position.getZ(i));
      position.setY(i, smooth(.7, 1, away) * .07);
    }
    const material = underwater(new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: .6, color: '#6f9c3c' }), {
      head: 'varying vec2 vLeaf;', vertex: 'vLeaf = position.xz;', fragmentHead: 'varying vec2 vLeaf;',
      albedo: 'float veins = abs(sin(atan(vLeaf.y, vLeaf.x) * 11.)); diffuseColor.rgb *= .55 + .6 * smoothstep(.0, .35, veins);',
      glow: 'outgoingLight += diffuseColor.rgb * uSunColour * .5;',
    });
    const stalks = [];
    for (const [x, z, scale] of items) {
      const mesh = new THREE.Mesh(pad, material);
      mesh.position.set(x, 5.93, z);
      mesh.rotation.y = random() * 6.283;
      mesh.scale.setScalar(scale);
      mesh.castShadow = true;
      group.add(mesh);
      const footX = x + between(-.7, .7);
      const footZ = z + between(-.5, .5);
      const foot = groundHeight(footX, footZ);
      stalks.push(tube([new THREE.Vector3(footX, foot, footZ), new THREE.Vector3(footX + between(-.3, .3), 2.2, footZ + .1),
        new THREE.Vector3(x + between(-.3, .3), 4.4, z), new THREE.Vector3(x, 5.93, z)], [.035, .026, .022], 6));
    }
    const mesh = new THREE.Mesh(joined(stalks), underwater(new THREE.MeshStandardMaterial({ color: '#7d8f45', roughness: .7 })));
    mesh.castShadow = true;
    group.add(mesh);
  }

  // An estuary flat: rippled mud, dark low stones crusted with oysters, thin eelgrass, old stakes.
  function brackish() {
    group.add(ground({ pale: '#c9b892', dark: '#8d8067', ripples: 1.5, speckle: .55 }));
    rocks([[-5.4, -2.4, .95], [-4.5, -1.5, .42], [5.3, -2.1, .85], [6.4, -3.2, 1.2], [-7.6, -3.4, 1.4], [8.6, -5.4, 1.7], [-1.9, -6.2, .9], [2.6, -5.6, .6], [4.4, 1.6, .3], [-5.1, 1.3, .34], [.6, -7.6, 1.2], [-9.4, -6.8, 1.8]],
      ['#6f6a5e', '#5d5f58', '#7d7462', '#54584f'], { moss: '#6b6b2f', amount: .5 });
    pebbles(260, ['#8d8069', '#6a6556', '#b5a78a', '#d8cfb8'], .09);
    leaves({ width: .026, curl: .65 }, [
      ...stand(-5.9, -2.6, 80, 1.4, 2.7), ...stand(6, -2.6, 84, 1.5, 2.9), ...stand(-1.1, -5.8, 60, 1.6, 2.4),
      ...stand(-8.9, -2.2, 44, 1.4, 2.6), ...stand(9.1, -2, 44, 1.4, 2.7), ...stand(3.1, -6.6, 46, 1.4, 2.5), ...stand(-3.9, -3.8, 34, .9, 1.9)],
    ['#6d9038', '#83a547', '#5b7d34', '#9aae58'], { sway: .5 });
    leaves({ width: .075, curl: .55, steps: 7, wave: .03, shape: t => Math.sin(Math.PI * Math.min(1, t * .85 + .12)) }, [
      ...stand(-4.1, -.9, 10, .45, .5), ...stand(4.3, -.9, 11, .5, .55), ...stand(1.6, -4.4, 10, .5, .5), ...stand(-6.4, .8, 9, .5, .5), ...stand(6.6, .5, 9, .5, .45)],
    ['#7da13c', '#95b84a', '#6a8f3a'], { sway: .16, glow: .45 });
    oysters([[-5.1, -1.6, 13], [5, -1.4, 14], [6.2, -2.2, 11], [-4.4, -1.1, 6], [2.5, -5.1, 9], [-1.8, -5.3, 9]]);
    stakes([[-3.1, -5.2, .12], [-2.3, -5.9, -.08], [7.5, -4.4, .1], [8.2, -5, -.14]]);
    springs.push([-4.7, -.6], [2.2, -3.6], [5.6, -.9]);
    // The flat runs on into the murk: low stones, eelgrass and a line of old stakes going away.
    rocks([[-12, -9.8, 1.9], [12.6, -10.6, 2.1], [-4.8, -11.8, 1.3], [5.4, -12.8, 1.6], [-17.5, -13.5, 2.6], [18, -14.2, 2.8], [1, -15.5, 2.2], [-9.5, -17, 2.6], [10, -17.8, 2.8]],
      ['#6f6a5e', '#5d5f58', '#7d7462', '#54584f'], { moss: '#6b6b2f', amount: .5 }, { distant: true });
    leaves({ width: .07, curl: .65, steps: 8 }, [
      ...stand(-9.2, -9.4, 40, 1.9, 3.2), ...stand(10, -9.8, 40, 1.9, 3.3), ...stand(-2.4, -11.2, 32, 1.8, 3), ...stand(4, -13.2, 32, 2, 3.3),
      ...stand(-14, -14, 30, 2.2, 3.5), ...stand(14.6, -14.8, 30, 2.2, 3.6), ...stand(-5.6, -17, 24, 2.2, 3.6)],
    ['#6d9038', '#83a547', '#5b7d34', '#9aae58'], { sway: .5 });
    stakes([[9.4, -7.6, .1], [10.6, -9.4, -.1], [11.9, -11.4, .12], [13.3, -13.6, -.08], [-11.6, -10.4, .1], [-12.9, -12.6, -.12]]);
    pebbles(160, ['#8d8069', '#6a6556', '#b5a78a', '#d8cfb8'], .15, { back: true });
    springs.push([-6.2, -9.6], [6.8, -13.8]);
    // By the glass, as in the pond: two small stones and two tufts of eelgrass to keep by.
    rocks([[-1.2, -1.6, .4], [1.4, -.4, .33]], ['#6f6a5e', '#5d5f58', '#7d7462', '#54584f'], { moss: '#6b6b2f', amount: .5 });
    leaves({ width: .026, curl: .65 }, [...stand(1, -2.4, 22, .5, 1.35), ...stand(-1.9, .2, 18, .42, .95)], ['#6d9038', '#83a547', '#5b7d34', '#9aae58'], { sway: .5 });
  }

  function oysters(clumps) {
    const shell = new THREE.SphereGeometry(1, 18, 8, 0, 6.283, 0, 1.45);
    const position = shell.getAttribute('position');
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i);
      const z = position.getZ(i);
      const ridge = 1 + noise3(x * 4, 2, z * 4) * .22 + Math.sin(Math.hypot(x, z + .8) * 16) * .04;
      position.setXYZ(i, x * .72 * ridge, position.getY(i) * .34 * ridge, (z * 1.15 + x * x * .2) * ridge);
    }
    shell.computeVertexNormals();
    const items = clumps.flatMap(([x, z, count]) => Array.from({ length: count }, () =>
      [x + between(-.5, .5), z + between(-.35, .35), between(.09, .2), { lean: between(-1, .5), roll: between(-.8, .8), y: between(0, .12) }]));
    scatter(shell, coralSurface({ colour: '#ffffff', bumpy: .03, size: 3, glow: .05 }), items,
      { colour: c => c.set(['#c9c3b2', '#a9a395', '#8d897e', '#ddd6c4'][Math.floor(random() * 4)]) });
  }

  function stakes(items) {
    const post = painted(tube([new THREE.Vector3(0, -.4, 0), new THREE.Vector3(.03, 2.5, .02), new THREE.Vector3(-.02, 6.6, 0)], [.14, .12, .11], 9),
      (c, x, y) => c.set('#4b3c2c').lerp(new THREE.Color('#5f6b33'), clamp(noise3(x * 9, y * 2, 3) * .9 + .2, 0, .8)));
    const material = stoneSurface({ amount: .25, moss: '#5f6b33' });
    material.vertexColors = true;
    // They stand from the mud to the air, so nothing swims over them.
    for (const [x, z, lean] of items) single(post, material, x, z, 1, { lean, yaw: random() * 6, blocks: .3, top: Infinity });
  }

  // A rocky reef edge: pale sand, purple-grey rock, corals, anemones, kelp behind.
  function marine() {
    group.add(ground({ pale: '#fbe6c0', dark: '#e0c193', ripples: 1, speckle: .45 }));
    rocks([[-5.3, -2.6, 1.5], [-6.9, -1.3, .95], [-4, -1.6, .55], [5.7, -2.9, 1.65], [4.3, -1.9, .65], [7.3, -1.5, 1], [-1.4, -7.2, 1.5], [2.9, -7.6, 1.9],
      [-9.2, -5.6, 2.6], [9.6, -5.8, 2.7], [-3, -4.6, .75], [3.4, -4.6, .6], [5, 1.7, .33], [-5, 1.6, .36]],
    ['#8a7f8c', '#74707f', '#9a8d88', '#68697a'], { moss: '#8a5a72', amount: .42 });
    pebbles(300, ['#f3e4c4', '#cdb594', '#ffffff', '#c98f74', '#9b8f88', '#e8b9a0'], .09);
    leaves({ width: .17, curl: .4, steps: 22, wave: .05, shape: t => Math.sin(Math.PI * Math.min(1, t * .8 + .2)) ** .7 }, [
      ...stand(-7.6, -3.4, 13, 1.1, 5), ...stand(8, -3.8, 14, 1.2, 5.2), ...stand(.5, -8, 12, 1.6, 4.6), ...stand(-3.6, -6.8, 8, .9, 4.2)],
    ['#8a7a2c', '#a28d37', '#6f6a2b', '#7d8a35'], { sway: .6, glow: .5 });
    leaves({ width: .05, curl: .7, steps: 7, wave: .02 }, [...stand(-4.5, -.8, 20, .5, .6), ...stand(4, -1, 18, .5, .55), ...stand(7.9, -.1, 16, .5, .6), ...stand(1.1, -5.2, 18, .7, .6)],
      ['#4ea07a', '#63b98a', '#3f8a6c'], { sway: .18 });
    fan(5.35, -2.2, 1.5, .2, '#e2473f', 1.05, 5);
    fan(-5.9, -2, 1.25, -.35, '#f0813a', .95, 12);
    fan(-2.6, -4.4, 1.15, .1, '#c94a86', .35, 19);
    staghorn([[-4.2, -1, .62], [4.7, -1.1, .55], [-7.2, -.2, .7], [6.6, -.4, .6], [2.1, -5.3, .75], [-.9, -5.8, .6]]);
    brains([[-3.4, -2.2, .48, '#b0b54e'], [3.5, -2.9, .5, '#cf8a5e'], [6.2, .3, .36, '#8fae5a'], [-6.1, .7, .34, '#c77f8e'], [.4, -4.9, .42, '#9a86c0']]);
    anemones([[-5, -1.1, .34], [4.1, -1.2, .3], [6.9, -.5, .32], [-2.5, -3.7, .3], [2.8, -4, .3]]);
    stars([[-2.9, .5, .2, '#e8743b'], [3.3, 1.3, .17, '#d8503f'], [4.9, -.3, .16, '#f0a23c']]);
    springs.push([-4.5, -.3], [5.1, -.6], [-.4, -4.6]);
    // The reef goes on behind: heads of rock one beyond another, and kelp standing tall between them.
    rocks([[-12.8, -10.6, 3], [13.2, -11.4, 3.3], [-4.8, -12.8, 2.1], [5.8, -14, 2.6], [-18.5, -14.8, 4], [19, -15.6, 4.2],
      [.8, -17.4, 3.2], [-9.8, -19, 3.8], [10.6, -19.8, 4], [-2.4, -23.4, 4.6], [23.5, -21.5, 4.8], [-24.5, -21, 4.8]],
    ['#8a7f8c', '#74707f', '#9a8d88', '#68697a'], { moss: '#8a5a72', amount: .42 }, { distant: true });
    leaves({ width: .26, curl: .4, steps: 14, wave: .05, shape: t => Math.sin(Math.PI * Math.min(1, t * .8 + .2)) ** .7 }, [
      ...stand(-9.8, -10, 10, 1.6, 5.6), ...stand(10.8, -10.6, 10, 1.6, 5.8), ...stand(-2, -12, 8, 1.4, 5.2), ...stand(3.8, -15, 9, 1.8, 5.8),
      ...stand(-14.8, -16, 10, 2, 6.2), ...stand(15.4, -16.8, 10, 2, 6.4), ...stand(-6.4, -20, 9, 2.2, 6.4), ...stand(7.4, -21, 9, 2.2, 6.6)],
    ['#8a7a2c', '#a28d37', '#6f6a2b', '#7d8a35'], { sway: .6, glow: .5 });
    pebbles(200, ['#f3e4c4', '#cdb594', '#ffffff', '#c98f74', '#9b8f88', '#e8b9a0'], .15, { back: true });
    leaves({ width: .05, curl: .7, steps: 7, wave: .02 }, [...stand(-7.6, -8.6, 18, .6, .6), ...stand(6.4, -9.8, 18, .6, .6), ...stand(-1.2, -14, 18, .8, .65), ...stand(9.6, -13.6, 16, .7, .6)],
      ['#4ea07a', '#63b98a', '#3f8a6c'], { sway: .18 });
    springs.push([-6.8, -10.4], [5.4, -15.6]);
    // By the glass, as in the pond: two small stones and two tufts of seagrass to keep by.
    rocks([[-1.2, -1.6, .4], [1.4, -.4, .33]], ['#8a7f8c', '#74707f', '#9a8d88', '#68697a'], { moss: '#8a5a72', amount: .42 });
    leaves({ width: .05, curl: .7, steps: 7, wave: .02 }, [...stand(1, -2.4, 16, .5, 1.3), ...stand(-1.9, .2, 14, .42, .95)], ['#4ea07a', '#63b98a', '#3f8a6c'], { sway: .18 });
  }

  // A sea fan: one trunk forking over and over within a plane.
  function fan(x, z, scale, yaw, colour, y, seed) {
    const parts = [];
    const fork = (from, angle, length, radius, depth) => {
      const bend = angle + (hash(seed, parts.length, depth) - .5) * .35;
      const to = new THREE.Vector3(from.x + Math.sin(bend) * length, from.y + Math.cos(bend) * length, from.z + (hash(seed, parts.length, 9) - .5) * .05);
      const middle = from.clone().lerp(to, .5);
      middle.x += Math.cos(bend) * length * (hash(seed, parts.length, 4) - .5) * .25;
      parts.push(tube([from, middle, to], [radius, radius * .72], depth > 3 ? 4 : 6));
      if (depth >= (light ? 6 : 7) || Math.abs(to.x) > 1) return;
      const spread = .3 + hash(seed, parts.length, 6) * .24;
      fork(to, bend * .86 - spread, length * .83, radius * .72, depth + 1);
      fork(to, bend * .86 + spread, length * .83, radius * .72, depth + 1);
    };
    fork(new THREE.Vector3(0, 0, 0), 0, .34, .05, 0);
    const material = coralSurface({ colour, size: 5, bumpy: .01, glow: .22 });
    single(joined(parts), material, x, z, scale, { yaw, y, blocks: 0 });
  }

  function staghorn(items) {
    const parts = [];
    for (let i = 0; i < 13; i++) {
      const angle = i * 2.4;
      const out = .16 + (i % 4) * .16;
      const tall = 1 - out * .55;
      const foot = new THREE.Vector3(Math.cos(angle) * .08, -.1, Math.sin(angle) * .08);
      const elbow = new THREE.Vector3(Math.cos(angle) * out, tall * .5, Math.sin(angle) * out);
      const tip = new THREE.Vector3(Math.cos(angle) * out * 1.6, tall, Math.sin(angle) * out * 1.6);
      parts.push(tube([foot, elbow, tip], [.085, .07, .045], 7));
      const twig = elbow.clone().lerp(tip, .35);
      parts.push(tube([twig, new THREE.Vector3(twig.x + Math.cos(angle + 1) * .16, twig.y + .2, twig.z + Math.sin(angle + 1) * .16)], [.055, .035], 6));
    }
    const geometry = painted(joined(parts), (c, x, y) => c.set('#ffffff').multiplyScalar(.62 + smooth(.35, 1, y) * .6));
    const material = coralSurface({ colour: '#ffffff', size: 4, bumpy: .02, glow: .14 });
    material.vertexColors = true;
    const colours = ['#e8a0a8', '#8fa8de', '#e9c277', '#c08fd0', '#ef9a6d', '#9fd0b4'];
    scatter(geometry, material, items, { colour: (c, i) => c.set(colours[i % colours.length]) });
    for (const [x, z, scale] of items) obstacles.push({ x, z, radius: scale * .6 });
  }

  function brains(items) {
    const result = new THREE.Vector3();
    const geometry = lump(({ x, y, z }) => {
      const folds = Math.abs(Math.sin(noise3(x * 2.4, y * 2.4, z * 2.4) * 15));
      return result.set(1, .8, 1).multiplyScalar(.93 + Math.sqrt(folds) * .09);
    }, 30);
    for (const [x, z, scale, colour] of items) single(geometry, coralSurface({ colour, size: 5, bumpy: .008, glow: .1 }), x, z, scale, { y: scale * .3, yaw: random() * 6, blocks: 1 });
  }

  function anemones(items) {
    const arm = tube([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, .5, .06), new THREE.Vector3(0, 1, .2)], [.06, .05, .03, .045], 6);
    const arms = items.flatMap(([x, z, scale]) => Array.from({ length: light ? 34 : 54 }, (_, i) => {
      const out = Math.sqrt(i / 54);
      const angle = i * 2.4;
      return [x + Math.cos(angle) * out * scale * .6, z + Math.sin(angle) * out * scale * .6, scale * 1.15,
        { y: scale * .5 - out * out * scale * .12, yaw: 0, lean: Math.sin(angle) * out * .95, roll: -Math.cos(angle) * out * .95 }];
    }));
    const colours = ['#f2c9a0', '#f5e2b8', '#e9a3b5'];
    const perPlant = light ? 34 : 54;
    scatter(arm, leafSurface({ sway: .25, glow: .25 }), arms, { colour: (c, i) => c.set(colours[Math.floor(i / perPlant) % colours.length]) });
    const foot = new THREE.CylinderGeometry(.62, .5, .7, 20);
    for (const [x, z, scale] of items) single(foot, coralSurface({ colour: '#c97a63', bumpy: .02, size: 2 }), x, z, scale, { y: scale * .25, blocks: .9 });
  }

  function stars(items) {
    const result = new THREE.Vector3();
    const geometry = lump(({ x, y, z }) => {
      const arms = .5 + .5 * Math.cos(Math.atan2(z, x) * 5);
      const reach = .34 + .66 * arms ** 1.7;
      return result.set(reach, .24 + .05 * noise3(x * 8, y * 8, z * 8), reach);
    }, 18);
    for (const [x, z, scale, colour] of items) single(geometry, coralSurface({ colour, size: 6, bumpy: .02, glow: .12 }), x, z, scale * 1.4, { y: .02, yaw: random() * 6, blocks: 0 });
  }
}
