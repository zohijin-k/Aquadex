import assert from 'node:assert/strict';
import { test } from 'node:test';
import { specimenFields } from '../worker/validation/specimen.js';
import { RequestError } from '../worker/validation/request-error.js';

// Only the header is read during validation. Image decoding belongs to the editor.
const body = {
  sprite: 'data:image/png;base64,iVBORw0KGgo=',
  displaySize: 100,
  headDirection: 'none',
  details: { name: 'Sample', scientific: '', taxonomy: [], traits: [] },
};

test('an omitted collector survives an edit but an explicit empty value clears it', () => {
  const previous = { details: { collector: 'Editor' } };
  const cleared = { ...body, details: { ...body.details, collector: '' } };
  assert.equal(specimenFields(body, { previous }).details.collector, 'Editor');
  assert.equal(specimenFields(cleared, { previous }).details.collector, '');
});

test('impossible collection dates and mismatched image signatures share the request error type', () => {
  for (const input of [
    { ...body, details: { ...body.details, collectedOn: '2026-02-29' } },
    { ...body, sprite: 'data:image/webp;base64,iVBORw0KGgo=' },
  ]) {
    assert.throws(() => specimenFields(input), error => error instanceof RequestError && error.status === 400);
  }
});
