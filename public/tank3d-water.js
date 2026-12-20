// The water itself: what every surface in the three-dimensional tank looks like through it, the
// rippling surface overhead, the shafts of light, the drifting motes and the bubbles.
// All of it is computed here; no picture or model is loaded.
import * as THREE from './assets/three-0.187.0/three.min.js';

export const surfaceHeight = 6;

// Each habitat has its own water: clear and green-blue inland, clouded where river meets sea, blue offshore.
// `night` is the same water by moonlight, which keeps the hue it has by day. `moon` is what that light leaves
// of the red, green and blue of the scenery. `dawn` and `dusk` are the water under a low sun, which colours
// what is overhead far more than the depths, and `cast` is what that light does to the scenery.
const waters = {
  freshwater: { top: '#9fe3dc', horizon: '#2f9aa0', deep: '#0d4a55', sun: '#fff4d6', fog: .062, caustics: .62, rays: .5,
    night: { top: '#2f949c', horizon: '#0f5460', deep: '#062c38', sun: '#a4e2ea', fog: .058, caustics: .34, rays: .2, moon: [.46, .87, 1.2] },
    dawn: { top: '#f3cfc0', horizon: '#58a0a2', deep: '#124a57', sun: '#ffe6d2', fog: .07, caustics: .4, rays: .62, cast: [.9, .9, .93] },
    dusk: { top: '#f8ad72', horizon: '#478783', deep: '#0c3a47', sun: '#ffcb98', fog: .062, caustics: .46, rays: .72, cast: [.95, .84, .78] } },
  brackish: { top: '#c6dcae', horizon: '#6b9c86', deep: '#2b5148', sun: '#ffeec2', fog: .082, caustics: .42, rays: .42,
    night: { top: '#55877c', horizon: '#234f49', deep: '#0c2a29', sun: '#b9d6cf', fog: .074, caustics: .28, rays: .18, moon: [.6, .86, 1.02] },
    dawn: { top: '#efd8bd', horizon: '#8aa695', deep: '#2f534c', sun: '#ffe8cc', fog: .092, caustics: .3, rays: .52, cast: [.92, .91, .91] },
    dusk: { top: '#f0b46e', horizon: '#7d9074', deep: '#2a473e', sun: '#ffcf94', fog: .082, caustics: .34, rays: .58, cast: [.96, .87, .77] } },
  marine: { top: '#86d4f5', horizon: '#1f7fb8', deep: '#083a66', sun: '#f3fbff', fog: .055, caustics: .7, rays: .55,
    night: { top: '#2c66b4', horizon: '#10357a', deep: '#071a48', sun: '#9dc0ff', fog: .053, caustics: .36, rays: .2, moon: [.5, .8, 1.3] },
    dawn: { top: '#eccbdc', horizon: '#5a8bbd', deep: '#0f3a69', sun: '#ffe2dc', fog: .062, caustics: .44, rays: .64, cast: [.88, .86, .97] },
    dusk: { top: '#f8a887', horizon: '#4f72a6', deep: '#0f2f5e', sun: '#ffc6a2', fog: .056, caustics: .48, rays: .72, cast: [.92, .8, .84] } },
};
const colours = ['top', 'horizon', 'deep', 'sun'];
for (const water of Object.values(waters)) {
  for (const time of [water, water.night, water.dawn, water.dusk]) for (const name of colours) time[name] = new THREE.Color(time[name]);
}

// --- tileable noise ------------------------------------------------------------------------------
export function seeded(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function periodicNoise(period, random) {
  const lattice = Float32Array.from({ length: period * period }, random);
  const ease = t => t * t * (3 - 2 * t);
  return (u, v) => {
    const x = u * period;
    const y = v * period;
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const fx = ease(x - x0);
    const fy = ease(y - y0);
    const at = (i, j) => lattice[((y0 + j) % period) * period + (x0 + i) % period];
    return (at(0, 0) * (1 - fx) + at(1, 0) * fx) * (1 - fy) + (at(0, 1) * (1 - fx) + at(1, 1) * fx) * fy;
  };
}

// Red and green hold broad and fine cloudiness, blue holds grain, and alpha the bright web that
// rippling water casts: the seams between the cells of scattered points.
function waterTexture(size = 256) {
  const random = seeded(7);
  const broad = [4, 8, 16, 32].map(period => periodicNoise(period, random));
  const fine = [16, 32, 64].map(period => periodicNoise(period, random));
  const grain = periodicNoise(128, random);
  const cells = 7;
  const points = Array.from({ length: cells * cells }, () => [random(), random()]);
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      const cloud = broad.reduce((sum, noise, i) => sum + noise(u, v) / 2 ** (i + 1), 0) / .9375;
      const detail = fine.reduce((sum, noise, i) => sum + noise(u, v) / 2 ** (i + 1), 0) / .875;
      const cx = Math.floor(u * cells);
      const cy = Math.floor(v * cells);
      let first = 9;
      let second = 9;
      for (let j = -1; j <= 1; j++) {
        for (let i = -1; i <= 1; i++) {
          const [px, py] = points[((cy + j + cells) % cells) * cells + (cx + i + cells) % cells];
          const distance = Math.hypot(cx + i + px - u * cells, cy + j + py - v * cells);
          if (distance < first) { second = first; first = distance; } else if (distance < second) second = distance;
        }
      }
      const seam = Math.max(0, 1 - (second - first) / .42) ** 2;
      data.set([cloud * 255, detail * 255, grain(u, v) * 255, seam * 255], (y * size + x) * 4);
    }
  }
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

// --- shared look ---------------------------------------------------------------------------------
export const sunDirection = new THREE.Vector3(.38, 1, .3).normalize();

export const shared = {
  uTime: { value: 0 },
  uWaterMap: { value: null },
  uTop: { value: new THREE.Color() },
  uHorizon: { value: new THREE.Color() },
  uDeep: { value: new THREE.Color() },
  uSunColour: { value: new THREE.Color() },
  uFog: { value: .06 },
  uCaustics: { value: 1 },
  uRays: { value: .5 },
  uNight: { value: 0 },
  uMoon: { value: new THREE.Vector3(1, 1, 1) },
  uCast: { value: new THREE.Vector3(1, 1, 1) },
  uSun: { value: sunDirection },
};

// `light` is the time of day, as `lightAt` gives it.
export function pourWater(habitat, { night, dawn, dusk }) {
  shared.uWaterMap.value ??= waterTexture();
  const water = waters[habitat];
  const toward = (from, to, share) => from + (to - from) * share;
  const mixed = name => toward(toward(toward(water[name], water.night[name], night), water.dawn[name], dawn), water.dusk[name], dusk);
  const colour = (into, name) => into.value.lerpColors(water[name], water.night[name], night).lerp(water.dawn[name], dawn).lerp(water.dusk[name], dusk);
  colour(shared.uTop, 'top');
  colour(shared.uHorizon, 'horizon');
  colour(shared.uDeep, 'deep');
  colour(shared.uSunColour, 'sun');
  shared.uFog.value = mixed('fog');
  shared.uCaustics.value = mixed('caustics');
  shared.uRays.value = mixed('rays');
  shared.uNight.value = night;
  shared.uMoon.value.fromArray(water.night.moon);
  shared.uCast.value.fromArray(water.dawn.cast.map((value, i) => toward(toward(1, value, dawn), water.dusk.cast[i], dusk)));
}

const waterGlsl = /* glsl */`
  uniform float uTime;
  uniform sampler2D uWaterMap;
  uniform vec3 uTop;
  uniform vec3 uHorizon;
  uniform vec3 uDeep;
  uniform vec3 uSunColour;
  uniform float uFog;
  uniform float uCaustics;
  uniform float uRays;
  uniform float uNight;
  uniform vec3 uMoon;
  uniform vec3 uCast;
  uniform vec3 uSun;
  vec3 waterColour(vec3 direction) {
    vec3 colour = mix(uHorizon, uTop, smoothstep(.02, .8, direction.y));
    return mix(colour, uDeep, smoothstep(.04, -.42, direction.y));
  }
  // Water takes the red out of things first, then everything, the further away they are.
  vec3 throughWater(vec3 colour, vec3 place) {
    vec3 away = place - cameraPosition;
    float far = length(away);
    colour *= exp(-far * vec3(.021, .006, .004));
    float lost = 1. - exp(-pow(far * uFog, 1.6));
    return mix(colour, waterColour(away / max(far, .001)), lost);
  }
  float causticWeb(vec3 place) {
    vec2 at = (place.xz - uSun.xz / uSun.y * place.y) * .19;
    vec2 bend = (texture2D(uWaterMap, at * .6 + uTime * .006).rg - .5) * .16;
    float a = texture2D(uWaterMap, at + bend + vec2(uTime * .013, uTime * .009)).a;
    float b = texture2D(uWaterMap, at * 1.27 - bend + vec2(-uTime * .011, uTime * .012) + .37).a;
    return a * b * 1.5 + min(a, b) * .9;
  }
`;

const keys = new Map();

// Puts a standard material under water. `vertex` moves `transformed`, `albedo` changes `diffuseColor`
// and `bump` returns a height for `place`, whose slope then tilts the normal. `nearness` is how much of
// the water between it and the eye counts: less than one keeps a thing clearer than its surroundings.
export function underwater(material, { head = '', normal = '', vertex = '', fragmentHead = '', albedo = '', bump = '', glow = '', nearness = 1, uniforms = {} } = {}) {
  const code = [head, normal, vertex, fragmentHead, albedo, bump, glow, nearness].join('|');
  if (!keys.has(code)) keys.set(code, 'underwater-' + keys.size);
  material.fog = false;
  material.customProgramCacheKey = () => keys.get(code);
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, shared, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nvarying vec3 vPlace;\n' + head)
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n' + normal)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + vertex)
      .replace('#include <project_vertex>', `#include <project_vertex>
        vec4 placed = vec4(transformed, 1.);
        #ifdef USE_INSTANCING
          placed = instanceMatrix * placed;
        #endif
        vPlace = (modelMatrix * placed).xyz;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPlace;\n' + waterGlsl + fragmentHead + (bump && `float bumpAt(vec3 place, vec3 up) { ${bump} }`))
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + albedo)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        ${bump && `{
          // The slope is read from the texture itself rather than from neighbouring pixels, which come in
          // blocks of four and would show as such.
          vec3 up = inverseTransformDirection(normal, viewMatrix);
          vec3 sideA = normalize(cross(up, abs(up.y) < .9 ? vec3(0., 1., 0.) : vec3(1., 0., 0.)));
          vec3 sideB = cross(up, sideA);
          float span = max(.012, length(vPlace - cameraPosition) * .0022);
          float here = bumpAt(vPlace, up);
          float slopeA = (bumpAt(vPlace + sideA * span, up) - here) / span;
          float slopeB = (bumpAt(vPlace + sideB * span, up) - here) / span;
          up = normalize(up - sideA * slopeA - sideB * slopeB);
          normal = normalize((viewMatrix * vec4(up, 0.)).xyz);
        }`}`)
      .replace('#include <opaque_fragment>', `
        vec3 facing = inverseTransformDirection(normal, viewMatrix);
        float lit = smoothstep(-.15, .8, facing.y);
        outgoingLight += diffuseColor.rgb * uSunColour * causticWeb(vPlace) * uCaustics * lit;
        ${glow}
        ${nearness < 1 ? '' : `{
          // The moon lights a pool in the middle of the tank that fades into the dark around it.
          // What is seen clearer than its surroundings, as a specimen is, keeps its own colours.
          float pool = 1. - smoothstep(2.5, 11., length((vPlace.xz - vec2(0., -1.)) * vec2(.85, 1.)));
          outgoingLight *= mix(vec3(1.), uMoon * (.45 + .57 * pool), uNight) * uCast;
        }`}
        #include <opaque_fragment>`)
      .replace('#include <tonemapping_fragment>', 'gl_FragColor.rgb = throughWater(gl_FragColor.rgb, mix(cameraPosition, vPlace, ' + nearness.toFixed(2) + '));\n#include <tonemapping_fragment>');
  };
  return material;
}

function waterShader(options) {
  return new THREE.ShaderMaterial({
    ...options,
    uniforms: { ...shared, ...options.uniforms },
    fragmentShader: waterGlsl + options.fragmentShader,
  });
}

// --- what surrounds the tank ---------------------------------------------------------------------
function openWater() {
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(70, 32, 24), waterShader({
    side: THREE.BackSide, depthWrite: false,
    vertexShader: `varying vec3 vPlace;
      void main() { vPlace = (modelMatrix * vec4(position, 1.)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(vPlace, 1.); }`,
    fragmentShader: `varying vec3 vPlace;
      void main() {
        gl_FragColor = vec4(waterColour(normalize(vPlace - cameraPosition)), 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  mesh.renderOrder = -2;
  mesh.frustumCulled = false;
  return mesh;
}

// The surface from below. Straight up it is a window to the sky; toward the horizon it mirrors the
// water under it, and the ripples break one into the other.
function surface() {
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(130, 130).rotateX(Math.PI / 2), waterShader({
    vertexShader: `varying vec3 vPlace;
      void main() { vPlace = (modelMatrix * vec4(position, 1.)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(vPlace, 1.); }`,
    fragmentShader: `varying vec3 vPlace;
      vec2 ripple(vec2 at) {
        vec2 a = texture2D(uWaterMap, at * .045 + vec2(uTime * .011, uTime * .007)).rg - .5;
        vec2 b = texture2D(uWaterMap, at * .11 + vec2(-uTime * .017, uTime * .013)).gr - .5;
        vec2 c = texture2D(uWaterMap, at * .31 + vec2(uTime * .03, -uTime * .021)).rg - .5;
        return a * 1.5 + b * .95 + c * .4;
      }
      void main() {
        vec3 away = vPlace - cameraPosition;
        float far = length(away);
        vec3 direction = away / far;
        vec2 wave = ripple(vPlace.xz);
        float tilt = direction.y + (wave.x + wave.y) * .85 + wave.x * wave.y * 1.4;
        float window = smoothstep(.34, .72, tilt);
        vec3 mirrored = waterColour(vec3(direction.x, -abs(direction.y) * .5 + wave.x * .35, direction.z));
        vec3 sky = mix(uTop, uSunColour, .45 - .25 * uNight) * (1.5 - .4 * uNight);
        vec3 colour = mix(mirrored, sky, window * .85);
        float crest = smoothstep(.5, .62, tilt) * (1. - smoothstep(.62, .78, tilt));
        colour += uSunColour * crest * .35;
        float glare = pow(max(0., dot(normalize(direction + vec3(wave.x, 0., wave.y) * .5), uSun)), 22.);
        colour += uSunColour * glare * 1.6;
        float lost = 1. - exp(-pow(far * uFog * .8, 1.7));
        gl_FragColor = vec4(mix(colour, waterColour(direction), lost), 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  mesh.position.y = surfaceHeight;
  return mesh;
}

function sunShafts(random) {
  const group = new THREE.Group();
  const geometry = new THREE.PlaneGeometry(1, 1, 1, 1);
  const lean = Math.atan2(sunDirection.x, sunDirection.y);
  // Eleven across the front of the tank, then nine more further in, for the eye that goes there.
  for (let i = 0; i < 20; i++) {
    const mesh = new THREE.Mesh(geometry, waterShader({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      uniforms: { uOffset: { value: random() * 10 } },
      vertexShader: `varying vec2 vUv; varying vec3 vPlace;
        void main() { vUv = uv; vPlace = (modelMatrix * vec4(position, 1.)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(vPlace, 1.); }`,
      fragmentShader: `varying vec2 vUv; varying vec3 vPlace; uniform float uOffset;
        void main() {
          float across = vUv.x * 2. - 1.;
          float edge = pow(max(0., 1. - across * across), 3.);
          float bands = texture2D(uWaterMap, vec2(vUv.x * .3 + uOffset, uTime * .008 + uOffset)).r;
          float streaks = texture2D(uWaterMap, vec2(vUv.x * .9 - uOffset, uTime * .011)).g;
          float beam = edge * smoothstep(.34, .74, bands) * (.35 + streaks) * smoothstep(.02, .8, vUv.y) * smoothstep(1., .72, vUv.y);
          float near = smoothstep(1.5, 5., distance(vPlace, cameraPosition));
          gl_FragColor = vec4(mix(uTop, uSunColour, .5) * beam * uRays * near * .34, 1.);
          #include <colorspace_fragment>
        }`,
    }));
    const width = 1 + random() * 1.7;
    mesh.scale.set(width, surfaceHeight * 1.25, 1);
    if (i < 11) mesh.position.set(-9.5 + i * 1.9 + random(), surfaceHeight * .48, -6.5 + random() * 7);
    else mesh.position.set(-14 + (i - 11) * 3.5 + random() * 1.5, surfaceHeight * .48, -19 + random() * 10);
    mesh.rotation.z = -lean + (random() - .5) * .08;
    group.add(mesh);
  }
  return group;
}

// Motes hang and drift; `uTime` and the eye's place alone move them, so nothing is uploaded per frame.
function motes(random, count) {
  const places = new Float32Array(count * 3);
  const traits = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) {
    places.set([(random() - .5) * 20, random() * surfaceHeight, (random() - .5) * 16 + 1], i * 3);
    traits.set([random() * 6.28, .4 + random()], i * 2);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(places, 3));
  geometry.setAttribute('trait', new THREE.BufferAttribute(traits, 2));
  const points = new THREE.Points(geometry, waterShader({
    transparent: true, depthWrite: false,
    uniforms: { uPixels: { value: 800 } },
    vertexShader: `attribute vec2 trait; uniform float uTime; uniform float uNight; uniform float uPixels; varying float vFade; varying float vSpark;
      void main() {
        vec3 place = position;
        // By night one in three is alive, and lights up now and then.
        vSpark = uNight * step(.67, fract(trait.x * 7.3)) * smoothstep(-.1, .9, sin(uTime * (.5 + trait.y * .5) + trait.x * 9.));
        place.x += sin(uTime * .13 * trait.y + trait.x) * .5;
        place.z += cos(uTime * .11 * trait.y + trait.x * 2.) * .5;
        place.y = mod(place.y - uTime * .035 * trait.y, ${surfaceHeight.toFixed(1)});
        // They fill a box of water ahead of the eye, and come in at one side of it as they leave at the other,
        // so that there are as many wherever the eye goes.
        vec2 middle = cameraPosition.xz + vec2(0., -6.7);
        place.xz = middle + mod(place.xz - middle + vec2(10., 8.), vec2(20., 16.)) - vec2(10., 8.);
        vec4 seen = viewMatrix * vec4(place, 1.);
        gl_Position = projectionMatrix * seen;
        gl_PointSize = clamp(uPixels * (.016 * trait.y + .04 * vSpark) / -seen.z, 1., 18.);
        vFade = smoothstep(.6, 2., -seen.z) * smoothstep(15., 5., -seen.z);
      }`,
    fragmentShader: `varying float vFade; varying float vSpark;
      void main() {
        float soft = smoothstep(.5, .08, length(gl_PointCoord - .5));
        gl_FragColor = vec4(mix(mix(uTop, vec3(1.), .5 - .34 * uNight), vec3(.45, 1., .92), vSpark), soft * vFade * mix(.34, .8, vSpark));
        #include <colorspace_fragment>
      }`,
  }));
  points.frustumCulled = false;
  return points;
}

// A few thin columns of bubbles, each wobbling wider as it climbs.
function bubbles(random, springs, perSpring = 13) {
  const count = springs.length * perSpring;
  const places = new Float32Array(count * 3);
  const traits = new Float32Array(count * 3);
  springs.forEach(([x, y, z], spring) => {
    for (let i = 0; i < perSpring; i++) {
      const at = spring * perSpring + i;
      places.set([x, y, z], at * 3);
      traits.set([(i + random() * .7) / perSpring, .35 + random() ** 2, random() * 6.28], at * 3);
    }
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(places, 3));
  geometry.setAttribute('trait', new THREE.BufferAttribute(traits, 3));
  const points = new THREE.Points(geometry, waterShader({
    transparent: true, depthWrite: false,
    uniforms: { uPixels: { value: 800 } },
    vertexShader: `attribute vec3 trait; uniform float uTime; uniform float uPixels; varying float vFade;
      void main() {
        float climb = fract(trait.x + uTime * .075);
        vec3 place = position;
        place.y = mix(position.y, ${surfaceHeight.toFixed(1)}, climb);
        place.x += sin(uTime * 2.2 + trait.z + climb * 11.) * (.03 + climb * .16);
        place.z += cos(uTime * 1.8 + trait.z * 2. + climb * 9.) * (.03 + climb * .14);
        vec4 seen = viewMatrix * vec4(place, 1.);
        gl_Position = projectionMatrix * seen;
        gl_PointSize = clamp(uPixels * .1 * trait.y * (.55 + climb * .6) / -seen.z, 1., 60.);
        vFade = smoothstep(0., .05, climb) * smoothstep(1., .95, climb) * smoothstep(.5, 1.6, -seen.z) * smoothstep(17., 7., -seen.z);
      }`,
    fragmentShader: `varying float vFade;
      void main() {
        vec2 at = gl_PointCoord - .5;
        float out_ = length(at) * 2.;
        if (out_ > 1.) discard;
        float rim = smoothstep(.55, .95, out_) * smoothstep(1., .93, out_);
        float spark = smoothstep(.22, .05, length(at - vec2(-.16, -.18)));
        float base = smoothstep(.3, .9, at.y + .5) * .2;
        gl_FragColor = vec4(mix(uTop, vec3(1.), .55 - .35 * uNight), (rim * .75 + spark + base) * vFade);
        #include <colorspace_fragment>
      }`,
  }));
  points.frustumCulled = false;
  return points;
}

export function fillWithWater(springs, { light = false } = {}) {
  const random = seeded(31);
  const group = new THREE.Group();
  const drifting = motes(random, light ? 160 : 340);
  const rising = bubbles(random, springs);
  group.add(openWater(), surface(), sunShafts(random), drifting, rising);
  return {
    group,
    setPixels(pixels) {
      drifting.material.uniforms.uPixels.value = pixels;
      rising.material.uniforms.uPixels.value = pixels;
    },
  };
}
