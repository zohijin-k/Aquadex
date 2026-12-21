// Rows and photo files live in two stores that cannot share a transaction. These tests break the
// work between them at each step — an upload fails, a database reply is lost, the same request comes
// twice, two requests race — and check afterwards that every stored file is referenced by a row and
// every reference points at a stored file.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { accounts, startFixture } from './fixture.js';

const first = await readFile(new URL('../public/assets/specimens/paucidens.png', import.meta.url));
const second = await readFile(new URL('../public/assets/specimens/macrodactylus.png', import.meta.url));
const dataURL = bytes => 'data:image/png;base64,' + bytes.toString('base64');

function specimen(name = '일관성 표본') {
  return {
    id: randomUUID(), tank: 'brackish', headDirection: 'left', displaySize: 100,
    sprite: dataURL(first), photo: dataURL(first), detailPhoto: dataURL(second), cutout: dataURL(first),
    details: { name, scientific: 'Example species', taxonomy: ['Caridea'], traits: ['동정 포인트'] },
  };
}

async function open(t) {
  const fixture = await startFixture(t);
  const cookie = await fixture.login(accounts.alice);
  const { api, db, objects, faults } = fixture;
  // The API logs each failure it recovers from; the tests cause them on purpose.
  const logged = [];
  t.mock.method(console, 'error', (...values) => logged.push(values.join(' ')));

  const call = (path, method, data, headers) => api(path, { cookie, method, data, headers });
  const create = data => call('specimens', 'POST', data);
  const update = (data, changes) => call('specimens/' + data.id, 'PUT', { ...data, cutout: undefined, ...changes });
  const remove = (id, revision) => call('specimens/' + id, 'DELETE', undefined, { 'If-Match': revision });
  const list = async () => Object.values(await (await call('specimens')).json()).flat();
  const record = async id => (await list()).find(item => item.id === id);

  // What the two stores hold against each other.
  async function stores() {
    const { rows } = await db.query('SELECT * FROM specimens');
    const referenced = new Set();
    for (const row of rows) {
      if (row.deleted) {
        assert.deepEqual([row.sprite, row.metadata, row.original_key, row.detail_key, row.gallery_keys], ['', '', null, null, null]);
        continue;
      }
      const keys = [row.original_key, row.detail_key, JSON.parse(row.metadata).cutoutKey, ...JSON.parse(row.gallery_keys ?? '[]')];
      for (const key of keys.filter(Boolean)) referenced.add(key.split('/').at(-1));
    }
    return {
      rows: rows.filter(row => !row.deleted).length,
      files: objects.size,
      orphanFiles: [...objects.keys()].filter(key => !referenced.has(key)),
      missingFiles: [...referenced].filter(key => !objects.has(key)),
    };
  }
  const consistent = async (rows, files) => assert.deepEqual(await stores(), { rows, files, orphanFiles: [], missingFiles: [] });

  return { ...fixture, cookie, call, create, update, remove, list, record, stores, consistent, faults, logged };
}

const storageDown = method => (used, key) => used === method ? new Response(null, { status: 503 }) : undefined;

test('a specimen whose upload fails part-way leaves neither a row nor a file', async t => {
  const { create, consistent, faults, record } = await open(t);
  const data = specimen();
  let uploads = 0;
  faults.storage = method => method === 'POST' && ++uploads === 2 ? new Response(null, { status: 503 }) : undefined;
  assert.equal((await create(data)).status, 500);
  assert.equal(uploads, 2, 'the third photo is not sent once the second has failed');
  await consistent(0, 0);

  // Nothing was half-saved, so the same request simply works once the storage is back.
  faults.storage = null;
  assert.equal((await create(data)).status, 201);
  await consistent(1, 3);
  assert.ok(await record(data.id));
});

test('a specimen whose row cannot be written leaves no file behind', async t => {
  const { create, consistent, faults } = await open(t);
  faults.database = (phase, sql) => {
    if (phase === 'before' && sql.startsWith('INSERT INTO specimens')) throw new Error('connection lost');
  };
  assert.equal((await create(specimen())).status, 500);
  faults.database = null;
  await consistent(0, 0);
});

test('a row written just before its reply was lost keeps its files, and sending the request again adds nothing', async t => {
  const { create, consistent, faults, list } = await open(t);
  const data = specimen();
  faults.database = (phase, sql) => {
    if (phase === 'after' && sql.startsWith('INSERT INTO specimens')) throw new Error('reply lost');
  };
  assert.equal((await create(data)).status, 500);
  faults.database = null;
  await consistent(1, 3);

  assert.equal((await create(data)).status, 200);
  assert.equal((await list()).length, 1);
  await consistent(1, 3);
});

test('the same new specimen sent twice at once is stored once', async t => {
  const { create, consistent, list } = await open(t);
  const data = specimen();
  const statuses = (await Promise.all([create(data), create(data), create(data)])).map(response => response.status).sort();
  assert.deepEqual(statuses, [200, 200, 201]);
  assert.equal((await list()).length, 1);
  // The requests that lost the race uploaded their photos first; those copies are taken back out.
  await consistent(1, 3);
});

test('an update whose upload fails changes nothing', async t => {
  const { create, update, record, consistent, faults, call } = await open(t);
  const data = specimen();
  await create(data);
  const before = await record(data.id);
  let uploads = 0;
  faults.storage = method => method === 'POST' && ++uploads === 2 ? new Response(null, { status: 503 }) : undefined;
  const failed = await update(data, { revision: before.revision, gallery: [dataURL(second), dataURL(first)] });
  assert.equal(failed.status, 500);
  faults.storage = null;
  assert.deepEqual(await record(data.id), before);
  await consistent(1, 3);
  for (const path of [before.photo, before.cutout, ...before.gallery]) assert.equal((await call(path.slice(5))).status, 200);
});

test('an update written just before its reply was lost is finished: the photos it replaced go and the editor gets the revision', async t => {
  const { create, update, record, consistent, faults } = await open(t);
  const data = specimen();
  await create(data);
  const before = await record(data.id);
  faults.database = (phase, sql) => {
    if (phase === 'after' && sql.startsWith('UPDATE specimens SET sprite')) throw new Error('reply lost');
  };
  // The detail photo is dropped and a new one added: one old file to remove, one new file to keep.
  const lost = await update(data, { revision: before.revision, gallery: [1, dataURL(second)] });
  faults.database = null;
  // Reading the row back shows this request's revision, so the update is reported as saved.
  assert.equal(lost.status, 200);
  const after = await record(data.id);
  assert.equal((await lost.json()).revision, after.revision);
  assert.equal(after.gallery.length, 2);
  await consistent(1, 3);
  // A second copy of the same request, still carrying the old revision, is asked to reload.
  assert.equal((await update(data, { revision: before.revision, gallery: [1, dataURL(second)] })).status, 409);
  await consistent(1, 3);
});

test('an update whose reply was lost before it was written fails and leaves no new file', async t => {
  const { create, update, record, consistent, faults } = await open(t);
  const data = specimen();
  await create(data);
  const before = await record(data.id);
  faults.database = (phase, sql) => {
    if (phase === 'before' && sql.startsWith('UPDATE specimens SET sprite')) throw new Error('connection lost');
  };
  assert.equal((await update(data, { revision: before.revision, gallery: [1, dataURL(second)] })).status, 500);
  faults.database = null;
  assert.deepEqual(await record(data.id), before);
  await consistent(1, 3);
});

test('removing a specimen takes its row out of every reading and its files out of storage', async t => {
  const { create, update, remove, record, list, call, api, consistent } = await open(t);
  const kept = specimen('남는 표본');
  const gone = specimen('지울 표본');
  await create(kept);
  await create(gone);
  const share = await (await call('aquarium/share', 'POST')).json();
  const viewer = { headers: { 'X-Aquadex-Viewer': share.viewerToken } };
  const { revision, photo, cutout, gallery } = await record(gone.id);
  assert.equal((await api('viewer/photos/' + revision + '/0', viewer)).status, 200);

  assert.equal((await remove(gone.id, revision)).status, 200);
  // Straight afterwards: the list, the shared view, each photo and each further change.
  assert.deepEqual((await list()).map(item => item.id), [kept.id]);
  const shared = await (await api('viewer', viewer)).json();
  assert.deepEqual(shared.stock.brackish.map(item => item.details.name), ['남는 표본']);
  for (const path of [photo, cutout, ...gallery]) assert.equal((await call(path.slice(5))).status, 404);
  assert.equal((await api('viewer/photos/' + revision + '/0', viewer)).status, 404);
  assert.equal((await remove(gone.id, revision)).status, 404);
  assert.equal((await update(gone, { revision })).status, 404);
  // The identifier is not handed out again: an old tab cannot bring the specimen back.
  assert.equal((await create(gone)).status, 409);
  await consistent(1, 3);
});

test('a removal written just before its reply was lost still removes the files', async t => {
  const { create, remove, record, consistent, faults } = await open(t);
  const data = specimen();
  await create(data);
  const { revision } = await record(data.id);
  faults.database = (phase, sql) => {
    if (phase === 'after' && sql.startsWith('UPDATE specimens SET deleted')) throw new Error('reply lost');
  };
  assert.equal((await remove(data.id, revision)).status, 200);
  faults.database = null;
  assert.equal(await record(data.id), undefined, 'the removal did happen');
  await consistent(0, 0);
});

test('a removal that could not be written keeps the row and its files', async t => {
  const { create, remove, record, consistent, faults } = await open(t);
  const data = specimen();
  await create(data);
  const { revision } = await record(data.id);
  faults.database = (phase, sql) => {
    if (phase === 'before' && sql.startsWith('UPDATE specimens SET deleted')) throw new Error('connection lost');
  };
  assert.equal((await remove(data.id, revision)).status, 500);
  faults.database = null;
  assert.equal((await record(data.id)).revision, revision);
  await consistent(1, 3);
  assert.equal((await remove(data.id, revision)).status, 200, 'the same removal works once the database is back');
  await consistent(0, 0);
});

test('files are removed on a second attempt when the storage fails once, and are named in the log when it keeps failing', async t => {
  const { create, remove, record, consistent, stores, faults, logged } = await open(t);
  const once = specimen();
  await create(once);
  let deletions = 0;
  faults.storage = method => method === 'DELETE' && ++deletions === 1 ? new Response(null, { status: 503 }) : undefined;
  assert.equal((await remove(once.id, (await record(once.id)).revision)).status, 200);
  assert.equal(deletions, 2);
  await consistent(0, 0);

  // With the storage down for good the row is still removed, so nothing can reach the files any more.
  // They stay in the bucket, and the log names them for whoever cleans up.
  const stranded = specimen();
  await create(stranded);
  const { revision } = await record(stranded.id);
  logged.length = 0;
  faults.storage = storageDown('DELETE');
  assert.equal((await remove(stranded.id, revision)).status, 200);
  faults.storage = null;
  const { rows, orphanFiles, missingFiles } = await stores();
  assert.deepEqual([rows, orphanFiles.length, missingFiles.length], [0, 3, 0]);
  const report = logged.find(line => line.startsWith('Photo cleanup failed'));
  for (const key of orphanFiles) assert.ok(report.includes('specimen-photos/' + key), 'the log names ' + key);
});

test('of two changes made from the same revision, one is kept and the other is told to reload', async t => {
  const { create, update, remove, record, consistent } = await open(t);
  const data = specimen();
  await create(data);
  const { revision } = await record(data.id);
  const rename = name => update(data, { revision, details: { ...data.details, name }, gallery: [0, 1, dataURL(second)] });
  const edits = await Promise.all([rename('첫 수정'), rename('둘째 수정')]);
  assert.deepEqual(edits.map(response => response.status).sort(), [200, 409]);
  const winner = await edits.find(response => response.ok).json();
  const saved = await record(data.id);
  assert.equal(saved.revision, winner.revision);
  assert.equal(saved.gallery.length, 3);
  // The edit that lost had already uploaded its photo; it is taken back out.
  await consistent(1, 4);

  // An edit and a removal racing from the same revision: whichever lands first wins, and the files follow it.
  const race = await Promise.all([
    update(data, { revision: saved.revision, gallery: [0, dataURL(first)] }),
    remove(data.id, saved.revision),
  ]);
  // The loser is told the specimen changed (409) or, if the removal finished before it was read, is gone (404).
  const statuses = race.map(response => response.status).sort();
  assert.equal(statuses[0], 200);
  assert.ok([404, 409].includes(statuses[1]), 'loser: ' + statuses[1]);
  const left = await record(data.id);
  if (left) await consistent(1, 3);
  else await consistent(0, 0);
});

test('a photo missing from storage, or a storage failure while reading, is answered without exposing the fault', async t => {
  const { create, record, call, objects, faults } = await open(t);
  const data = specimen();
  await create(data);
  const { photo } = await record(data.id);
  faults.storage = storageDown('GET');
  const failed = await call(photo.slice(5));
  assert.equal(failed.status, 500);
  assert.deepEqual(Object.keys(await failed.json()), ['error']);
  faults.storage = null;
  objects.clear();
  assert.equal((await call(photo.slice(5))).status, 404);
  // The record itself still lists and can still be removed.
  assert.equal((await record(data.id)).id, data.id);
});

test('a lost upload acknowledgement leaves no unreferenced photo on create or update', async t => {
  const { create, update, record, objects, faults, consistent } = await open(t);
  const data = specimen();
  const lost = (method, key) => {
    if (method !== 'POST') return;
    objects.set(key, { body: first, type: 'image/png' });
    throw new Error('lost upload response');
  };
  faults.storage = lost;
  assert.equal((await create(data)).status, 500);
  await consistent(0, 0);
  faults.storage = null;
  assert.equal((await create(data)).status, 201);
  const previous = await record(data.id);
  faults.storage = lost;
  assert.equal((await update({ ...data, revision: previous.revision }, { detailPhoto: dataURL(second) })).status, 500);
  assert.equal((await record(data.id)).revision, previous.revision);
  await consistent(1, 3);
});

test('changed submissions conflict, even concurrently, and cannot replace a later edit', async t => {
  const { create, update, record, consistent } = await open(t);
  const a = specimen('처음');
  const b = { ...a, details: { ...a.details, name: '수정' } };
  assert.deepEqual((await Promise.all([create(a), create(b)])).map(r => r.status).sort(), [201, 409]);
  const saved = await record(a.id);
  const next = saved.details.name === '처음' ? b : a;
  const conflict = await (await create(next)).json();
  assert.equal(conflict.registrationConflict.revision, saved.revision);
  assert.equal((await update({ ...next, revision: saved.revision }, {})).status, 200);
  assert.equal((await update({ ...next, revision: saved.revision }, { correctRegistration: true })).status, 409);
  assert.equal((await create(a)).status, 409);
  await consistent(1, 3);
});

test('audit reports only old unreferenced objects and never deletes them', async t => {
  const { create, db, objects } = await open(t);
  assert.equal((await create(specimen())).status, 201);
  await db.exec("ALTER TABLE storage.objects ADD COLUMN created_at timestamptz DEFAULT now()");
  for (const key of [...objects.keys(), 'old']) {
    await db.query("INSERT INTO storage.objects VALUES ('specimen-photos', $1, now() - interval '2 days')", [key]);
  }
  await db.exec("INSERT INTO storage.objects(bucket_id, name) VALUES ('specimen-photos', 'pending')");
  const query = await readFile(new URL('../tools/unreferenced-photos.sql', import.meta.url), 'utf8');
  const audit = await db.query(query);
  assert.deepEqual(audit.rows.map(row => row.name), ['old']);
  assert.equal((await db.query('SELECT name FROM storage.objects')).rows.length, 5);
});
