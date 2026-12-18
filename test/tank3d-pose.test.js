import assert from 'node:assert/strict';
import test from 'node:test';
import { readPose, readStance } from '../public/tank3d-pose.js';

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

// A drawn crab: a broad body at (150, 120), with the limbs given, each a line from one point to another.
const crab = (...limbs) => (x, y) => {
  if (((x - 150) / 60) ** 2 + ((y - 120) / 40) ** 2 < 1) return true;
  return limbs.some(([ax, ay, bx, by]) => {
    const along = Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2)));
    return Math.hypot(x - ax - along * (bx - ax), y - ay - along * (by - ay)) < 4;
  });
};
const mirrored = limbs => limbs.flatMap(([ax, ay, bx, by]) => [[ax, ay, bx, by], [300 - ax, ay, 300 - bx, by]]);

test('a crab photographed standing is told from one seen from above, and from one lying on a claw', () => {
  const eyes = mirrored([[135, 85, 133, 72]]);
  // From the front: eyes over the body, and legs down to the ground at both its sides, the far ones ending higher.
  const front = readStance(crab(...eyes, ...mirrored([[100, 130, 55, 200], [105, 140, 80, 188]])), 300, 300);
  assert.equal(front.standing, true, JSON.stringify(front));
  // From above: claws reach out ahead of it, and legs to its sides.
  const above = readStance(crab(...mirrored([[110, 95, 90, 30], [95, 120, 30, 100], [95, 130, 30, 160], [100, 140, 50, 195]])), 300, 300);
  assert.equal(above.standing, false, JSON.stringify(above));
  // One claw down at one side carries nothing.
  const lying = readStance(crab(...eyes, [190, 140, 235, 200]), 300, 300);
  assert.deepEqual([lying.footed, lying.standing], [false, false], JSON.stringify(lying));
  // Nor do claws held far out below it, as a crab seen from above has them when its picture is upside down.
  const reaching = readStance(crab(...mirrored([[110, 145, 90, 290], [95, 120, 30, 110]])), 300, 300);
  assert.equal(reaching.standing, false, JSON.stringify(reaching));
  assert.equal(readStance(crab(), 300, 300).standing, false, 'no legs');
  assert.equal(readStance(() => false, 300, 300).standing, false, 'nothing there');
});
