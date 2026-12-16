import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { staleStamps } from '../tools/stamp.mjs';

test('every file?v= reference under public/ matches the file it names', () => {
  assert.deepEqual(staleStamps(fileURLToPath(new URL('../public/', import.meta.url))), []);
});

test('every page names the picture that messengers show beside a shared link', () => {
  for (const page of ['index', 'lab', 'specimen', 'convert', 'mine']) {
    const html = readFileSync(new URL(`../public/${page}.html`, import.meta.url), 'utf8');
    const [, url] = html.match(/<meta property="og:image" content="([^"]+)">/) ?? [];
    // Messengers take whole addresses only.
    assert.match(url ?? '', /^https:\/\/aquadex-three\.vercel\.app\/assets\/share\.jpg\?v=[0-9a-f]{12}$/, page);
  }
  const picture = readFileSync(new URL('../public/assets/share.jpg', import.meta.url));
  assert.deepEqual([...picture.subarray(0, 2)], [0xff, 0xd8], 'a JPEG, which every messenger reads');
  assert.ok(picture.length < 600_000, 'small enough for messengers');
});
