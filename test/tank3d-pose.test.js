import assert from 'node:assert/strict';
import test from 'node:test';
import { readPose } from '../public/tank3d-pose.js';

// A drawn shrimp: a tapering body along x, legs where `legs` says, feelers ahead of the head at x = 60.
const shrimp = ({ legs, bend = 0 }) => (x, y) => {
  const spine = 150 + bend * ((x - 170) / 110) ** 2;
  const off = y - spine;
  if (x >= 60 && x <= 280 && Math.abs(off) < 22 - (x - 60) * .05) return true;
  if (x > 20 && x < 60 && Math.abs(Math.abs(off) - 10) < 2) return true;
  const leg = x > 70 && x < 150 && x % 16 < 4 && Math.abs(off) < 70;
  return leg && (legs === 'both' || off > 0);
};
const turned = (solid, angle) => (x, y) => {
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  return solid(150 + (x - 150) * c + (y - 150) * s, 150 - (x - 150) * s + (y - 150) * c);
};

test('a shrimp photographed from above is told from one seen from the side, with its head found', () => {
  for (const angle of [0, .5, Math.PI / 2, 2.4, Math.PI, 4]) {
    const pose = readPose(turned(shrimp({ legs: 'both' }), angle), 300, 300);
    assert.equal(pose.fromAbove, true, `from above at ${angle}`);
    const way = pose.angle + (pose.headAhead ? 0 : Math.PI);
    // Its head was drawn toward -x, then turned by `angle`.
    assert.ok(Math.cos(way - angle - Math.PI) > .98, `head at ${angle}`);
  }
  assert.equal(readPose(shrimp({ legs: 'below' }), 300, 300).fromAbove, false, 'legs on one side');
  assert.equal(readPose(shrimp({ legs: 'both', bend: 70 }), 300, 300).fromAbove, false, 'curled up');
  assert.equal(readPose(() => false, 300, 300).fromAbove, false, 'nothing there');
});
