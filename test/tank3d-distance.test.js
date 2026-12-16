import assert from 'node:assert/strict';
import test from 'node:test';
import { distances } from '../public/tank3d-distance.js';

test('every cell is told how far the nearest marked one is, and which that is', () => {
  let state = 11;
  const random = () => (state = (state * 16807) % 2147483647) / 2147483647;
  for (const [width, height, share] of [[1, 1, 1], [1, 9, .3], [9, 1, .3], [23, 17, .02], [31, 12, .3], [14, 29, .9]]) {
    const marked = Uint8Array.from({ length: width * height }, () => (random() < share ? 1 : 0));
    marked[Math.floor(random() * marked.length)] = 1;
    const { distance, nearest } = distances(marked, width, height);
    for (let i = 0; i < marked.length; i++) {
      let least = Infinity;
      for (let j = 0; j < marked.length; j++) {
        if (marked[j]) least = Math.min(least, Math.hypot(i % width - j % width, Math.floor(i / width) - Math.floor(j / width)));
      }
      assert.ok(Math.abs(distance[i] - least) < 1e-9);
      assert.equal(marked[nearest[i]], 1);
      assert.ok(Math.abs(Math.hypot(i % width - nearest[i] % width, Math.floor(i / width) - Math.floor(nearest[i] / width)) - least) < 1e-9);
    }
  }
  const { distance, nearest } = distances(new Uint8Array(12), 4, 3);
  assert.ok(distance.every(value => value > 1000), 'with nothing marked, everything is far away');
  assert.deepEqual([...nearest], [...Array(12).keys()]);
});
