import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { staleStamps } from '../tools/stamp.mjs';

test('every file?v= reference under public/ matches the file it names', () => {
  assert.deepEqual(staleStamps(fileURLToPath(new URL('../public/', import.meta.url))), []);
});
