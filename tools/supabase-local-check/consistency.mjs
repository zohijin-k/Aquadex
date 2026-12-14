// Replays the scenarios of test/consistency.test.js on a real local Supabase stack (Postgres, GoTrue and the
// Storage API from `supabase start`) instead of PGlite and a fake Storage, and checks that two editors cannot
// reach each other's specimens through the API. Faults are injected as in test/fixture.js: a hook before and
// after every SQL statement the API sends, and a hook on every Storage call it makes. Like check.mjs it only
// talks to 127.0.0.1, reads the keys from `supabase status` in --workdir and never prints them. The test
// accounts, rows and objects it creates are removed again.
//
//   (start the stack as described in check.mjs, then)
//   node tools/supabase-local-check/consistency.mjs --workdir /some/scratch/copy [--json out.json]
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { Readable } from 'node:stream';
import pg from 'pg';

const argument = name => { const at = process.argv.indexOf('--' + name); return at > 0 ? process.argv[at + 1] : undefined; };
const workdir = argument('workdir');
const status = JSON.parse(execFileSync('npx', ['-y', 'supabase@3.6.0', 'status', '-o', 'json'], { cwd: workdir, stdio: ['ignore', 'pipe', 'ignore'] }).toString());
const apiURL = new URL(status.API_URL);
const dbURL = new URL(status.DB_URL);
for (const host of [apiURL.hostname, dbURL.hostname]) if (!['127.0.0.1', 'localhost', '::1'].includes(host)) throw new Error('Refusing to run against ' + host);
const keys = { publishable: status.PUBLISHABLE_KEY, secret: status.SECRET_KEY };
assert.match(keys.publishable, /^sb_publishable_/);
assert.match(keys.secret, /^sb_secret_/);

const results = [];
function record(area, scenario, expected, observed, pass) {
  results.push({ area, scenario, expected, observed, pass });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${area} | ${scenario} | expected ${expected} | got ${observed}`);
}

// --- two editors on the real GoTrue ---------------------------------------------------------------
const run = randomBytes(4).toString('hex');
const admin = (path, init = {}) => fetch(new URL(path, apiURL), { ...init, headers: { apikey: keys.secret, 'Content-Type': 'application/json', ...init.headers } });
const people = {};
for (const name of ['ed1', 'ed2']) {
  const email = `${name}-${run}@example.test`;
  const password = randomBytes(18).toString('base64url');
  const created = await admin('/auth/v1/admin/users', { method: 'POST', body: JSON.stringify({ email, password, email_confirm: true }) });
  assert.equal(created.status, 200);
  people[name] = { id: (await created.json()).id, email, password };
}

// --- the API on the stack, with fault hooks ---------------------------------------------------------
process.env.DATABASE_URL = status.DB_URL;
process.env.SUPABASE_URL = status.API_URL;
process.env.SUPABASE_PUBLISHABLE_KEY = keys.publishable;
process.env.SUPABASE_SECRET_KEY = keys.secret;
process.env.AQUADEX_EDITOR_EMAILS = `${people.ed1.email},${people.ed2.email}`;
const { createDispatch } = await import('../../api/dispatch.js');
const { supabaseEnvironment, postgresBinding } = await import('../../server/supabase.js');
const environment = supabaseEnvironment(process.env);
const faults = { database: null, storage: null };
const storageCalls = [];
const nativeFetch = globalThis.fetch;
// The API's Storage client uses the global fetch; route its calls to the object endpoint through the hook.
globalThis.fetch = async (input, init = {}) => {
  const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
  if (url.origin === apiURL.origin && url.pathname.startsWith('/storage/v1/object')) {
    const method = init.method ?? 'GET';
    storageCalls.push(method);
    const injected = faults.storage?.(method, url.pathname);
    if (injected) return injected;
  }
  return nativeFetch(input, init);
};
const statements = {
  async query(sql, values) {
    await faults.database?.('before', sql);
    const result = await environment.pool.query(sql, values);
    await faults.database?.('after', sql);
    return result;
  },
};
const dispatch = createDispatch(() => ({ ...environment, DB: postgresBinding(statements) }));
const logged = [];
const nativeError = console.error;
console.error = (...values) => logged.push(values.join(' '));
const server = createServer(async (incoming, outgoing) => {
  const request = new Request('http://' + incoming.headers.host + incoming.url, {
    method: incoming.method, headers: incoming.headers, duplex: 'half',
    body: ['GET', 'HEAD'].includes(incoming.method) ? undefined : Readable.toWeb(incoming),
  });
  const response = await dispatch.fetch(request);
  outgoing.writeHead(response.status, Object.fromEntries(response.headers));
  outgoing.end(Buffer.from(await response.arrayBuffer()));
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const origin = 'http://127.0.0.1:' + server.address().port;
const api = (path, { method = 'GET', cookie, data, headers = {} } = {}) => nativeFetch(origin + '/api/' + path, {
  method, headers: { Origin: origin, ...(cookie && { Cookie: cookie }), ...(data && { 'Content-Type': 'application/json' }), ...headers },
  body: data && JSON.stringify(data),
});
const db = new pg.Client({ connectionString: status.DB_URL });
await db.connect();

const first = readFileSync(new URL('../../public/assets/specimens/paucidens.png', import.meta.url));
const second = readFileSync(new URL('../../public/assets/specimens/macrodactylus.png', import.meta.url));
const dataURL = bytes => 'data:image/png;base64,' + bytes.toString('base64');
const specimen = (name = '실제 스택 표본') => ({
  id: randomUUID(), tank: 'brackish', headDirection: 'left', displaySize: 100,
  sprite: dataURL(first), photo: dataURL(first), detailPhoto: dataURL(second), cutout: dataURL(first),
  details: { name, scientific: 'Example species', taxonomy: ['Caridea'], traits: ['동정 포인트'] },
});

async function session(person) {
  const response = await api('auth/login', { method: 'POST', data: { email: person.email, password: person.password } });
  assert.equal(response.status, 200, 'login ' + person.email.split('@')[0].replace(/-.*/, ''));
  return response.headers.get('Set-Cookie').split(';')[0];
}
const cookies = { ed1: await session(people.ed1), ed2: await session(people.ed2) };
const as = who => {
  const cookie = cookies[who];
  const call = (path, method, data, headers) => api(path, { cookie, method, data, headers });
  return {
    call,
    create: data => call('specimens', 'POST', data),
    update: (data, changes) => call('specimens/' + data.id, 'PUT', { ...data, cutout: undefined, ...changes }),
    remove: (id, revision) => call('specimens/' + id, 'DELETE', undefined, { 'If-Match': revision }),
    list: async () => Object.values(await (await call('specimens')).json()).flat(),
    record: async id => Object.values(await (await call('specimens')).json()).flat().find(item => item.id === id),
  };
};

// What the two real stores hold against each other, for this run's owners. Object names are the last
// path segment of a row's key; objects are counted from storage.objects, which storage-api keeps.
const baseline = new Set((await db.query(`SELECT name FROM storage.objects WHERE bucket_id = 'specimen-photos'`)).rows.map(r => r.name));
async function stores() {
  const { rows } = await db.query('SELECT * FROM specimens WHERE owner = ANY($1)', [[people.ed1.id, people.ed2.id]]);
  const referenced = new Set();
  for (const row of rows) {
    if (row.deleted) continue;
    const keys = [row.original_key, row.detail_key, JSON.parse(row.metadata).cutoutKey, ...JSON.parse(row.gallery_keys ?? '[]')];
    for (const key of keys.filter(Boolean)) referenced.add(key.split('/').slice(1).join('/'));
  }
  const objects = (await db.query(`SELECT name FROM storage.objects WHERE bucket_id = 'specimen-photos'`)).rows.map(r => r.name).filter(name => !baseline.has(name));
  return {
    rows: rows.filter(row => !row.deleted).length,
    files: objects.length,
    orphanFiles: objects.filter(name => !referenced.has(name)),
    missingFiles: [...referenced].filter(name => !objects.includes(name)),
  };
}
async function reset() {
  faults.database = faults.storage = null;
  const leftovers = (await db.query(`SELECT name FROM storage.objects WHERE bucket_id = 'specimen-photos'`)).rows.map(r => r.name).filter(name => !baseline.has(name));
  if (leftovers.length) await nativeFetch(new URL('/storage/v1/object/specimen-photos', apiURL), { method: 'DELETE', headers: { apikey: keys.secret, 'Content-Type': 'application/json' }, body: JSON.stringify({ prefixes: leftovers }) });
  await db.query('DELETE FROM specimens WHERE owner = ANY($1)', [[people.ed1.id, people.ed2.id]]);
}
const show = s => `rows ${s.rows}, files ${s.files}, orphan ${s.orphanFiles.length}, missing ${s.missingFiles.length}`;
const expect = async (area, scenario, rows, files, extra = '', extraPass = true) => {
  const s = await stores();
  record(area, scenario, `rows ${rows}, files ${files}, orphan 0, missing 0${extra ? ' · ' + extra.split(' => ')[0] : ''}`, show(s) + (extra ? ' · ' + (extra.split(' => ')[1] ?? '') : ''),
    s.rows === rows && s.files === files && !s.orphanFiles.length && !s.missingFiles.length && extraPass);
};
const C = 'consistency';
const ed1 = as('ed1');

try {
  { // 1. second upload fails
    await reset();
    const data = specimen();
    let uploads = 0;
    faults.storage = method => method === 'POST' && ++uploads === 2 ? new Response(null, { status: 503 }) : undefined;
    const failed = (await ed1.create(data)).status;
    faults.storage = null;
    await expect(C, 'register: 2nd photo upload fails', 0, 0, `5xx => ${failed}`, failed >= 500);
    const retry = (await ed1.create(data)).status;
    await expect(C, 'register: same request again after storage is back', 1, 3, `201 => ${retry}`, retry === 201);
  }
  { // 2. INSERT never reaches the database
    await reset();
    faults.database = (phase, sql) => { if (phase === 'before' && sql.startsWith('INSERT INTO specimens')) throw new Error('connection lost'); };
    const failed = (await ed1.create(specimen())).status;
    faults.database = null;
    await expect(C, 'register: connection lost before INSERT', 0, 0, `5xx => ${failed}`, failed >= 500);
  }
  { // 3. INSERT done, reply lost, request sent again
    await reset();
    const data = specimen();
    faults.database = (phase, sql) => { if (phase === 'after' && sql.startsWith('INSERT INTO specimens')) throw new Error('reply lost'); };
    const lost = (await ed1.create(data)).status;
    faults.database = null;
    await expect(C, 'register: reply lost after INSERT', 1, 3, `5xx => ${lost}`, lost >= 500);
    const again = (await ed1.create(data)).status;
    const n = (await ed1.list()).length;
    await expect(C, 'register: same request resent after lost reply (no duplicate)', 1, 3, `200 and 1 listed => ${again} and ${n} listed`, again === 200 && n === 1);
  }
  { // 4. three identical registrations at once
    await reset();
    const data = specimen();
    const statuses = (await Promise.all([ed1.create(data), ed1.create(data), ed1.create(data)])).map(r => r.status).sort();
    await expect(C, 'register: same request x3 concurrently', 1, 3, `[200,200,201] => ${JSON.stringify(statuses)}`, JSON.stringify(statuses) === '[200,200,201]');
  }
  { // 5. update upload fails
    await reset();
    const data = specimen();
    await ed1.create(data);
    const before = await ed1.record(data.id);
    let uploads = 0;
    faults.storage = method => method === 'POST' && ++uploads === 2 ? new Response(null, { status: 503 }) : undefined;
    const failed = (await ed1.update(data, { revision: before.revision, gallery: [dataURL(second), dataURL(first)] })).status;
    faults.storage = null;
    const same = JSON.stringify(await ed1.record(data.id)) === JSON.stringify(before);
    await expect(C, 'update: 2nd new photo upload fails', 1, 3, `5xx, record unchanged => ${failed}, ${same ? 'unchanged' : 'CHANGED'}`, failed >= 500 && same);
  }
  { // 6. UPDATE done, reply lost
    await reset();
    const data = specimen();
    await ed1.create(data);
    const before = await ed1.record(data.id);
    faults.database = (phase, sql) => { if (phase === 'after' && sql.startsWith('UPDATE specimens SET sprite')) throw new Error('reply lost'); };
    const lost = await ed1.update(data, { revision: before.revision, gallery: [1, dataURL(second)] });
    faults.database = null;
    const after = await ed1.record(data.id);
    const body = await lost.json();
    await expect(C, 'update: reply lost after UPDATE → server finishes it', 1, 3, `200 + new revision => ${lost.status} + ${body.revision === after.revision ? 'new revision' : 'mismatch'}`, lost.status === 200 && body.revision === after.revision && after.revision !== before.revision);
    const stale = (await ed1.update(data, { revision: before.revision, gallery: [1, dataURL(second)] })).status;
    await expect(C, 'update: same request resent with old revision', 1, 3, `409 => ${stale}`, stale === 409);
  }
  { // 7. UPDATE never reaches the database
    await reset();
    const data = specimen();
    await ed1.create(data);
    const before = await ed1.record(data.id);
    faults.database = (phase, sql) => { if (phase === 'before' && sql.startsWith('UPDATE specimens SET sprite')) throw new Error('connection lost'); };
    const failed = (await ed1.update(data, { revision: before.revision, gallery: [1, dataURL(second)] })).status;
    faults.database = null;
    await expect(C, 'update: connection lost before UPDATE', 1, 3, `5xx => ${failed}`, failed >= 500);
  }
  { // 8. delete: reply lost; delete: storage fails once; storage keeps failing
    await reset();
    const data = specimen();
    await ed1.create(data);
    const { revision } = await ed1.record(data.id);
    faults.database = (phase, sql) => { if (phase === 'after' && sql.startsWith('UPDATE specimens SET deleted')) throw new Error('reply lost'); };
    const lost = (await ed1.remove(data.id, revision)).status;
    faults.database = null;
    await expect(C, 'delete: reply lost after UPDATE deleted=1', 0, 0, `200 => ${lost}`, lost === 200);

    const once = specimen();
    await ed1.create(once);
    let deletions = 0;
    faults.storage = method => method === 'DELETE' && ++deletions === 1 ? new Response(null, { status: 503 }) : undefined;
    const removed = (await ed1.remove(once.id, (await ed1.record(once.id)).revision)).status;
    faults.storage = null;
    await expect(C, 'delete: Storage delete fails once → retried', 0, 0, `200, 2 DELETE calls => ${removed}, ${deletions} DELETE calls`, removed === 200 && deletions === 2);

    const stranded = specimen();
    await ed1.create(stranded);
    logged.length = 0;
    faults.storage = method => method === 'DELETE' ? new Response(null, { status: 503 }) : undefined;
    const gone = (await ed1.remove(stranded.id, (await ed1.record(stranded.id)).revision)).status;
    faults.storage = null;
    const s = await stores();
    const report = logged.find(line => line.startsWith('Photo cleanup failed')) ?? '';
    const named = s.orphanFiles.every(name => report.includes(name));
    record(C, 'delete: Storage keeps failing → row gone, files named in log', 'rows 0, 3 stranded files all named in the log', `rows ${s.rows}, ${s.orphanFiles.length} stranded, ${named ? 'all named' : 'NOT named'}`, s.rows === 0 && s.orphanFiles.length === 3 && named);
  }
  { // 9. races
    await reset();
    const data = specimen();
    await ed1.create(data);
    const { revision } = await ed1.record(data.id);
    const rename = name => ed1.update(data, { revision, details: { ...data.details, name }, gallery: [0, 1, dataURL(second)] });
    const edits = await Promise.all([rename('첫 수정'), rename('둘째 수정')]);
    const statuses = edits.map(r => r.status).sort();
    await expect(C, 'race: two updates from the same revision', 1, 4, `[200,409] => ${JSON.stringify(statuses)}`, JSON.stringify(statuses) === '[200,409]');
    const saved = await ed1.record(data.id);
    const race = (await Promise.all([ed1.update(data, { revision: saved.revision, gallery: [0, dataURL(first)] }), ed1.remove(data.id, saved.revision)])).map(r => r.status).sort();
    const left = await ed1.record(data.id);
    await expect(C, 'race: update vs delete from the same revision', left ? 1 : 0, left ? 3 : 0, `200 + 404|409 => ${JSON.stringify(race)}`, race[0] === 200 && [404, 409].includes(race[1]));
  }
  { // 10. tombstone
    await reset();
    const data = specimen();
    await ed1.create(data);
    const { revision, photo } = await ed1.record(data.id);
    await ed1.remove(data.id, revision);
    const photoAfter = (await ed1.call(photo.slice(5))).status;
    const reRegister = (await ed1.create(data)).status;
    await expect(C, 'delete then re-register the same id (old tab)', 0, 0, `photo 404, re-register 409 => ${photoAfter}, ${reRegister}`, photoAfter === 404 && reRegister === 409);
  }

  // --- isolation between two editors at the API ---------------------------------------------------
  await reset();
  const I = 'isolation';
  const ed2 = as('ed2');
  const mine = specimen('편집자1 비공개 표본');
  await ed1.create(mine);
  const own = await ed1.record(mine.id);
  const theirs = (await ed2.list()).map(item => item.id);
  record(I, 'editor 2 lists specimens', 'editor 1\'s specimen absent', theirs.includes(mine.id) ? 'present' : 'absent', !theirs.includes(mine.id));
  for (const path of [own.photo, own.cutout, ...own.gallery]) {
    const got = (await ed2.call(path.slice(5))).status;
    record(I, `editor 2 reads editor 1's ${path.split('/').slice(-2).join('/').replace(/[0-9a-f-]{36}/g, '<id>')}`, '404', String(got), got === 404);
  }
  const put = (await ed2.update(mine, { revision: own.revision, details: { ...mine.details, name: '가로채기' } })).status;
  record(I, 'editor 2 updates editor 1\'s specimen (right id + revision)', '404', String(put), put === 404);
  const del = (await ed2.remove(mine.id, own.revision)).status;
  record(I, 'editor 2 deletes editor 1\'s specimen (right id + revision)', '404', String(del), del === 404);
  const reuse = (await ed2.create({ ...mine, details: { ...mine.details, name: '같은 id' } })).status;
  const stillMine = (await ed1.record(mine.id))?.details.name;
  record(I, 'editor 2 registers the same id', 'own row (201), editor 1\'s untouched', `${reuse}, editor 1 sees ${stillMine === mine.details.name ? 'original' : 'CHANGED'}`, reuse === 201 && stillMine === mine.details.name);
  // shared tank: viewer can read only while shared, and never the other editor's
  const share = await (await ed1.call('aquarium/share', 'POST')).json();
  const viewer = { headers: { 'X-Aquadex-Viewer': share.viewerToken } };
  const shared = await (await api('viewer', viewer)).json();
  const names = Object.values(shared.stock ?? {}).flat().map(item => item.details.name);
  record(I, 'viewer with editor 1\'s token', 'only editor 1\'s specimens', JSON.stringify(names), names.length === 1 && names[0] === mine.details.name);
  const off = (await ed1.call('aquarium/share', 'DELETE')).status;
  const after = (await api('viewer', viewer)).status;
  const photoAfter = (await api(`viewer/photos/${own.revision}/0`, viewer)).status;
  record(I, 'viewer after sharing is turned off', 'viewer 404, photo 404', `share off ${off}, viewer ${after}, photo ${photoAfter}`, after === 404 && photoAfter === 404);
  const noCookie = (await api('specimens')).status;
  record(I, 'no session lists specimens', '401', String(noCookie), noCookie === 401);
} finally {
  await reset().catch(() => {});
  await db.query('DELETE FROM aquarium_settings WHERE owner = ANY($1)', [[people.ed1.id, people.ed2.id]]).catch(() => {});
  await db.query('DELETE FROM aquadex_sessions WHERE owner = ANY($1)', [[people.ed1.id, people.ed2.id]]).catch(() => {});
  for (const p of Object.values(people)) await admin('/auth/v1/admin/users/' + p.id, { method: 'DELETE' }).catch(() => {});
  await db.end();
  server.close();
  await environment.pool.end();
  console.error = nativeError;
}
const failed = results.filter(r => !r.pass);
console.log(`\n${results.length - failed.length} passed, ${failed.length} failed.`);
if (argument('json')) writeFileSync(argument('json'), JSON.stringify({ results }, null, 2));
process.exit(failed.length ? 1 : 0);
