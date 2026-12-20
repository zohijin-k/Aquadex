// How far the tank goes on behind the glass: for the specimens, which wander into it, and for the eye,
// which can follow them in. Plain numbers, so that the rules can be tried without a tank.

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

// Specimens go this far back; the first stretch behind the glass, to `roamFront`, is where they start.
export const roamFar = -14;
export const roamFront = -3;

// How far to either side of the middle a specimen may be at depth `z`: `front` near the glass, and more
// the further back it is, where more of the ground is in view.
export function roamWidth(z, front) {
  return front + clamp((roamFront - z) / (roamFront - roamFar), 0, 1) * 4;
}

// What a goal that far back costs a specimen choosing where to go next. With it, about half of them are
// in the front stretch at any time and one in seven is far back.
export function depthCost(z) {
  return Math.max(0, roamFront - z) * .08;
}

// What a specimen keeps near: one that walks likes stones, and goes to stand against one, and one that swims
// likes weed, and goes in among its leaves. Either is a circle on the ground, `radius` across from its middle,
// and a stand of weed is `height` tall as well.

// A place against a stone for a walker to stand, `reach` being how far its own body keeps it off: on the side
// toward the glass more often than behind the stone, where it would not be seen.
export function besideStone({ x, z, radius }, reach, random = Math.random) {
  const angle = (random() * 1.5 - .25) * Math.PI;
  const away = radius + reach * (.85 + random() * .3);
  return { x: x + Math.cos(angle) * away, z: z + Math.sin(angle) * away };
}

// A place among the leaves of a stand of weed for a swimmer, `up` being how far over the ground: no higher
// than its shorter leaves reach, and toward the glass more often than behind it.
export function amongLeaves({ x, z, radius, height }, random = Math.random) {
  const angle = (random() * 1.5 - .25) * Math.PI;
  const away = Math.sqrt(random()) * radius * .85;
  return { x: x + Math.cos(angle) * away, z: z + Math.sin(angle) * away * .7, up: (.2 + random() * .5) * height };
}

// One of the `haunts` to go to next: those behind the first stretch are chosen less often the further back
// they are, where a specimen is small to the eye, so that liking them does not take it out of sight.
export function nearHaunt(haunts, random = Math.random) {
  const weights = haunts.map(({ z }) => Math.exp(-Math.max(0, roamFront - z) * 1.1));
  let left = random() * weights.reduce((sum, weight) => sum + weight, 0);
  return haunts.find((_, i) => (left -= weights[i]) <= 0) ?? haunts.at(-1);
}

// How much a place is to a specimen's liking: 1 against a stone or within a stand of weed, and nothing `fade`
// further off. `up` is how far over the ground the place is, which counts once it is over the weed.
export function liking(haunts, { x, z, up = 0 }, reach = 0, fade = 1.2) {
  let most = 0;
  for (const haunt of haunts) {
    const beside = Math.max(0, Math.hypot(x - haunt.x, z - haunt.z) - haunt.radius - reach);
    most = Math.max(most, 1 - (beside + Math.max(0, up - (haunt.height ?? Infinity))) / fade);
  }
  return most;
}

// What that liking is worth to a specimen choosing where to go next, less of it the further back the place
// is. With this and `nearHaunt`, as many of them are in the first stretch as when they liked nothing.
export function likingWorth(z) {
  return 1.1 / (1 + Math.max(0, roamFront - z) * .3);
}

// The eye looks over a point on the ground, which is at the middle of the glass until it goes in. It goes
// `distance` the way the eye looks, `turn` being 0 straight back, and no further than `walkFar`. It keeps to
// a wedge that opens from where it began, so that going back out always ends there.
export const walkFar = -15;
export function walked({ x, z }, turn, distance) {
  const deep = clamp(z - Math.cos(turn) * distance, walkFar, 0);
  const aside = Math.min(7, -deep * .9);
  return { x: clamp(x - Math.sin(turn) * distance, -aside, aside) + 0, z: deep + 0 };
}

// The eye, moved out of any rock it would be inside. `obstacles` are circles on the ground.
export function keptOut(eye, obstacles, margin = .35) {
  for (const { x, z, radius } of obstacles) {
    const dx = eye.x - x;
    const dz = eye.z - z;
    const away = Math.hypot(dx, dz);
    const least = radius + margin;
    if (away >= least) continue;
    // From its very middle there is no way that is nearer, so it comes out toward the glass.
    eye.x = x + (away > 1e-6 ? dx / away : 0) * least;
    eye.z = z + (away > 1e-6 ? dz / away : 1) * least;
  }
  return eye;
}

// Which way something at `place` turns to face the eye: about the upright, 0 being toward the glass.
export function towardEye(place, eye) {
  return Math.atan2(eye.x - place.x, eye.z - place.z);
}

// `yaw` turned by `share` of the way to `target`, the short way round.
export function turnedToward(yaw, target, share) {
  return yaw + Math.atan2(Math.sin(target - yaw), Math.cos(target - yaw)) * share;
}
