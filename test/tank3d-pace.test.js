import assert from 'node:assert/strict';
import test from 'node:test';
import { keepPace, qualitySteps } from '../public/tank3d-pace.js';

// Runs frames for a time, each as long as `cost` says for the quality of the moment.
function device(top, shadows = true) {
  const steps = qualitySteps(top, shadows);
  const pace = keepPace(steps);
  const seen = { now: steps[0], changes: 0, steps };
  seen.run = (seconds, cost) => {
    for (let time = 0; time < seconds * 1000;) {
      const elapsed = typeof cost === 'function' ? cost(seen.now) : cost;
      time += elapsed;
      const next = pace(elapsed);
      if (next) {
        seen.now = next;
        seen.changes++;
      }
    }
    return seen.now;
  };
  return seen;
}

test('quality goes down in small steps to one pixel a point, and shadows go last', () => {
  const steps = qualitySteps(1.75, true);
  assert.deepEqual(steps.map(step => step.shadows), [true, true, true, true, false]);
  assert.deepEqual(steps.map(step => Number(step.sharpness.toFixed(2))), [1.75, 1.4, 1.12, 1, 1]);
  assert.deepEqual(qualitySteps(1, true), [{ sharpness: 1, shadows: true }, { sharpness: 1, shadows: false }]);
  // Drawn by the processor alone, there is nothing left to give up.
  assert.deepEqual(qualitySteps(.5, false), [{ sharpness: .5, shadows: false }]);
});

test('a device busy for a moment gets its full quality back', () => {
  const phone = device(1.75);
  phone.run(20, 16.7);
  assert.equal(phone.changes, 0);
  phone.run(15, 50);
  assert.deepEqual(phone.now, phone.steps.at(-1));
  phone.run(3, 16.7);
  assert.deepEqual(phone.now, phone.steps.at(-1), 'not before it has kept up for a while');
  phone.run(30, 16.7);
  assert.deepEqual(phone.now, phone.steps[0]);
});

test('a device that cannot draw it all settles instead of going back and forth', () => {
  const weak = device(2);
  weak.run(600, step => (step.sharpness > 1.3 ? 36 : 16.7));
  assert.ok(weak.now.sharpness <= 1.3 && weak.now.sharpness > 1);
  assert.ok(weak.changes <= 16, weak.changes + ' changes in ten minutes');
  const before = weak.changes;
  weak.run(120, step => (step.sharpness > 1.3 ? 36 : 16.7));
  assert.ok(weak.changes - before <= 2);
});

test('frames neither slow nor easy change nothing', () => {
  const steady = device(1.75);
  steady.run(5, 50);
  const { now, changes } = steady;
  steady.run(60, 26);
  assert.equal(steady.now, now);
  assert.equal(steady.changes, changes);
});
