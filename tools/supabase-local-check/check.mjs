// Checks Aquadex's database grants, RLS and Storage policies against a real local Supabase stack
// (GoTrue, PostgREST, Storage API and Postgres from `supabase start`), then runs the Aquadex API on
// top of it. It only ever talks to 127.0.0.1 and refuses any other address.
//
//   cp -R . /some/scratch/copy && cd /some/scratch/copy   # keep supabase/ state out of the repository
//   npx supabase@3.6.0 init --force                       # then move the ports if 54321… are taken
//   npx supabase@3.6.0 start -x studio,imgproxy,edge-runtime,logflare,vector,realtime,supavisor,mailpit,postgres-meta
//   node tools/supabase-local-check/check.mjs --workdir /some/scratch/copy [--json out.json]
//   npx supabase@3.6.0 stop --no-backup
//
// The keys are read from `supabase status -o json` in --workdir and are never printed. Test accounts
// get random addresses under example.test and random passwords. Every row and object the script
// creates is removed again; the users stay in the throwaway local stack until `supabase stop`.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { Readable } from 'node:stream';
import pg from 'pg';

const argument = name => {
  const at = process.argv.indexOf('--' + name);
  return at > 0 ? process.argv[at + 1] : undefined;
};
const workdir = argument('workdir') ?? process.cwd();
const status = JSON.parse(execFileSync('npx', ['-y', 'supabase@3.6.0', 'status', '-o', 'json'], {
  cwd: workdir, stdio: ['ignore', 'pipe', 'ignore'],
}).toString());
const api = new URL(status.API_URL);
const database = new URL(status.DB_URL);
for (const host of [api.hostname, database.hostname]) {
  if (!['127.0.0.1', 'localhost', '::1'].includes(host)) throw new Error('Refusing to run against ' + host);
}
const keys = { publishable: status.PUBLISHABLE_KEY, secret: status.SECRET_KEY };
assert.match(keys.publishable, /^sb_publishable_/);
assert.match(keys.secret, /^sb_secret_/);

const results = [];
function record(area, actor, action, expected, observed, pass, note = '') {
  results.push({ area, actor, action, expected, observed, pass, note });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${area} | ${actor} | ${action} | expected ${expected} | got ${observed}${note ? ' | ' + note : ''}`);
}

const call = (path, { key, token, method = 'GET', body, headers = {} } = {}) => fetch(new URL(path, api), {
  method,
  headers: { apikey: key, ...(token && { Authorization: 'Bearer ' + token }), ...headers },
  body,
});
async function described(response) {
  const text = await response.text();
  let code = '';
  try {
    const data = JSON.parse(text);
    code = data.code ?? data.error ?? data.statusCode ?? '';
    if (Array.isArray(data)) code = 'rows=' + data.length;
  } catch {}
  return { status: response.status, code: String(code), text };
}

// Buckets an interrupted earlier run left behind.
for (const { id } of await (await call('/storage/v1/bucket', { key: keys.secret })).json()) {
  if (!id.startsWith('p2check-other-')) continue;
  await call(`/storage/v1/bucket/${id}/empty`, { key: keys.secret, method: 'POST' });
  await call('/storage/v1/bucket/' + id, { key: keys.secret, method: 'DELETE' });
}

// --- accounts: two ordinary users, one editor, and the anonymous key -----------------------------
const run = randomBytes(4).toString('hex');
const people = {};
for (const name of ['alice', 'bob', 'editor']) {
  const email = `${name}-${run}@example.test`;
  const password = randomBytes(18).toString('base64url');
  const created = await call('/auth/v1/admin/users', {
    key: keys.secret, method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, email_confirm: true }),
  });
  assert.equal(created.status, 200, 'creating ' + name);
  const user = await created.json();
  const session = await call('/auth/v1/token?grant_type=password', {
    key: keys.publishable, method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  assert.equal(session.status, 200, 'signing in ' + name);
  const { access_token: token } = await session.json();
  people[name] = { id: user.id, email, password, token };
}
const actors = {
  anon: { key: keys.publishable },
  'authenticated (alice)': { key: keys.publishable, token: people.alice.token },
  'service_role (secret key)': { key: keys.secret },
};

// --- PostgREST: every client role on every table ---------------------------------------------------
const tables = {
  specimens: { owner: people.alice.id, id: randomUUID(), tank: 'freshwater', sprite: 'x', metadata: '{}', revision: 'r', created_at: 1 },
  aquarium_settings: { owner: people.alice.id, title: 'probe' },
  aquadex_sessions: { token_hash: randomBytes(32).toString('hex'), owner: people.alice.id, email: people.alice.email, expires_at: new Date(Date.now() + 6e4).toISOString() },
};
const db = new pg.Client({ connectionString: status.DB_URL });
await db.connect();
// A row each, written the way the Aquadex server writes (as the table owner), for the clients to try to reach.
await db.query("INSERT INTO specimens (owner, id, tank, sprite, metadata, revision, created_at) VALUES ($1, 'seed', 'freshwater', 'x', '{}', 'r', 1)", [people.alice.id]);
await db.query("INSERT INTO aquarium_settings (owner, title, viewer_token) VALUES ($1, 'seed', $2)", [people.alice.id, randomBytes(16).toString('hex')]);
await db.query("INSERT INTO aquadex_sessions VALUES ($1, $2, $3, now() + interval '1 hour')", [randomBytes(32).toString('hex'), people.alice.id, people.alice.email]);

for (const [actor, credentials] of Object.entries(actors)) {
  for (const [table, row] of Object.entries(tables)) {
    const filter = '?owner=eq.' + people.alice.id;
    const attempts = {
      SELECT: () => call('/rest/v1/' + table + '?select=*', credentials),
      INSERT: () => call('/rest/v1/' + table, { ...credentials, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(row) }),
      UPDATE: () => call('/rest/v1/' + table + filter, { ...credentials, method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(table === 'aquadex_sessions' ? { email: 'x@example.test' } : { owner: people.bob.id }) }),
      DELETE: () => call('/rest/v1/' + table + filter, { ...credentials, method: 'DELETE' }),
    };
    for (const [action, attempt] of Object.entries(attempts)) {
      const got = await described(await attempt());
      // 42501 is PostgreSQL's insufficient_privilege: the grant was revoked, before RLS is even asked.
      record('PostgREST', actor, action + ' ' + table, '401/403 · 42501', `${got.status} · ${got.code}`, [401, 403].includes(got.status) && got.code === '42501');
    }
  }
}
const { rows: [{ count: seeded }] } = await db.query("SELECT count(*)::int FROM specimens WHERE owner = $1 AND id = 'seed'", [people.alice.id]);
record('PostgREST', 'all client roles', 'seed rows untouched afterwards', '1', String(seeded), seeded === 1);

// --- grants and role attributes as PostgreSQL sees them ---------------------------------------------
const { rows: grants } = await db.query(`
  SELECT r.rolname AS role, t.name AS table_name, r.rolbypassrls AS bypass,
         has_table_privilege(r.rolname, 'public.' || t.name, 'SELECT,INSERT,UPDATE,DELETE') AS any
  FROM pg_roles r CROSS JOIN (VALUES ('specimens'), ('aquarium_settings'), ('aquadex_sessions')) t(name)
  WHERE r.rolname IN ('anon', 'authenticated', 'service_role', 'postgres') ORDER BY 1, 2`);
for (const grant of grants) {
  const wanted = grant.role === 'postgres';
  record('grants', grant.role, 'any privilege on ' + grant.table_name, String(wanted), `${grant.any} (bypassrls=${grant.bypass})`, grant.any === wanted);
}
const { rows: rls } = await db.query("SELECT relname, relrowsecurity, relforcerowsecurity FROM pg_class WHERE relname IN ('specimens','aquarium_settings','aquadex_sessions') ORDER BY 1");
for (const table of rls) {
  record('RLS', table.relname, 'row level security enabled', 'true', String(table.relrowsecurity), table.relrowsecurity, 'FORCE=' + table.relforcerowsecurity);
}

// --- the server's own connection: the table owner, as DATABASE_URL would be ------------------------
await db.query('BEGIN');
try {
  const { rows: [{ user }] } = await db.query('SELECT current_user AS user');
  const owner = people.editor.id;
  const writes = [
    ['INSERT specimens', "INSERT INTO specimens (owner, id, tank, sprite, metadata, revision, created_at) VALUES ($1, 'server', 'marine', 'x', '{}', 'r', 1)"],
    ['SELECT specimens', "SELECT * FROM specimens WHERE owner = $1"],
    ['UPDATE specimens', "UPDATE specimens SET revision = 's' WHERE owner = $1"],
    ['DELETE specimens', "DELETE FROM specimens WHERE owner = $1"],
  ];
  for (const [action, sql] of writes) {
    const result = await db.query(sql, [owner]);
    record('server connection', user, action, 'allowed', 'rowCount=' + result.rowCount, result.rowCount >= 1);
  }
} finally {
  await db.query('ROLLBACK');
}

// --- Storage: the private bucket ------------------------------------------------------------------
const bucket = 'specimen-photos';
const png = readFileSync(new URL('../../public/assets/specimens/paucidens.png', import.meta.url));
const objectFor = owner => `p2check-${run}/${owner}/${randomUUID()}.png`;
const upload = (credentials, name, body = png, type = 'image/png') => call(`/storage/v1/object/${bucket}/${name}`, {
  ...credentials, method: 'POST', headers: { 'Content-Type': type }, body,
});
const read = (credentials, name, kind = 'authenticated') => call(`/storage/v1/object/${kind}/${bucket}/${name}`, credentials);
const service = actors['service_role (secret key)'];
const exists = async name => (await read(service, name)).status === 200;

const { rows: [bucketRow] } = await db.query('SELECT public, file_size_limit, allowed_mime_types FROM storage.buckets WHERE id = $1', [bucket]);
record('bucket', 'migration', 'specimen-photos is private', 'public=false', 'public=' + bucketRow.public, bucketRow.public === false,
  `limit=${bucketRow.file_size_limit} types=${bucketRow.allowed_mime_types.join(',')}`);

const aliceObject = objectFor(people.alice.id);
{
  const got = await described(await upload(service, aliceObject));
  record('Storage', 'service_role (secret key)', 'upload', '200', String(got.status), got.status === 200);
  const back = await read(service, aliceObject);
  const bytes = Buffer.from(await back.arrayBuffer());
  record('Storage', 'service_role (secret key)', 'read', '200 + same bytes', `${back.status} + ${bytes.equals(png) ? 'same' : 'different'} bytes`, back.status === 200 && bytes.equals(png));
  const wrongType = await described(await upload(service, objectFor('type') .replace('.png', '.txt'), Buffer.from('hello'), 'text/plain'));
  record('Storage', 'service_role (secret key)', 'upload text/plain', '4xx (allowed_mime_types)', String(wrongType.status), wrongType.status >= 400 && wrongType.status < 500, wrongType.code);
  const big = await described(await upload(service, objectFor('size'), Buffer.alloc(Number(bucketRow.file_size_limit) + 1, 1)));
  record('Storage', 'service_role (secret key)', 'upload 4 MiB + 1 B', '4xx (file_size_limit)', String(big.status), big.status >= 400 && big.status < 500, big.code);
}

const clients = {
  anon: actors.anon,
  'authenticated (alice, own folder)': actors['authenticated (alice)'],
  'authenticated (bob, alice’s object)': { key: keys.publishable, token: people.bob.token },
  'authenticated (editor)': { key: keys.publishable, token: people.editor.token },
};
async function clientMatrix(label) {
  for (const [actor, credentials] of Object.entries(clients)) {
    const own = objectFor(actor.includes('alice') ? people.alice.id : 'client');
    const put = await described(await upload(credentials, own));
    record('Storage' + label, actor, 'upload', '4xx', String(put.status), put.status >= 400 && put.status < 500, put.code);
    if (put.status < 300) await call(`/storage/v1/object/${bucket}`, { ...service, method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prefixes: [own] }) });
    for (const kind of ['authenticated', 'public']) {
      const got = await described(await read(credentials, aliceObject, kind));
      record('Storage' + label, actor, `read alice's object (${kind} URL)`, '4xx', String(got.status), got.status >= 400 && got.status < 500, got.code);
    }
    const sign = await described(await call(`/storage/v1/object/sign/${bucket}/${aliceObject}`, {
      ...credentials, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ expiresIn: 60 }),
    }));
    record('Storage' + label, actor, 'create signed URL', '4xx', String(sign.status), sign.status >= 400 && sign.status < 500, sign.code);
    const list = await described(await call(`/storage/v1/object/list/${bucket}`, {
      ...credentials, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prefix: `p2check-${run}/${people.alice.id}/` }),
    }));
    record('Storage' + label, actor, 'list', '4xx or empty list', `${list.status} · ${list.code}`, list.status >= 400 || list.code === 'rows=0');
    const update = await described(await call(`/storage/v1/object/${bucket}/${aliceObject}`, {
      ...credentials, method: 'PUT', headers: { 'Content-Type': 'image/png' }, body: Buffer.from(png).reverse(),
    }));
    record('Storage' + label, actor, 'overwrite (PUT)', '4xx', String(update.status), update.status >= 400 && update.status < 500, update.code);
    await call(`/storage/v1/object/${bucket}`, {
      ...credentials, method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prefixes: [aliceObject] }),
    });
    const still = await read(service, aliceObject);
    const same = Buffer.from(await still.arrayBuffer()).equals(png);
    record('Storage' + label, actor, 'delete → object still there, unchanged', 'true', String(still.status === 200 && same), still.status === 200 && same);
  }
}
await clientMatrix('');

// A broad permissive policy (the kind someone might add from the dashboard) must not open this bucket:
// the migration's RESTRICTIVE policy is ANDed with it. Another bucket shows the broad policy is live.
const other = 'p2check-other-' + run;
assert.equal((await call('/storage/v1/bucket', { ...service, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: other, name: other, public: false }) })).status, 200);
await db.query(`CREATE POLICY p2check_broad_${run} ON storage.objects FOR ALL TO anon, authenticated USING (true) WITH CHECK (true)`);
try {
  const probe = await described(await call(`/storage/v1/object/${other}/probe.png`, { ...actors.anon, method: 'POST', headers: { 'Content-Type': 'image/png' }, body: png }));
  record('Storage + broad policy', 'anon', 'upload to another private bucket', '200 (policy is live)', String(probe.status), probe.status === 200);
  await clientMatrix(' + broad policy');
} finally {
  await db.query(`DROP POLICY p2check_broad_${run} ON storage.objects`);
  await call(`/storage/v1/object/${other}`, { ...service, method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prefixes: ['probe.png'] }) });
  // Storage forbids deleting from its tables in SQL (storage.protect_delete), so the API removes the bucket.
  await call('/storage/v1/bucket/' + other, { ...service, method: 'DELETE' });
}

{
  const removed = await described(await call(`/storage/v1/object/${bucket}`, { ...service, method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prefixes: [aliceObject] }) }));
  record('Storage', 'service_role (secret key)', 'delete', '200 and gone', `${removed.status} and ${await exists(aliceObject) ? 'still there' : 'gone'}`, removed.status === 200 && !(await exists(aliceObject)));
}

// --- the Aquadex API itself on the real stack ------------------------------------------------------
process.env.DATABASE_URL = status.DB_URL;
process.env.SUPABASE_URL = status.API_URL;
process.env.SUPABASE_PUBLISHABLE_KEY = keys.publishable;
process.env.SUPABASE_SECRET_KEY = keys.secret;
process.env.AQUADEX_EDITOR_EMAILS = people.editor.email;
const { createDispatch } = await import('../../api/dispatch.js');
const dispatch = createDispatch();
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
const app = (path, { method = 'GET', cookie, data, headers = {} } = {}) => fetch(origin + '/api/' + path, {
  method, headers: { Origin: origin, ...(cookie && { Cookie: cookie }), ...(data && { 'Content-Type': 'application/json' }), ...headers },
  body: data && JSON.stringify(data),
});
const login = async person => app('auth/login', { method: 'POST', data: { email: person.email, password: person.password } });
try {
  const refused = await login(people.alice);
  record('Aquadex API', 'alice (not an editor)', 'log in', '403', String(refused.status), refused.status === 403);
  const wrong = await app('auth/login', { method: 'POST', data: { email: people.editor.email, password: 'wrong ' + run } });
  record('Aquadex API', 'editor, wrong password', 'log in', '401', String(wrong.status), wrong.status === 401);
  const signedIn = await login(people.editor);
  const cookie = signedIn.headers.get('Set-Cookie')?.split(';')[0];
  record('Aquadex API', 'editor', 'log in through real GoTrue', '200 + cookie', `${signedIn.status} + ${cookie ? 'cookie' : 'none'}`, signedIn.status === 200 && Boolean(cookie));
  const anonymous = await app('specimens');
  record('Aquadex API', 'no session', 'list specimens', '401', String(anonymous.status), anonymous.status === 401);
  const dataURL = 'data:image/png;base64,' + png.toString('base64');
  const id = randomUUID();
  const created = await app('specimens', { method: 'POST', cookie, data: {
    id, tank: 'freshwater', headDirection: 'left', displaySize: 80, sprite: dataURL, photo: dataURL,
    details: { name: '로컬 점검 표본', scientific: 'Example species', taxonomy: [], traits: [] },
  } });
  const saved = await created.json();
  record('Aquadex API', 'editor', 'register a specimen with a photo (real Storage upload)', '201', String(created.status), created.status === 201);
  const { rows: [row] } = await db.query('SELECT original_key, detail_key, revision FROM specimens WHERE owner = $1 AND id = $2', [people.editor.id, id]);
  const keysInRow = [row?.original_key, row?.detail_key].filter(Boolean).map(key => key.split('/').slice(1).join('/'));
  const { rows: stored } = await db.query('SELECT name FROM storage.objects WHERE bucket_id = $1 AND name = ANY($2)', [bucket, keysInRow]);
  record('Aquadex API', 'editor', 'row keys match objects in storage.objects', String(keysInRow.length), String(stored.length), keysInRow.length > 0 && stored.length === keysInRow.length);
  const photo = await app('specimens/' + id + '/photo', { cookie });
  record('Aquadex API', 'editor', 'read the photo back through the API', '200 image/png', `${photo.status} ${photo.headers.get('Content-Type')}`, photo.status === 200);
  for (const key of keysInRow) {
    const direct = await read(clients.anon, key);
    record('Aquadex API', 'anon', 'read the stored photo straight from Storage', '4xx', String(direct.status), direct.status >= 400 && direct.status < 500);
  }
  const removed = await app('specimens/' + id, { method: 'DELETE', cookie, headers: { 'If-Match': saved.revision ?? row.revision } });
  const { rows: left } = await db.query('SELECT name FROM storage.objects WHERE bucket_id = $1 AND name = ANY($2)', [bucket, keysInRow]);
  record('Aquadex API', 'editor', 'delete the specimen → its objects are removed', '200 + 0 objects', `${removed.status} + ${left.length} objects`, removed.status === 200 && left.length === 0);
  await app('auth/logout', { method: 'POST', cookie });
} finally {
  server.close();
}

await db.query('DELETE FROM specimens WHERE owner = ANY($1)', [[people.alice.id, people.editor.id]]);
await db.query('DELETE FROM aquarium_settings WHERE owner = ANY($1)', [[people.alice.id, people.editor.id]]);
await db.query('DELETE FROM aquadex_sessions WHERE owner = ANY($1)', [[people.alice.id, people.bob.id, people.editor.id]]);
await db.end();

const versions = execFileSync('docker', ['ps', '--format', '{{.Image}}']).toString().split('\n').filter(image => image.includes('supabase/'));
const failed = results.filter(result => !result.pass);
console.log(`\n${results.length - failed.length} passed, ${failed.length} failed. Stack: ${versions.join(', ')}`);
if (argument('json')) writeFileSync(argument('json'), JSON.stringify({ versions, results }, null, 2));
process.exit(failed.length ? 1 : 0);
