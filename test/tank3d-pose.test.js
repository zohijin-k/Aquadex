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

// A drawn crab: a broad body at (150, 120), with the limbs given, each a line from one point to another,
// 8 wide unless it says how wide.
const crab = (...limbs) => (x, y) => {
  if (((x - 150) / 60) ** 2 + ((y - 120) / 40) ** 2 < 1) return true;
  return limbs.some(([ax, ay, bx, by, wide = 8]) => {
    const along = Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2)));
    return Math.hypot(x - ax - along * (bx - ax), y - ay - along * (by - ay)) < wide / 2;
  });
};
const mirrored = limbs => limbs.flatMap(([ax, ay, bx, by, wide]) => [[ax, ay, bx, by, wide], [300 - ax, ay, 300 - bx, by, wide]]);

test('a crab photographed standing is told from one seen from above, and from one lying on a claw', () => {
  const eyes = mirrored([[135, 85, 133, 72]]);
  // From the front: eyes over the body, and legs down to the ground at both its sides, the far ones ending higher.
  const front = readStance(crab(...eyes, ...mirrored([[100, 130, 55, 200], [105, 140, 80, 188]])), 300, 300);
  assert.equal(front.standing, true, JSON.stringify(front));
  // From above: claws reach out ahead of it, and four legs to each of its sides, all of them in full.
  const spread = mirrored([[110, 95, 80, 25, 22], [95, 110, 15, 70, 12], [92, 120, 8, 115, 12], [95, 130, 15, 165, 12], [100, 140, 40, 200, 12]]);
  const above = readStance(crab(...spread), 300, 300);
  assert.equal(above.standing, false, JSON.stringify(above));
  // From the front with its claws held up: as much above the body, but only the legs at its sides to see.
  const raised = readStance(crab(...eyes, ...mirrored([[100, 110, 70, 35, 22], [100, 130, 55, 200, 12], [105, 140, 80, 188, 12]])), 300, 300);
  assert.equal(raised.standing, true, JSON.stringify(raised));
  assert.ok(raised.above > 1 && above.limbs > raised.limbs + .1, JSON.stringify([above, raised]));
  // One claw down at one side carries nothing.
  const lying = readStance(crab(...eyes, [190, 140, 235, 200]), 300, 300);
  assert.deepEqual([lying.footed, lying.standing], [false, false], JSON.stringify(lying));
  // Nor do claws held far out below it, as a crab seen from above has them when its picture is upside down.
  const reaching = readStance(crab(...mirrored([[110, 145, 90, 290], [95, 120, 30, 110]])), 300, 300);
  assert.equal(reaching.standing, false, JSON.stringify(reaching));
  // Seen from above with its claws held ahead and its legs folded in against it: few limbs to see and tips
  // as low at both sides, as one standing has, but close beside the body where no foot would be planted.
  const folded = readStance(crab(...mirrored([[115, 95, 105, 40, 22], [100, 135, 78, 185, 12], [95, 125, 72, 165, 12]])), 300, 300);
  assert.ok(folded.limbs < .47 && folded.below > .7 && folded.below < 2.5, JSON.stringify(folded));
  assert.deepEqual([folded.footed, folded.standing], [false, false], JSON.stringify(folded));
  // A crayfish seen from above is mostly body, with few of its legs showing past it, and lies as well.
  const crayfish = (x, y) => [[70, 150, 240, 150, 44], ...[-1, 1].flatMap(side => [[75, 150 + side * 12, 18, 150 + side * 34, 20],
    ...[105, 125, 145, 165].map(at => [at, 150 + side * 15, at + 12, 150 + side * 62, 7])])].some(([ax, ay, bx, by, wide]) => {
    const along = Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2)));
    return Math.hypot(x - ax - along * (bx - ax), y - ay - along * (by - ay)) < wide / 2;
  });
  for (const [way, shape] of [['head to the left', crayfish], ['head up', (x, y) => crayfish(y, 300 - x)]]) {
    const long = readStance(shape, 300, 300);
    assert.ok(long.limbs < .47 && long.long > 4 && !long.standing, way + ' ' + JSON.stringify(long));
  }
  assert.ok(raised.long < 4, JSON.stringify(raised));
  assert.equal(readStance(crab(), 300, 300).standing, false, 'no legs');
  assert.equal(readStance(() => false, 300, 300).standing, false, 'nothing there');
});

// A drawn crayfish seen from the side: a long body along x with its claw held out ahead at the left, four
// legs under it, and one feeler that reaches far up and back.
const profile = (x, y) => [[70, 150, 240, 150, 44], [75, 152, 18, 160, 20], [80, 138, 52, 70, 3],
  ...[105, 125, 145, 165].map(at => [at, 160, at + 8, 208, 7])].some(([ax, ay, bx, by, wide]) => {
  const along = Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2)));
  return Math.hypot(x - ax - along * (bx - ax), y - ay - along * (by - ay)) < wide / 2;
});

test('a crayfish photographed from the side has its legs told from its feeler, whichever way up it is', () => {
  const side = readPose(profile, 300, 300);
  // Not from above, since its legs are all on one side; the far reach of the feeler does not make it so.
  assert.ok(!side.fromAbove && side.balance < .35 && side.long > 3.4, JSON.stringify(side));
  assert.equal(readStance(profile, 300, 300).standing, false, 'not told by the rule for crabs');
  // Along x a quarter turn on is down the picture, where its legs are, and its head is toward -x.
  assert.ok(Math.abs(Math.sin(side.angle)) < .1 && Math.cos(side.angle) > 0, JSON.stringify(side));
  assert.deepEqual([side.beside, side.headAhead], [1, false], JSON.stringify(side));
  const upturned = readPose((x, y) => profile(x, 300 - y), 300, 300);
  assert.deepEqual([upturned.beside, upturned.headAhead, upturned.fromAbove], [-1, false, false], JSON.stringify(upturned));
});
