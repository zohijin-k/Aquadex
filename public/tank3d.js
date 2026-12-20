// The three-dimensional tank: the same specimens as the flat one, in water that can be looked around in.
// aquarium.js loads this file only when it is to be shown, and falls back to the flat tank if it cannot be.
import * as THREE from './assets/three-0.187.0/three.min.js';
import { faceLeft } from './sprite-renderer.js?v=4be6cc5c2933';
import { normalizeDisplaySize } from './display-size.js?v=9fdd7c8b0b82';
import { fillWithWater, pourWater, shared, sunDirection, surfaceHeight } from './tank3d-water.js?v=311354a254f5';
import { buildHabitat, groundHeight } from './tank3d-scenery.js?v=22b666d43ded';
import { amongLeaves, besideStone, depthCost, keptOut, liking, likingWorth, nearHaunt, roamFar, roamFront, roamWidth, towardEye, turnedToward, walked } from './tank3d-explore.js?v=5de2eacfd0b9';
import { habits, moments, wakefulness } from './tank3d-night.js?v=d30a62313039';
import { lean, makeCreature } from './tank3d-creature.js?v=e5b722bc4dd9';

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const between = (min, max) => min + (max - min) * Math.random();
const smooth = (from, to, value) => {
  const t = clamp((value - from) / (to - from), 0, 1);
  return t * t * (3 - 2 * t);
};
const approach = (value, target, rate, delta) => value + (target - value) * (1 - Math.exp(-rate * delta));
const white = new THREE.Color('#ffffff');
const sand = new THREE.Color('#d8c8a8');
const photoModes = ['photo', 'outline', 'illustration'];

// `modest` is for a browser that draws without a graphics processor: fewer pixels, no shadows.
// `small` is for a tank among others on a page: its view stays put and leaves scrolling to the page, and a
// press on a specimen goes straight to its own page.
// `time` is the light of the time of day at first, as `lightAt` gives it; `setTime` changes it.
export function mountDeepTank(parent, { names, modest = false, small = false, time = moments.day, specimenName, specimenScientific, swims, photos, specimenHref }) {
  const root = document.createElement('div');
  root.className = 'deep-tank';
  if (!small) root.setAttribute('role', 'region');
  root.innerHTML = `
    <canvas class="deep-canvas" aria-hidden="true"></canvas>
    <p class="deep-wait visually-hidden" role="status">수조를 불러오는 중이에요.</p>
    <button type="button" class="deep-name" aria-hidden="true" disabled hidden><span></span><i></i></button>
    <ul class="deep-specimens visually-hidden" aria-label="이 수조의 표본"></ul>`;
  const tellTime = () => { for (const name in time) root.dataset[name] = time[name].toFixed(2); };
  tellTime();
  const canvas = root.querySelector('canvas');
  const wait = root.querySelector('.deep-wait');
  const nameTag = root.querySelector('.deep-name');
  const [commonName, scientificName] = nameTag.children;
  let nameReach = 90;
  const list = root.querySelector('.deep-specimens');

  const still = window.matchMedia('(prefers-reduced-motion: reduce)');
  const light = modest || small || navigator.maxTouchPoints > 0 && Math.min(screen.width, screen.height) < 820;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: !modest, powerPreference: 'high-performance' });
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.04;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  let sharpness = modest ? .5 : Math.min(window.devicePixelRatio || 1, light ? 1.75 : 2);
  renderer.setPixelRatio(sharpness);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(48, 1.6, .1, 160);
  const sun = new THREE.DirectionalLight('#ffffff', 2.5);
  sun.position.copy(sunDirection).multiplyScalar(14);
  sun.castShadow = !modest;
  sun.shadow.mapSize.set(light ? 1024 : 2048, light ? 1024 : 2048);
  Object.assign(sun.shadow.camera, { left: -10.5, right: 10.5, top: 10.5, bottom: -10.5, near: 2, far: 28 });
  sun.shadow.normalBias = .03;
  sun.shadow.radius = 3;
  const sky = new THREE.HemisphereLight('#ffffff', '#ffffff', 1.5);
  scene.add(sun, sun.target, sky);

  const habitats = new Map();
  const stock = new Map();
  let habitat = null;
  let current = null;
  let creatures = [];
  let generation = 0;
  let active = false;
  let paused = false;
  let clock = 0;
  let daylight = { ...time };
  let turning = 2;
  let frame = 0;
  let lastTime = 0;
  let cost = 0;
  let width = 1;
  let height = 1;
  let chosen = null;
  let hovered = null;
  let byKeyboard = false;
  let nameLit = false;
  let nameStays = false;
  let nameSeen = 0;
  let nameTimer = 0;
  let feeding = null;
  let room = { x: 4.2, near: 2.3, far: roamFar, slope: .7 };

  // --- habitats --------------------------------------------------------------------------------
  function habitatOf(key) {
    if (!habitats.has(key)) {
      const land = buildHabitat(key, { light });
      habitats.set(key, { land, water: fillWithWater(land.springs, { light }) });
    }
    return habitats.get(key);
  }

  function enterHabitat(key) {
    if (current) scene.remove(current.land.group, current.water.group);
    pourWater(key, daylight);
    current = habitatOf(key);
    scene.add(current.land.group, current.water.group);
    shine();
    setPixels();
  }

  // The lights are in the colours of the water, and weaker by night.
  function shine() {
    const dark = daylight.night;
    sun.color.copy(shared.uSunColour.value);
    sun.intensity = 2.5 - dark * 1.1;
    sky.color.copy(shared.uTop.value).lerp(white, .55 - dark * .4);
    sky.groundColor.copy(shared.uHorizon.value).lerp(sand, .35 - dark * .3);
    sky.intensity = 1.5 + dark * .2;
  }

  // Night falls, and day breaks, over a couple of seconds, sooner by hand, or at once where nothing is to move.
  function turnToTime(delta) {
    const changing = Object.keys(daylight).filter(name => daylight[name] !== time[name]);
    if (!changing.length) return;
    const step = still.matches ? 1 : delta / turning;
    for (const name of changing) {
      daylight[name] = daylight[name] < time[name] ? Math.min(time[name], daylight[name] + step) : Math.max(time[name], daylight[name] - step);
    }
    pourWater(habitat, daylight);
    shine();
  }

  function setPixels() {
    current?.water.setPixels(height * sharpness / (2 * Math.tan(camera.fov * Math.PI / 360)));
  }

  // --- specimens -------------------------------------------------------------------------------
  function removeCreatures() {
    endFeeding();
    choose(null);
    hover(null);
    for (const creature of creatures) {
      scene.remove(creature.body);
      creature.dispose();
    }
    creatures = [];
  }

  async function fillTank() {
    const own = ++generation;
    const records = stock.get(habitat) ?? [];
    removeCreatures();
    drawList(records);
    const made = await Promise.all(records.map(async (record, index) => {
      const swimmer = swims(record);
      try {
        const source = await faceLeft(record.sprite, swimmer ? record.headDirection : null);
        const creature = await makeCreature(source, { swimmer, headKnown: ['left', 'right', 'top', 'bottom'].includes(record.headDirection), crisp: !photoModes.includes(record.spriteMode) });
        return placeCreature(record, creature, swimmer, index, records.length);
      } catch {
        return null;
      }
    }));
    const ready = made.filter(Boolean);
    if (own !== generation) {
      for (const creature of ready) creature.dispose();
      return;
    }
    creatures = ready;
    for (const creature of creatures) scene.add(creature.body);
    root.dataset.creatures = String(creatures.length);
  }

  function placeCreature(record, creature, swimmer, index, count) {
    // As in the flat tank, a specimen is as wide as its set size says unless it is so tall that its height decides.
    const set = normalizeDisplaySize(record.displaySize) / 100;
    const { aspect } = creature;
    // The longer side of a body is one unit long, whichever way it was turned since.
    const scale = Math.min(1.62, 1.3 * aspect) * set / Math.min(1, aspect);
    const wide = creature.across * scale;
    const body = new THREE.Group();
    const tilt = new THREE.Group();
    const heading = new THREE.Group();
    body.add(tilt);
    tilt.add(heading);
    const pose = new THREE.Group();
    heading.add(pose);
    pose.add(creature.mesh);
    creature.mesh.scale.setScalar(scale);
    // From above: laid level with its back up, then tipped toward the glass so that the back shows.
    if (creature.above) {
      creature.mesh.rotation.x = -Math.PI / 2;
      tilt.rotation.x = .6;
    } else if (swimmer) tilt.rotation.x = -.24;
    const share = (index + .5) / count * 2 - 1;
    const entry = {
      ...creature, record, swimmer, body, tilt, heading, pose, scale,
      radius: wide * (swimmer ? .42 : .46),
      tall: creature.up * scale * (creature.above ? .3 : swimmer ? .5 : creature.standing ? .6 : .45),
      place: body.position,
      velocity: new THREE.Vector3(),
      goal: new THREE.Vector3(),
      facing: Math.random() < .5 ? -1 : 1,
      yaw: 0, pitch: 0, beat: between(0, 6), rest: between(0, 2.5), patience: 0,
      pace: swimmer ? between(.5, .8) : between(.26, .42),
      fear: 0, food: null, eating: 0, activity: record.details?.activity, habits: habits(0),
    };
    // Whatever goes head first has its head to the left in its picture, and so is turned about to go right.
    entry.leads = swimmer || creature.sideOn || creature.crawling;
    entry.yaw = entry.leads ? (entry.facing > 0 ? Math.PI : 0) + (creature.crawling ? between(-.5, .5) : 0) : between(-.25, .25);
    // Neighbours in the list start apart: side by side, and nearer or further back by turns.
    // They start in the front stretch, and wander further back from there.
    const depth = [.15, .75, .45, .95, .3][index % 5];
    body.position.z = room.near + (roamFront - room.near) * depth;
    body.position.x = share * sideways(body.position.z, entry) * .95 + between(-.2, .2);
    if (swimmer) body.position.y = between(1.1, 3.1);
    else freeSpot(entry, body.position);
    entry.goal.copy(body.position);
    if (!swimmer) body.position.y = groundHeight(body.position.x, body.position.z);
    heading.rotation.y = entry.yaw;
    if (creature.crawling) leanToEye(entry);
    return entry;
  }

  // A long body that crawls shows its back to the eye whichever way it has turned: it leans about its own
  // length, fully when it is seen from the side and not at all when it comes straight on.
  function leanToEye({ uniforms, yaw, place }) {
    const angle = lean * Math.cos(yaw - towardEye(place, camera.position));
    uniforms.uLean.value.set(Math.sin(angle), Math.cos(angle));
  }

  // Moves a point on the sand out of any rock it fell on.
  function freeSpot(creature, point) {
    for (const { x, z, radius } of current.land.obstacles) {
      const dx = point.x - x;
      const dz = point.z - z;
      const away = Math.hypot(dx, dz) || .001;
      const least = radius + creature.radius * .8;
      if (away < least) {
        point.x = x + dx / away * least;
        point.z = z + dz / away * least;
      }
    }
    point.z = clamp(point.z, room.far, room.near);
    point.x = clamp(point.x, -sideways(point.z, creature), sideways(point.z, creature));
    return point;
  }

  // How far to either side of the middle a specimen can be, `z` toward the glass, and still be in view.
  function sideways(z, { radius }) {
    return Math.max(.4, Math.min(roamWidth(z, room.x), room.slope * (home - z) * .95 - radius));
  }

  // How much a specimen likes where it is, or would be at `point`: one that walks likes to be against a
  // stone, as a crab or a crayfish keeps to, and one that swims in among weed, as a shrimp does.
  function fondness({ swimmer, radius }, point) {
    if (swimmer) return liking(current.land.weeds, { x: point.x, z: point.z, up: point.y - groundHeight(point.x, point.z) });
    return liking(current.land.stones, point, radius * 1.15);
  }

  function nextGoal(creature) {
    const { place, goal, swimmer } = creature;
    let best = -Infinity;
    const candidate = new THREE.Vector3();
    // Half the places it thinks of going to are by what it likes, of those that it can get to: more of them
    // while it is the time it rests at, and fewer while it is up and about.
    const haunts = (swimmer ? current.land.weeds : current.land.stones).filter(({ x, z, radius }) =>
      z > room.far && z < room.near + radius && Math.abs(x) - radius * .5 < sideways(clamp(z, room.far, room.near), creature));
    for (let attempt = 0; attempt < 7; attempt++) {
      const haunt = haunts.length && Math.random() < creature.habits.haunts ? nearHaunt(haunts) : null;
      if (swimmer) {
        const side = Math.random() < .68 ? creature.facing : -creature.facing;
        if (haunt) {
          const { x, z, up } = amongLeaves(haunt);
          candidate.set(x, groundHeight(x, z) + up, z);
        } else candidate.set(place.x + side * between(1.2, 4.5), between(.75, Math.random() < .3 ? 4 : 2.7), place.z + between(-2.4, 2.4));
        candidate.z = clamp(candidate.z, room.far, room.near);
        candidate.x = clamp(candidate.x, -sideways(candidate.z, creature), sideways(candidate.z, creature));
        candidate.y = Math.max(candidate.y, groundHeight(candidate.x, candidate.z) + creature.tall + .15);
        // Over a rock, not into it.
        for (const { x, z, radius, top } of current.land.obstacles) {
          if (top && Math.hypot(candidate.x - x, candidate.z - z) < radius) candidate.y = Math.min(surfaceHeight - .8, Math.max(candidate.y, top + creature.tall + .2));
        }
      } else {
        // One seen from the side goes along the glass more than toward it, as it would be seen end on.
        if (haunt) {
          const { x, z } = besideStone(haunt, creature.radius);
          candidate.set(x, 0, z);
        } else if (creature.sideOn) candidate.set(place.x + (Math.random() < .68 ? creature.facing : -creature.facing) * between(1, 3.2), 0, place.z + between(-.9, .9));
        else candidate.set(place.x + between(-2.4, 2.4), 0, place.z + between(-2, 2));
        freeSpot(creature, candidate);
        // Kept in view, the place may have ended up inside the stone it was to be beside.
        if (haunt && current.land.obstacles.some(({ x, z, radius }) => Math.hypot(candidate.x - x, candidate.z - z) < radius + creature.radius * .6)) continue;
      }
      let space = 4;
      for (const other of creatures) {
        if (other !== creature && other.swimmer === swimmer) space = Math.min(space, candidate.distanceTo(other.goal), candidate.distanceTo(other.place));
      }
      const score = space + Math.min(1.5, candidate.distanceTo(place)) * creature.habits.roaming + Math.random() * .7 - depthCost(candidate.z) + fondness(creature, candidate) * likingWorth(candidate.z) * creature.habits.liking;
      if (score > best) {
        best = score;
        goal.copy(candidate);
      }
    }
    creature.patience = 9;
  }

  const wish = new THREE.Vector3();
  const push = new THREE.Vector3();
  const nearest = new THREE.Vector3();
  const sight = new THREE.Line3();

  function live(creature, delta) {
    const { place, velocity, goal, swimmer, uniforms } = creature;
    creature.fear = Math.max(0, creature.fear - delta * .75);
    creature.habits = habits(wakefulness(creature.activity, daylight.night));
    const held = creature === hovered || creature === chosen;
    if (creature.food) seekFood(creature, delta);
    else if (creature.rest > 0 && !creature.fear) {
      // Counted down slower or faster rather than set longer or shorter, so that it wakes as the night falls.
      creature.rest -= delta / creature.habits.rest;
      if (creature.rest <= 0) nextGoal(creature);
    } else if (place.distanceTo(wish.copy(goal).setY(swimmer ? goal.y : place.y)) < .18 || (creature.patience -= delta) < 0) {
      // It stays longer where it likes to be.
      creature.rest = (swimmer ? between(.4, 2.2) : between(1.4, 4.5)) * (1 + fondness(creature, place) * .8);
    }

    const going = creature.food ? !creature.eating : creature.rest <= 0 || creature.fear > 0;
    wish.copy(goal).sub(place);
    if (!swimmer) wish.y = 0;
    const left = wish.length();
    const hurry = 1 + creature.fear * (swimmer ? 3.4 : 3) + (creature.food ? (swimmer ? .9 : 2.2) : 0);
    const slow = held && !creature.food && !creature.fear ? .3 : 1;
    if (going && left > .01) wish.multiplyScalar(creature.pace * (creature.food || creature.fear ? 1 : creature.habits.pace) * hurry * slow * Math.min(1, left / .7 + .15) / left);
    else wish.set(0, 0, 0);

    // Those that come too close lean away from each other, and walkers from rocks.
    push.set(0, 0, 0);
    for (const other of creatures) {
      if (other === creature || other.swimmer !== swimmer) continue;
      const dx = place.x - other.place.x;
      const dy = swimmer ? (place.y - other.place.y) * 1.3 : 0;
      const dz = (place.z - other.place.z) * (swimmer ? 1 : 1.25);
      const away = Math.hypot(dx, dy, dz) || .01;
      const least = (creature.radius + other.radius) * 1.06;
      if (away < least) push.add(wish.clone().set(dx || .01, dy, dz).multiplyScalar((least - away) / away * 1.5));
    }
    // Walkers go around whatever stands on the ground; swimmers around what reaches up to where they are.
    for (const { x, z, radius, top } of current.land.obstacles) {
      if (!swimmer || top && place.y - creature.tall * .6 < top) {
        const dx = place.x - x;
        const dz = place.z - z;
        const away = Math.hypot(dx, dz) || .01;
        const least = radius + creature.radius * .75;
        if (away < least) push.add({ x: dx / away * (least - away) * 2.4, y: 0, z: dz / away * (least - away) * 2.4 });
      }
    }
    // While one is being looked at, the others keep out of the way between it and the eye.
    let there = smooth(.7, 1.7, camera.position.distanceTo(place) - creature.radius);
    if (chosen && creature !== chosen) {
      sight.start.copy(camera.position);
      sight.end.copy(chosen.place);
      const along = sight.closestPointToPointParameter(place, true);
      sight.at(along, nearest);
      const clear = creature.radius + chosen.radius * .6;
      const away = nearest.distanceTo(place);
      if (along < .93 && away < clear) {
        there = Math.min(there, .12 + .88 * smooth(.4, 1, away / clear));
        nearest.sub(place).negate().setZ(0);
        if (!swimmer) nearest.y = 0;
        push.add(nearest.normalize().multiplyScalar((clear - away) * 1.6));
      }
    }
    uniforms.uThere.value = approach(uniforms.uThere.value, there, 7, delta);
    wish.add(push);
    const rate = creature.fear ? 6 : swimmer ? 1.9 : 4.5;
    velocity.set(approach(velocity.x, wish.x, rate, delta), approach(velocity.y, wish.y, rate, delta), approach(velocity.z, wish.z, rate, delta));
    place.addScaledVector(velocity, delta);
    place.z = clamp(place.z, room.far - .4, room.near + .4);
    place.x = clamp(place.x, -sideways(place.z, creature) - .2, sideways(place.z, creature) + .2);
    const floor = groundHeight(place.x, place.z);
    const speed = velocity.length();
    const go = clamp(speed / (swimmer ? .8 : .42), 0, 1.6);
    creature.beat += delta * (swimmer ? 3.2 + go * 7 : go * 12);

    if (swimmer) {
      place.y = clamp(place.y, floor + creature.tall * .8 + .1, surfaceHeight - .8);
      // It turns through its side, as a body does, and never swims quite at the glass or away from it,
      // where its cutout would be seen edge on.
      if (Math.abs(velocity.x) > .07) creature.facing = Math.sign(velocity.x);
      const slant = clamp(Math.atan2(velocity.z, Math.abs(velocity.x) + .12), -.75, .75);
      const target = creature.facing > 0 ? Math.PI - slant : slant;
      const before = creature.yaw;
      creature.yaw = approach(creature.yaw, target, creature.fear ? 7 : 2.6, delta);
      uniforms.uBend.value = approach(uniforms.uBend.value, clamp((creature.yaw - before) / Math.max(delta, .001) * .5, -1.3, 1.3), 5, delta);
      const climb = clamp(Math.atan2(velocity.y, Math.hypot(velocity.x, velocity.z) + .25), -.5, .5);
      creature.pitch = approach(creature.pitch, climb * .55, 3, delta);
      // The head is toward -x, so nose up is a turn the other way about z.
      creature.pose.rotation.z = -creature.pitch + Math.sin(shared.uTime.value * .9 + uniforms.uSeed.value) * .025
        - (creature.eating ? -.18 + Math.sin(creature.eating * 19) * .08 : 0);
      creature.pose.position.y = Math.sin(shared.uTime.value * .8 + uniforms.uSeed.value * 2) * .035;
    } else {
      const ahead = .22;
      place.y = floor;
      creature.tilt.rotation.z = approach(creature.tilt.rotation.z, Math.atan2(groundHeight(place.x + ahead, place.z) - groundHeight(place.x - ahead, place.z), ahead * 2), 5, delta);
      const sidle = clamp(Math.atan2(velocity.z, Math.abs(velocity.x) + .3) * -Math.sign(velocity.x || 1), -.5, .5);
      if (creature.sideOn) {
        // Its picture is of its side, which it keeps toward the glass as a swimmer does, head first.
        if (Math.abs(velocity.x) > .05) creature.facing = Math.sign(velocity.x);
        const slant = clamp(Math.atan2(velocity.z, Math.abs(velocity.x) + .12), -.6, .6);
        creature.yaw = approach(creature.yaw, creature.facing > 0 ? Math.PI - slant : slant, creature.fear ? 7 : 3, delta);
      } else if (creature.crawling) {
        // It goes the way its head points, which is toward -x in its picture.
        if (speed > .05) creature.yaw = turnedToward(creature.yaw, Math.atan2(velocity.z, -velocity.x), 1 - Math.exp(-(creature.fear ? 7 : 3) * delta));
        if (Math.abs(velocity.x) > .05) creature.facing = Math.sign(velocity.x);
        leanToEye(creature);
      } else if (creature.standing) {
        // Its picture is of one side of it, which is the one it keeps toward the eye wherever that goes.
        // Seen from beside, there would be only the round of its body to look at.
        creature.yaw = turnedToward(creature.yaw, towardEye(place, camera.position) + (speed > .05 ? sidle * .35 : 0), 1 - Math.exp(-3 * delta));
      } else if (speed > .05) creature.yaw = approach(creature.yaw, sidle, 1.6, delta);
      creature.pose.position.y = creature.eating ? Math.abs(Math.sin(creature.eating * 11)) * -.02 : 0;
    }
    creature.heading.rotation.y = creature.yaw;
    uniforms.uBeat.value = creature.beat;
    uniforms.uGo.value = approach(uniforms.uGo.value, go, 6, delta);
    uniforms.uFear.value = creature.fear;
    uniforms.uChosen.value = approach(uniforms.uChosen.value, held ? 1 : 0, 8, delta);
  }

  // --- feeding ---------------------------------------------------------------------------------
  const pelletShape = new THREE.IcosahedronGeometry(.055, 1);
  const pelletSkin = new THREE.MeshStandardMaterial({ color: '#8a5a2b', roughness: .8 });

  function feed() {
    if (feeding || !active || !creatures.length) return null;
    const done = Promise.withResolvers();
    // One for every specimen, coming down beside it, or, with one brought close, a single one just for that.
    const pellets = [];
    for (const guest of chosen ? [chosen] : creatures) {
      const { x, z } = besides(guest, pellets);
      const mesh = new THREE.Mesh(pelletShape, pelletSkin);
      mesh.castShadow = true;
      const drop = Math.min(surfaceHeight - .2, guest.place.y + guest.tall + (guest.swimmer ? .75 : between(1.1, 1.9)));
      mesh.position.set(x, still.matches ? groundHeight(x, z) + .05 : drop, z);
      scene.add(mesh);
      pellets.push({ mesh, guest, sink: between(.5, .8), wobble: between(0, 6), settled: 0, eater: null, left: 1 });
    }
    feeding = { pellets, done };
    root.dataset.pellets = String(pellets.length);
    if (still.matches) feeding.timer = setTimeout(endFeeding, 2600);
    draw();
    return done.promise;
  }

  // Of a few spots around a specimen, the one with the most room, so that they do not crowd to eat.
  function besides(guest, pellets) {
    const reach = guest.radius * .85;
    let best = null;
    for (let attempt = 0; attempt < 10; attempt++) {
      const side = attempt % 2 ? -guest.facing : guest.facing;
      const spot = new THREE.Vector3(guest.place.x + side * (reach + between(.1, .7)), guest.place.y, guest.place.z + between(-.3, .6));
      if (guest.swimmer) {
        spot.z = clamp(spot.z, room.far, room.near);
        spot.x = clamp(spot.x, -sideways(spot.z, guest), sideways(spot.z, guest));
      } else freeSpot(guest, spot);
      let space = 4;
      for (const other of creatures) {
        if (other !== guest) space = Math.min(space, Math.hypot(spot.x - other.place.x, spot.z - other.place.z) - other.radius);
      }
      for (const { mesh } of pellets) space = Math.min(space, Math.hypot(spot.x - mesh.position.x, spot.z - mesh.position.z) - reach);
      if (!best || space > best.space) best = { space, x: spot.x, z: spot.z };
    }
    return best;
  }

  function endFeeding() {
    if (!feeding) return;
    clearTimeout(feeding.timer);
    for (const pellet of feeding.pellets) {
      scene.remove(pellet.mesh);
      if (pellet.eater) leaveFood(pellet.eater);
    }
    const { done } = feeding;
    feeding = null;
    delete root.dataset.pellets;
    done.resolve();
    draw();
  }

  function leaveFood(creature) {
    if (creature.food) creature.food.eater = null;
    creature.food = null;
    creature.eating = 0;
    creature.rest = between(.5, 1.4);
  }

  function tendFood(delta) {
    for (const pellet of feeding.pellets) {
      if (pellet.left <= 0) continue;
      const { position } = pellet.mesh;
      const floor = groundHeight(position.x, position.z) + .045;
      if (position.y > floor && !pellet.eater?.eating) {
        pellet.wobble += delta * 2.4;
        position.x += Math.sin(pellet.wobble) * .12 * delta;
        position.z += Math.cos(pellet.wobble * .8) * .12 * delta;
        position.y = Math.max(floor, position.y - pellet.sink * delta);
      } else if (position.y <= floor) {
        pellet.settled += delta;
        if (pellet.settled > 12 && !pellet.eater) pellet.left -= delta;
      }
      if (!pellet.eater) {
        // Each keeps to its own. A walker waits until it has all but come down to the sand.
        const { guest } = pellet;
        if (!guest.food && (guest.swimmer || position.y <= floor + .5)) {
          pellet.eater = guest;
          guest.food = pellet;
          guest.hunt = 0;
        }
      }
      pellet.mesh.scale.setScalar(Math.max(.001, pellet.left));
      if (pellet.left <= 0) {
        scene.remove(pellet.mesh);
        if (pellet.eater) leaveFood(pellet.eater);
      }
    }
    if (feeding.pellets.every(pellet => pellet.left <= 0)) endFeeding();
  }

  function seekFood(creature, delta) {
    const { food, place, goal } = creature;
    const { position } = food.mesh;
    if (creature.eating) {
      creature.eating += delta;
      food.left = Math.max(0, 1 - creature.eating / 1.3);
      goal.copy(place);
      return;
    }
    creature.hunt += delta;
    if (creature.swimmer) {
      // Its head, not its middle, has to come to the pellet.
      const side = Math.abs(position.x - place.x) > creature.radius * .4 ? Math.sign(position.x - place.x) : creature.facing;
      goal.set(position.x - side * creature.radius * .85, position.y - .02, position.z);
    } else if (creature.leads) {
      // Its head comes to the pellet from the side it is on; one seen from the side stays beside it.
      const dx = position.x - place.x || creature.facing;
      const dz = creature.sideOn ? 0 : position.z - place.z;
      const reach = creature.radius * .85 / Math.hypot(dx, dz);
      goal.set(position.x - dx * reach, 0, position.z - dz * reach);
    } else {
      goal.set(position.x, 0, position.z - creature.tall * .7);
    }
    const reached = Math.hypot(goal.x - place.x, creature.swimmer ? goal.y - place.y : 0, goal.z - place.z);
    // A pellet that came to rest against a rock may be out of reach; close enough has to do in the end.
    if (reached < .16 + Math.max(0, creature.hunt - 6) * .12) creature.eating = .001;
  }

  // --- a tap on the glass ----------------------------------------------------------------------
  function startle(x, y) {
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(x / width * 2 - 1, 1 - y / height * 2), camera);
    const nearest = new THREE.Vector3();
    for (const creature of creatures) {
      ray.ray.closestPointToPoint(creature.place, nearest);
      const away = creature.place.clone().sub(nearest);
      const distance = away.length();
      if (distance > 1.9) continue;
      if (creature.food) leaveFood(creature);
      if (distance < .01) away.set(creature.facing, .2, 0);
      away.z *= .5;
      if (!creature.swimmer) away.y = 0;
      away.normalize().multiplyScalar(between(1.6, 2.6)).add(creature.place);
      if (creature.swimmer) away.y = clamp(away.y, groundHeight(away.x, away.z) + creature.tall + .2, 4.2);
      creature.goal.copy(away.set(clamp(away.x, -sideways(away.z, creature), sideways(away.z, creature)), away.y, clamp(away.z, room.far, room.near)));
      if (!creature.swimmer) freeSpot(creature, creature.goal);
      creature.fear = 1 - distance / 3;
      creature.rest = 0;
      creature.patience = 3;
    }
    const ring = document.createElement('span');
    ring.className = 'deep-knock';
    ring.style.left = x + 'px';
    ring.style.top = y + 'px';
    ring.addEventListener('animationend', () => ring.remove());
    root.append(ring);
    if (still.matches) ring.remove();
  }

  // --- looking around --------------------------------------------------------------------------
  const view = { turn: 0, rise: .17, reach: 8, focus: new THREE.Vector3(0, 1.5, 0) };
  const want = { turn: 0, rise: .17, reach: 8, focus: new THREE.Vector3(0, 1.5, 0) };
  let home = 8;
  const eye = new THREE.Vector3();
  // Where the eye has gone into the tank: the point on the ground that it looks over while no specimen is
  // brought close.
  let walk = { x: 0, z: 0 };

  function travel(distance) {
    walk = walked(walk, want.turn, distance);
    root.dataset.gone = (-walk.z).toFixed(1);
  }

  function aim(delta) {
    const rate = still.matches ? 40 : 5;
    if (chosen) {
      want.focus.copy(chosen.place);
      want.focus.y += chosen.swimmer ? 0 : .22;
    } else want.focus.set(walk.x, 1.5 + Math.max(0, groundHeight(walk.x, walk.z)), walk.z);
    view.turn = approach(view.turn, want.turn, rate, delta);
    view.rise = approach(view.rise, want.rise, rate, delta);
    view.reach = approach(view.reach, want.reach, rate * .7, delta);
    view.focus.lerp(want.focus, 1 - Math.exp(-rate * .6 * delta));
    // Left alone, the view breathes a little, as if one were floating there.
    const idle = still.matches ? 0 : 1;
    const turn = view.turn + Math.sin(shared.uTime.value * .11) * .035 * idle;
    const rise = view.rise + Math.sin(shared.uTime.value * .17 + 1) * .012 * idle;
    eye.set(Math.sin(turn) * Math.cos(rise), Math.sin(rise), Math.cos(turn) * Math.cos(rise)).multiplyScalar(view.reach).add(view.focus);
    if (current) keptOut(eye, current.land.obstacles);
    eye.y = clamp(eye.y, groundHeight(eye.x, eye.z) + .35, surfaceHeight - .5);
    camera.position.copy(eye);
    camera.lookAt(view.focus);
    // The sun's shadows reach only so far, so they are kept around what is looked at, and a little beyond
    // it. They move in whole steps, or their edges would crawl as the eye goes.
    const [shadeX, shadeZ] = [Math.round(view.focus.x), Math.round(view.focus.z - 2.5)];
    if (sun.target.position.x !== shadeX || sun.target.position.z !== shadeZ) {
      sun.target.position.set(shadeX, 0, shadeZ);
      sun.position.copy(sunDirection).multiplyScalar(14).add(sun.target.position);
      sun.target.updateMatrixWorld();
    }
  }

  function look(turn, rise) {
    if (small) return;
    want.turn = clamp(want.turn + turn, -1.05, 1.05);
    want.rise = clamp(want.rise + rise, -.12, .78);
  }

  // With a specimen brought close, drawing nearer is a closer look at it. Without one it is going in: the
  // eye goes the way it looks, into the tank, and comes back out the same way before it draws away.
  function zoom(factor) {
    if (small) return;
    if (chosen) want.reach = clamp(want.reach * factor, 1.7, home * 1.25);
    else if (factor < 1 && want.reach > home) want.reach = Math.max(home, want.reach * factor);
    else if (factor > 1 && !walk.z) want.reach = Math.min(home * 1.25, want.reach * factor);
    else travel(-Math.log(factor) * 6);
  }

  function choose(creature, stays = false) {
    if (chosen === creature) return;
    chosen = creature;
    nameStays = stays;
    nameSeen = performance.now() + 1500;
    keepName();
    if (creature) {
      want.reach = clamp(creature.radius * 3.6 + .9, 1.9, 4.2) * (camera.aspect < 1 ? 1.35 : 1);
      want.rise = clamp(creature.swimmer ? .1 : .32, -.1, .7);
    } else {
      want.reach = home;
      want.rise = .17;
    }
    for (const button of list.querySelectorAll('button')) button.setAttribute('aria-pressed', String(button.dataset.id === creature?.record.id));
    nameTag.disabled = true;
    hover(null);
    draw();
  }

  // A press brings a specimen close, and its name over it becomes the button to its photos, from which its
  // own page is one step away. Without photos the name leads to that page itself. Pressing the specimen
  // again only points to the name; pressing the water beside it goes back to the whole tank.
  function press(creature, stays) {
    if (small) location.assign(specimenHref(creature.record, habitat));
    else if (creature !== chosen) choose(creature, stays);
    else {
      keepName();
      showName();
      blink();
    }
  }

  function open({ record }) {
    if (photos.hasPhotos(record)) photos.show(record, habitat);
    else location.assign(specimenHref(record, habitat));
  }

  function blink() {
    nameTag.classList.remove('deep-blink');
    void nameTag.offsetWidth;
    nameTag.classList.add('deep-blink');
  }
  nameTag.addEventListener('click', () => { if (chosen) open(chosen); });

  // The name shows while the pointer is on its specimen. Brought close, it stays a moment longer, so that the
  // pointer can cross the water to it, and first long enough to be seen blinking. Chosen by touch or keyboard,
  // where nothing hovers, it stays for as long as the specimen is close.
  const named = () => byKeyboard ? hovered : chosen ? (nameLit ? chosen : null) : hovered;
  function keepName() {
    clearTimeout(nameTimer);
    nameTimer = 0;
    nameLit = true;
  }
  function letNameGo() {
    if (nameStays || nameTimer || !nameLit) return;
    nameTimer = setTimeout(() => {
      nameTimer = 0;
      nameLit = false;
      showName();
    }, Math.max(350, nameSeen - performance.now()));
  }
  nameTag.addEventListener('pointerenter', keepName);
  nameTag.addEventListener('pointerleave', letNameGo);
  nameTag.addEventListener('animationend', () => nameTag.classList.remove('deep-blink'));

  function hover(creature, keyboard = false) {
    hovered = creature;
    byKeyboard = keyboard && Boolean(creature);
    canvas.style.cursor = creature ? 'pointer' : '';
    if (chosen && creature === chosen) keepName();
    else if (chosen) letNameGo();
    showName();
  }

  function showName() {
    const shown = named();
    nameTag.hidden = !shown;
    if (!shown) return;
    const name = specimenName(shown.record);
    // Without a common name the scientific one stands alone, still written as one.
    const alone = name === shown.record.details?.scientific;
    commonName.textContent = alone ? '' : name;
    scientificName.textContent = alone ? name : specimenScientific(shown.record);
    if (shown !== chosen) {
      nameTag.disabled = true;
      nameTag.setAttribute('aria-hidden', 'true');
    } else if (nameTag.disabled) {
      nameTag.disabled = false;
      nameTag.removeAttribute('aria-hidden');
      nameTag.setAttribute('aria-label', name + (photos.hasPhotos(chosen.record) ? ' 사진 보기' : ' 상세 페이지'));
      blink();
    }
    nameReach = nameTag.offsetWidth / 2 + 8;
    // Placed now and not by the next frame, which may be a while in coming: until then the name would
    // show where it was last, or in the corner of the tank.
    placeName(shown);
  }

  function placeName(shown) {
    const at = onScreen(shown, shown.tall * 1.25);
    nameTag.style.transform = `translate(${clamp(at.x, nameReach, width - nameReach).toFixed(1)}px, ${Math.max(small ? 60 : 124, at.y).toFixed(1)}px) translate(-50%, -100%)`;
  }

  const seen = new THREE.Vector3();
  function onScreen(creature, rise = 0) {
    seen.copy(creature.place);
    seen.y += rise + (creature.swimmer ? 0 : creature.tall * .6);
    seen.project(camera);
    return { x: (seen.x + 1) / 2 * width, y: (1 - seen.y) / 2 * height, depth: seen.z };
  }

  function creatureAt(x, y, slack = 8) {
    let best = null;
    for (const creature of creatures) {
      const at = onScreen(creature);
      if (at.depth > 1) continue;
      const perUnit = height / (2 * Math.tan(camera.fov * Math.PI / 360) * camera.position.distanceTo(creature.place));
      const dx = Math.abs(x - at.x) / (creature.radius * 1.08 * perUnit + slack);
      const dy = Math.abs(y - at.y) / (creature.tall * 1.1 * perUnit + slack);
      const off = Math.hypot(dx, dy);
      if (off < 1 && (!best || off < best.off)) best = { creature, off };
    }
    return best?.creature ?? null;
  }

  const fingers = new Map();
  let travelled = 0;
  let pressedWith = 'mouse';
  let spread = 0;
  function place(event) {
    const box = canvas.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  }
  canvas.addEventListener('pointerdown', event => {
    if (event.button > 0) return;
    canvas.setPointerCapture(event.pointerId);
    if (!fingers.size) travelled = 0;
    pressedWith = event.pointerType;
    fingers.set(event.pointerId, place(event));
    spread = 0;
  });
  canvas.addEventListener('pointermove', event => {
    const at = place(event);
    const from = fingers.get(event.pointerId);
    if (!from) {
      if (event.pointerType === 'mouse') {
        const under = creatureAt(at.x, at.y, 3);
        nameStays = false;
        if (under !== hovered || chosen) hover(under);
      }
      return;
    }
    fingers.set(event.pointerId, at);
    travelled += Math.hypot(at.x - from.x, at.y - from.y);
    if (fingers.size === 1) {
      if (travelled > 6) look(-(at.x - from.x) * .0042, (at.y - from.y) * .0034);
    } else {
      const [a, b] = [...fingers.values()];
      const apart = Math.hypot(a.x - b.x, a.y - b.y);
      if (spread) zoom(spread / Math.max(1, apart));
      spread = apart;
      travelled = 99;
    }
    draw();
  });
  function lift(event) {
    fingers.delete(event.pointerId);
    spread = 0;
  }
  // On the click and not on the lift before it: a dialog opened by the lift would be under the finger
  // in time to take the click itself.
  canvas.addEventListener('click', event => {
    if (travelled > 6) return;
    const at = place(event);
    const creature = creatureAt(at.x, at.y, pressedWith === 'mouse' ? 4 : 14);
    if (creature) press(creature, pressedWith !== 'mouse');
    else if (chosen) choose(null);
    else startle(at.x, at.y);
    draw();
  });
  canvas.addEventListener('pointerup', lift);
  canvas.addEventListener('pointercancel', lift);
  canvas.addEventListener('pointerleave', () => { if (!fingers.size) hover(null); });
  canvas.addEventListener('wheel', event => {
    if (small) return;
    event.preventDefault();
    zoom(Math.exp(clamp(event.deltaY, -120, 120) * .0016));
    draw();
  }, { passive: false });
  // By keyboard, while nothing else has it: the arrows, or W, A, S and D, go in and out and turn the eye.
  const strides = { arrowup: [.82, 0], w: [.82, 0], arrowdown: [1.22, 0], s: [1.22, 0], arrowleft: [1, .14], a: [1, .14], arrowright: [1, -.14], d: [1, -.14] };
  document.addEventListener('keydown', event => {
    const stride = strides[event.key.toLowerCase()];
    if (!stride || !active || paused || small || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.target !== document.body && !root.contains(event.target) || document.querySelector('dialog[open]')) return;
    event.preventDefault();
    if (stride[1]) look(stride[1], 0);
    else zoom(stride[0]);
    draw();
  });
  // --- specimens by keyboard -------------------------------------------------------------------
  // The water is a picture to a screen reader and out of reach of the keyboard, so each specimen also has
  // a button that is not seen. While one has the focus, its specimen shows its name and lights up.
  function drawList(records) {
    list.replaceChildren(...records.map(record => {
      const item = document.createElement('li');
      const button = document.createElement(small ? 'a' : 'button');
      button.dataset.id = record.id;
      button.textContent = specimenName(record) + (small ? ' 상세 보기' : '');
      if (small) button.href = specimenHref(record, habitat);
      else {
        button.type = 'button';
        button.setAttribute('aria-pressed', 'false');
      }
      const own = () => creatures.find(one => one.record.id === record.id);
      if (!small) button.addEventListener('click', () => {
        const creature = own();
        if (creature) creature === chosen ? open(creature) : press(creature, true);
      });
      button.addEventListener('focus', () => {
        hover(own() ?? null, true);
        draw();
      });
      button.addEventListener('blur', () => {
        hover(null);
        draw();
      });
      item.append(button);
      return item;
    }));
  }

  // --- each frame ------------------------------------------------------------------------------
  function resize() {
    const box = root.getBoundingClientRect();
    if (!box.width || !box.height) return;
    width = box.width;
    height = box.height;
    camera.aspect = width / height;
    const upright = camera.aspect < 1;
    camera.fov = upright ? 60 : 48;
    camera.updateProjectionMatrix();
    const before = home;
    home = upright ? 7.4 : 7.8;
    if (!chosen && Math.abs(want.reach - before) < .01) want.reach = view.reach = home;
    // Specimens keep to the part of the tank that is in view.
    const half = Math.tan(camera.fov * Math.PI / 360) * camera.aspect * home;
    room = { x: clamp(half * .95, 1.5, 5.2), near: upright ? 1.6 : 2.1, far: roamFar, slope: half / home };
    renderer.setSize(width, height, false);
    setPixels();
    draw();
  }

  let slow = 0;
  let counted = 0;
  function keepPace(elapsed) {
    // On a device that cannot keep up, fewer pixels first, then no shadows.
    slow += elapsed;
    if (++counted < 50) return;
    const average = slow / counted;
    slow = counted = 0;
    if (average < 30) return;
    if (sharpness > 1) {
      sharpness = Math.max(1, sharpness * .8);
      renderer.setPixelRatio(sharpness);
      renderer.setSize(width, height, false);
      setPixels();
    } else if (sun.castShadow) sun.castShadow = false;
  }

  function paint(time) {
    frame = 0;
    if (!active || paused || document.hidden) return;
    const elapsed = lastTime ? time - lastTime : 16;
    // Drawing in software takes the same processor the page runs on, so it leaves time between frames.
    if (modest && lastTime && elapsed < Math.max(80, cost * 2.5)) {
      draw();
      return;
    }
    const began = performance.now();
    const delta = Math.min(.05, elapsed / 1000);
    if (lastTime && elapsed < 250) keepPace(elapsed);
    lastTime = time;
    // Every tank on the page draws with the same uniforms, so each puts its own time and water in first.
    if (!still.matches) clock += delta;
    shared.uTime.value = clock;
    pourWater(habitat, daylight);
    turnToTime(delta);
    if (!still.matches) {
      if (feeding) tendFood(delta);
      for (const creature of creatures) live(creature, delta);
    } else for (const creature of creatures) creature.uniforms.uChosen.value = creature === chosen || creature === hovered ? 1 : 0;
    aim(delta);
    const shown = named();
    if (shown) placeName(shown);
    renderer.render(scene, camera);
    cost = performance.now() - began;
    if (!still.matches) draw();
    else if (Math.abs(view.turn - want.turn) + Math.abs(view.rise - want.rise) + Math.abs(view.reach - want.reach) + view.focus.distanceTo(want.focus) > .002) draw();
  }

  function draw() {
    if (!active || paused || frame || document.hidden) return;
    frame = requestAnimationFrame(paint);
  }

  canvas.addEventListener('webglcontextlost', event => {
    event.preventDefault();
    root.dispatchEvent(new Event('deeptanklost'));
  });
  document.addEventListener('visibilitychange', () => {
    lastTime = 0;
    draw();
  });
  still.addEventListener('change', () => {
    lastTime = 0;
    endFeeding();
    draw();
  });
  parent.prepend(root);
  new ResizeObserver(resize).observe(root);

  let filled = Promise.resolve();
  async function refill() {
    wait.hidden = false;
    root.removeAttribute('data-ready');
    // Let the words be seen before the work that holds the page up.
    await new Promise(resolve => setTimeout(resolve, 30));
    enterHabitat(habitat);
    resize();
    await fillTank();
    await renderer.compileAsync(scene, camera);
    wait.hidden = true;
    root.dataset.ready = habitat;
    lastTime = 0;
    draw();
  }
  function queueRefill() {
    const key = habitat;
    filled = filled.then(() => (active && key === habitat ? refill() : undefined));
    return filled;
  }

  return {
    root,
    feed,
    get active() { return active; },
    get chosen() { return Boolean(chosen); },
    release: () => choose(null),
    // Whether the eye has gone into the tank, and the way back to the glass.
    get away() { return walk.z < 0; },
    comeBack() {
      walk = { x: 0, z: 0 };
      root.dataset.gone = '0.0';
      Object.assign(want, { turn: 0, rise: .17, reach: home });
      draw();
    },
    // Builds a habitat ahead of its specimens, while the page still waits for them.
    async prepare(key) {
      pourWater(key, daylight);
      const { land, water } = habitatOf(key);
      await Promise.all([land.group, water.group].map(group => renderer.compileAsync(group, camera, scene)));
    },
    show(key) {
      const change = key !== habitat || !active;
      habitat = key;
      active = true;
      root.hidden = false;
      if (!small) root.setAttribute('aria-label', names[key] + ' 수조');
      return change ? queueRefill() : filled;
    },
    // The light of the time of day. It changes before the eyes of whoever watches the tank, and has already
    // changed when nobody did. `byHand` is for one who is moving it, and is to see it follow.
    setTime(value, byHand = false) {
      time = value;
      turning = byHand ? .4 : 2;
      tellTime();
      if (!active) daylight = { ...time };
      draw();
    },
    // Out of sight, the tank keeps everything as it is and only stops drawing.
    pause(value) {
      paused = value;
      lastTime = 0;
      draw();
    },
    hide() {
      active = false;
      endFeeding();
      choose(null);
      root.hidden = true;
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      lastTime = 0;
    },
    setStock(next) {
      const signature = records => (records ?? []).map(record => record.id + ':' + (record.revision ?? '')).join();
      const changed = signature(next[habitat]) !== signature(stock.get(habitat));
      for (const key of Object.keys(names)) stock.set(key, next[key] ?? []);
      return active && changed ? queueRefill() : filled;
    },
    find(id) {
      const creature = creatures.find(one => one.record.id === id);
      if (creature) choose(creature, true);
    },
  };
}
