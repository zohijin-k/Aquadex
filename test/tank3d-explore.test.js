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

test('a walker goes to stand against a stone and a swimmer in among weed, by the glass sooner than far back', async () => {
  const { amongLeaves, besideStone, liking, likingWorth, nearHaunt } = await import('../public/tank3d-explore.js');
  let seed = 7;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const close = (a, b) => Math.abs(a - b) < 1e-9;
  const stone = { x: 2, z: -4, radius: 1 };
  let shown = 0;
  for (let i = 0; i < 400; i++) {
    const spot = besideStone(stone, .4, random);
    const away = Math.hypot(spot.x - stone.x, spot.z - stone.z);
    assert.ok(away > 1.33 && away < 1.47, String(away));
    assert.equal(liking([stone], spot, .4 * 1.15), 1);
    shown += Number(spot.z > stone.z);
  }
  // More often on the side toward the glass, where it is seen, than behind the stone.
  assert.ok(shown > 240 && shown < 400, String(shown));
  const weed = { x: -1, z: -2, radius: .5, height: 1.2 };
  for (let i = 0; i < 400; i++) {
    const spot = amongLeaves(weed, random);
    assert.ok(Math.hypot(spot.x - weed.x, (spot.z - weed.z) / .7) <= .5 * .85 + 1e-9, JSON.stringify(spot));
    assert.ok(spot.up >= .2 * 1.2 && spot.up <= .7 * 1.2, JSON.stringify(spot));
    assert.equal(liking([weed], spot), 1);
  }
  // The liking is gone a little way off, and over the top of the weed as beside it.
  assert.ok(close(liking([stone], { x: 2, z: -2.4 }), .5));
  assert.ok(close(liking([stone], { x: 2, z: -2 }, .4), .5), 'its own body keeps a walker that far off');
  assert.ok(close(liking([weed], { x: -1, z: -2, up: 1.8 }), .5));
  assert.equal(liking([stone, weed], { x: 9, z: 3 }), 0);
  assert.equal(liking([], { x: 0, z: 0 }), 0);
  // Of what it likes, it goes to what is in the first stretch far sooner than to what lies behind.
  const haunts = [{ z: -1 }, { z: roamFront }, { z: -8 }];
  const chosen = [0, 0, 0];
  for (let i = 0; i < 1000; i++) chosen[haunts.indexOf(nearHaunt(haunts, random))]++;
  assert.ok(chosen[0] > 400 && chosen[1] > 400 && chosen[2] < 20, String(chosen));
  assert.equal(nearHaunt([haunts[2]], random), haunts[2]);
  assert.equal(likingWorth(0), likingWorth(roamFront));
  assert.ok(likingWorth(roamFar) < likingWorth(roamFront) / 3 && likingWorth(-6) < likingWorth(roamFront));
});

test('each habitat has a stone and a tuft of weed by the glass where a narrow screen shows them', async () => {
  const { buildHabitat } = await import('../public/tank3d-scenery.js');
  // What a tall phone shows of the first stretch: about a body's width and a half to either side.
  const shown = ({ x, z }) => Math.abs(x) < 1.6 + .5 && z > roamFront && z < 1.6;
  for (const habitat of ['freshwater', 'brackish', 'marine']) {
    const { obstacles, stones, weeds } = buildHabitat(habitat);
    assert.ok(stones.filter(shown).length >= 2, habitat + ' stones');
    assert.ok(weeds.filter(shown).length >= 2, habitat + ' weeds');
    // Whatever a walker goes to stand against is something it also goes around.
    for (const { x, z, radius } of stones) assert.ok(obstacles.some(other => other.x === x && other.z === z && other.radius === radius), habitat);
    for (const { radius, height } of weeds) assert.ok(radius > 0 && height > 0, habitat);
  }
});
