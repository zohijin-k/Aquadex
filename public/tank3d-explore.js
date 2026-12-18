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
