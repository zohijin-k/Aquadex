import assert from 'node:assert/strict';
import test from 'node:test';
import { depthCost, keptOut, roamFar, roamFront, roamWidth, towardEye, turnedToward, walked, walkFar } from '../public/tank3d-explore.js';

test('the eye goes into the tank the way it looks, stops at the far end, and comes back out to where it began', () => {
  let spot = { x: 0, z: 0 };
  spot = walked(spot, 0, 4);
  assert.deepEqual(spot, { x: 0, z: -4 });
  // Looking to the left, it goes back and to the left, but not out of the wedge that opens from the glass.
  spot = walked(spot, .9, 3);
  assert.ok(spot.x < -2 && spot.z < -5, JSON.stringify(spot));
  assert.ok(Math.abs(walked({ x: 0, z: -2 }, 1.05, 30).x) <= 7);
  for (let step = 0; step < 40; step++) spot = walked(spot, .9, 1);
  assert.equal(spot.z, walkFar);
  assert.ok(Math.abs(spot.x) <= 7);
  // However it turned on the way, going back ends at the middle of the glass.
  for (const turn of [0, .9, -1.05, .3]) for (let step = 0; step < 40; step++) spot = walked(spot, turn, -1);
  assert.deepEqual(spot, { x: 0, z: 0 });
  assert.deepEqual(walked({ x: 0, z: 0 }, .7, -3), { x: 0, z: 0 }, 'no further out than the glass');
});

test('specimens have more room to either side the further back they are, and a goal far back costs more', () => {
  assert.equal(roamWidth(1, 4.2), 4.2);
  assert.equal(roamWidth(roamFront, 4.2), 4.2);
  assert.equal(roamWidth(roamFar, 4.2), 8.2);
  assert.ok(roamWidth(-8, 4.2) > 4.2 && roamWidth(-8, 4.2) < 8.2);
  assert.equal(depthCost(0), 0);
  assert.equal(depthCost(roamFront), 0);
  assert.ok(depthCost(-6) > 0 && depthCost(roamFar) > depthCost(-6));
});

test('the eye is kept out of rocks', () => {
  const rocks = [{ x: 0, z: -10, radius: 3 }, { x: 8, z: -4, radius: 1 }];
  assert.deepEqual(keptOut({ x: 5, z: -10 }, rocks), { x: 5, z: -10 }, 'left alone outside them');
  const pushed = keptOut({ x: 1, z: -10 }, rocks);
  assert.ok(Math.abs(Math.hypot(pushed.x, pushed.z + 10) - 3.35) < 1e-9 && pushed.x > 0, JSON.stringify(pushed));
  const middle = keptOut({ x: 0, z: -10 }, rocks);
  assert.ok(Math.abs(middle.z + 6.65) < 1e-9 && middle.x === 0, JSON.stringify(middle));
});

test('something that faces the eye turns to it the short way round, wherever the eye has gone', () => {
  const close = (a, b) => Math.abs(a - b) < 1e-9;
  // Straight at the glass from the middle, and across the tank toward an eye at its side.
  assert.ok(close(towardEye({ x: 0, z: -2 }, { x: 0, z: 7.8 }), 0));
  assert.ok(close(towardEye({ x: -3, z: 0 }, { x: 4, z: 7 }), Math.PI / 4));
  // An eye that has walked in past it and looks back is behind it.
  assert.ok(close(Math.abs(towardEye({ x: 0, z: -2 }, { x: 0, z: -9 })), Math.PI));
  assert.ok(close(turnedToward(0, 1, .5), .5));
  // From just short of half a turn one way to just past it: a little further on, not all the way back round.
  const turned = turnedToward(3, -3, 1);
  assert.ok(close(turned, 2 * Math.PI - 3), String(turned));
  assert.ok(close(turnedToward(-3, 3, .5), -3 - (2 * Math.PI - 6) / 2));
});
