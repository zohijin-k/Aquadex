import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { accounts, fixturePassword, startFixture } from './fixture.js';

const emptyStock = { freshwater: [], brackish: [], marine: [] };
const alicePhoto = await readFile(new URL('../public/assets/specimens/paucidens.png', import.meta.url));
const bobPhoto = await readFile(new URL('../public/assets/specimens/macrodactylus.png', import.meta.url));
const dataURL = bytes => 'data:image/png;base64,' + bytes.toString('base64');
const viewer = token => ({ headers: { 'X-Aquadex-Viewer': token } });

function specimen(name, bytes = alicePhoto) {
  return {
    id: randomUUID(), tank: 'freshwater', headDirection: 'left', displaySize: 80,
    sprite: dataURL(bytes), photo: dataURL(bytes),
    details: {
      name, scientific: 'Example species', taxonomy: ['Caridea'], traits: ['비공개 동정 포인트'],
      collectedOn: '2025-02-13', collector: '비공개 채집자', collectionLocation: '비공개 위치',
    },
  };
}

test('verified email sessions isolate titles, specimens and photos between accounts', async t => {
  const { api, db, login } = await startFixture(t);
  const spoofed = {
    'oai-authenticated-user-id': accounts.bob.id,
    'oai-authenticated-user-email': accounts.bob.email,
  };
  assert.equal((await (await api('session', { headers: spoofed })).json()).authenticated, false);
  assert.equal((await api('specimens', { headers: spoofed })).status, 401);
  const invalid = await api('auth/login', {
    method: 'POST', data: { email: accounts.alice.email, password: fixturePassword.trim() },
  });
  assert.equal(invalid.status, 401);
  assert.equal(invalid.headers.has('Set-Cookie'), false);
  const alice = await login(accounts.alice);
  const bob = await login(accounts.bob);
  const account = await (await api('session', { cookie: alice, headers: spoofed })).json();
  assert.equal(account.email, accounts.alice.email);
  const { rows: sessions } = await db.query('SELECT token_hash FROM aquadex_sessions WHERE owner = $1', [accounts.alice.id]);
  assert.equal(sessions[0].token_hash, createHash('sha256').update(alice.split('=')[1]).digest('hex'));
  assert.deepEqual(await (await api('specimens', { cookie: alice })).json(), emptyStock);
  assert.equal((await api('aquarium', { cookie: alice, method: 'PUT', data: { title: '앨리스의 수조', owner: accounts.bob.id },
    headers: { Origin: 'https://other.example.test' } })).status, 403);
  assert.equal((await api('aquarium', { cookie: alice, method: 'PUT', data: { title: '앨리스의 수조', owner: accounts.bob.id } })).status, 200);
  assert.equal((await (await api('aquarium', { cookie: bob })).json()).title, '기존 수조');

  const a = { ...specimen('앨리스 표본'), detailPhoto: dataURL(bobPhoto), cutout: dataURL(alicePhoto),
    spriteMode: 'outline', owner: accounts.bob.id };
  const b = specimen('밥 표본', bobPhoto);
  assert.equal((await api('specimens', { cookie: alice, method: 'POST', data: a })).status, 201);
  assert.equal((await api('specimens', { cookie: bob, method: 'POST', data: b })).status, 201);
  const details = async cookie => (await (await api('specimens', { cookie })).json()).freshwater;
  const [record] = await details(alice);
  assert.deepEqual((await details(bob)).map(item => item.id), [b.id]);
  assert.equal(record.id, a.id);
  const photoPaths = [record.photo, record.details.detailPhoto, record.cutout, ...record.gallery].map(path => path.slice('/api/'.length));
  for (const path of photoPaths) {
    assert.equal((await api(path)).status, 401);
    assert.equal((await api(path, { cookie: bob })).status, 404);
  }
  const path = 'specimens/' + a.id;
  const update = { ...a, cutout: undefined, spriteMode: undefined, revision: record.revision,
    details: { ...a.details, name: '수정한 표본' }, gallery: [1] };
  assert.equal((await api(path, { cookie: bob, method: 'PUT', data: update })).status, 404);
  assert.equal((await api(path, { cookie: bob, method: 'DELETE', headers: { 'If-Match': record.revision } })).status, 404);

  const newBrowser = await login(accounts.alice);
  assert.notEqual(newBrowser, alice);
  assert.equal((await (await api('session', { cookie: newBrowser })).json()).accountKey, account.accountKey);
  assert.deepEqual(await details(newBrowser), [record]);
  assert.equal((await (await api('aquarium', { cookie: newBrowser })).json()).title, '앨리스의 수조');
  const photo = await api(photoPaths[0], { cookie: newBrowser });
  assert.equal(photo.headers.get('Cache-Control'), 'private, no-store');
  assert.deepEqual(Buffer.from(await photo.arrayBuffer()), alicePhoto);
  assert.equal((await api(path, { cookie: newBrowser, method: 'PUT', data: update })).status, 200);
  assert.equal((await api(path, { cookie: alice, method: 'PUT', data: update })).status, 409);
  const [updated] = await details(alice);
  assert.equal(updated.details.name, '수정한 표본');
  assert.equal(updated.details.collectionLocation, a.details.collectionLocation);
  assert.equal(updated.gallery.length, 1);
  assert.equal(updated.spriteMode, 'outline');
  assert.equal(updated.cutout, record.cutout);
  assert.deepEqual(Buffer.from(await (await api(photoPaths[2], { cookie: alice })).arrayBuffer()), alicePhoto);
  assert.equal((await api(photoPaths[1], { cookie: alice })).status, 404);

  assert.equal((await api('auth/logout', { cookie: alice, method: 'POST' })).status, 200);
  assert.equal((await api(photoPaths[0], { cookie: alice })).status, 401);
  assert.equal((await api(photoPaths[0], { cookie: newBrowser })).status, 200);
  assert.equal((await api(path, { cookie: newBrowser, method: 'DELETE', headers: { 'If-Match': updated.revision } })).status, 200);
  assert.equal((await api(photoPaths[0], { cookie: newBrowser })).status, 404);
  assert.equal((await api(photoPaths[2], { cookie: newBrowser })).status, 404);
  assert.deepEqual(await details(newBrowser), []);
  assert.deepEqual((await details(bob)).map(item => item.id), [b.id]);
});

test('specimens keep the illustration sprite mode and reject unknown modes', async t => {
  const { api, login } = await startFixture(t);
  const alice = await login(accounts.alice);
  const drawn = { ...specimen('일러스트 표본'), spriteMode: 'illustration' };
  assert.equal((await api('specimens', { cookie: alice, method: 'POST', data: drawn })).status, 201);
  const unknown = { ...specimen('모르는 방식'), spriteMode: 'sketch' };
  assert.equal((await api('specimens', { cookie: alice, method: 'POST', data: unknown })).status, 400);
  const [record] = (await (await api('specimens', { cookie: alice })).json()).freshwater;
  assert.equal(record.id, drawn.id);
  assert.equal(record.spriteMode, 'illustration');
});

test('a specimen picture may be PNG or WebP, and the cutout it is drawn again from only PNG', async t => {
  const { api, login } = await startFixture(t);
  const alice = await login(accounts.alice);
  const webp = 'data:image/webp;base64,' + (await readFile(new URL('../public/assets/freshwater.webp', import.meta.url))).toString('base64');
  const jpeg = 'data:image/jpeg;base64,' + Buffer.from([255, 216, 255, 224, 0, 16]).toString('base64');
  const add = data => api('specimens', { cookie: alice, method: 'POST', data });
  const light = { ...specimen('가벼운 사진'), sprite: webp, spriteMode: 'photo' };
  assert.equal((await add(light)).status, 201);
  assert.equal((await add({ ...specimen('바탕이 남는 사진'), sprite: jpeg })).status, 400);
  assert.equal((await add({ ...specimen('이름만 WebP'), sprite: webp.replace('image/webp', 'image/png') })).status, 400);
  assert.equal((await add({ ...specimen('손실 누끼'), cutout: webp })).status, 400);
  const [record] = (await (await api('specimens', { cookie: alice })).json()).freshwater;
  assert.equal(record.sprite, webp);
  const again = { ...light, revision: record.revision, displaySize: 90 };
  assert.equal((await api('specimens/' + light.id, { cookie: alice, method: 'PUT', data: again })).status, 200);
});

test('when a specimen is active is kept with it, told to visitors, and left as it is by an edit that does not name it', async t => {
  const { api, login } = await startFixture(t);
  const alice = await login(accounts.alice);
  const data = specimen('밤에 다니는 게');
  data.details.activity = 'night';
  const add = value => api('specimens', { cookie: alice, method: 'POST', data: value });
  assert.equal((await add({ ...data, details: { ...data.details, activity: '새벽' } })).status, 400);
  assert.equal((await add(data)).status, 201);
  const read = async () => (await (await api('specimens', { cookie: alice })).json()).freshwater[0];
  const { viewerToken } = await (await api('aquarium/share', { cookie: alice, method: 'POST' })).json();
  const visited = async () => (await (await api('viewer', viewer(viewerToken))).json()).stock.freshwater[0].details.activity;
  const edit = async details => {
    const { revision } = await read();
    return (await api('specimens/' + data.id, { cookie: alice, method: 'PUT', data: { ...data, details, revision } })).status;
  };
  assert.equal((await read()).details.activity, 'night');
  assert.equal(await visited(), 'night');
  const { activity, ...unnamed } = data.details;
  assert.equal(await edit(unnamed), 200);
  assert.equal((await read()).details.activity, activity);
  assert.equal(await edit({ ...unnamed, activity: 'day' }), 200);
  assert.equal(await visited(), 'day');
  assert.equal(await edit({ ...unnamed, activity: '' }), 200);
  assert.equal('activity' in (await read()).details, false);
  assert.equal(await visited(), undefined);
});

test('a picture can be saved again on its own, by its owner and from the revision it was read at', async t => {
  const { api, login } = await startFixture(t);
  const alice = await login(accounts.alice);
  const bob = await login(accounts.bob);
  const webp = 'data:image/webp;base64,' + (await readFile(new URL('../public/assets/freshwater.webp', import.meta.url))).toString('base64');
  const data = { ...specimen('무거운 사진'), detailPhoto: dataURL(bobPhoto), cutout: dataURL(alicePhoto), spriteMode: 'photo' };
  assert.equal((await api('specimens', { cookie: alice, method: 'POST', data })).status, 201);
  const read = async () => (await (await api('specimens', { cookie: alice })).json()).freshwater[0];
  const before = await read();
  const path = 'specimens/' + data.id + '/sprite';
  const save = (body, cookie = alice) => api(path, { cookie, method: 'PUT', data: body });

  assert.equal((await save({ sprite: webp, revision: before.revision }, bob)).status, 404);
  assert.equal((await api(path, { method: 'PUT', data: { sprite: webp, revision: before.revision } })).status, 401);
  assert.equal((await save({ sprite: webp, revision: randomUUID() })).status, 409);
  assert.equal((await save({ sprite: webp })).status, 409);
  assert.equal((await save({ sprite: webp.replace('image/webp', 'image/png'), revision: before.revision })).status, 400);
  assert.equal((await save({ sprite: 'data:image/jpeg;base64,' + Buffer.from([255, 216, 255]).toString('base64'), revision: before.revision })).status, 400);
  assert.equal((await api(path, { cookie: alice })).status, 404);
  assert.deepEqual(await read(), before);

  const saved = await save({ sprite: webp, revision: before.revision });
  assert.equal(saved.status, 200);
  const { revision } = await saved.json();
  assert.notEqual(revision, before.revision);
  // Only the picture and the revision are new; the photos are the ones it had.
  const after = await read();
  const without = record => ({ ...record, sprite: null, revision: null, details: { ...record.details, detailPhoto: record.details.detailPhoto.split('?')[0] } });
  assert.deepEqual([after.sprite, after.revision], [webp, revision]);
  assert.deepEqual(without(after), without(before));
  for (const photo of [after.photo, after.cutout, after.details.detailPhoto, ...after.gallery]) {
    assert.equal((await api(photo.slice('/api/'.length), { cookie: alice })).status, 200);
  }
  // The revision it was read at is spent.
  assert.equal((await save({ sprite: webp, revision: before.revision })).status, 409);
});

test('a shared tank is sent again only when something in it has changed', async t => {
  const { api, login } = await startFixture(t);
  const alice = await login(accounts.alice);
  const first = specimen('먼저 온 표본');
  assert.equal((await api('specimens', { cookie: alice, method: 'POST', data: first })).status, 201);
  const { viewerToken } = await (await api('aquarium/share', { cookie: alice, method: 'POST' })).json();
  const view = async (known, token = viewerToken) => {
    const response = await api('viewer', { headers: { ...(token && { 'X-Aquadex-Viewer': token }), ...(known && { 'X-Aquadex-Known': known }) } });
    assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
    return { status: response.status, ...await response.json() };
  };
  const sent = await view();
  assert.match(sent.tag, /^[0-9a-f]{32}$/);
  const [record] = sent.stock.freshwater;

  // Nothing has changed: that is all the answer says.
  assert.deepEqual(await view(sent.tag), { status: 200, unchanged: true });
  // A tag that is another's, or no tag at all, gets the whole tank.
  for (const known of ['0123456789abcdef0123456789abcdef', 'not a tag', '"' + sent.tag + '"']) {
    const whole = await view(known);
    assert.deepEqual([whole.status, whole.tag, whole.stock.freshwater.length], [200, sent.tag, 1], known);
  }
  // The tag opens nothing without the link, nor with another's.
  assert.equal((await view(sent.tag, null)).status, 404);
  assert.equal((await view(sent.tag, 'c'.repeat(32))).status, 404);

  // A specimen changed, one added, the title or the researcher changed, one removed: each is sent anew.
  const tags = new Set([sent.tag]);
  let latest = sent.tag;
  const changed = async () => {
    const next = await view(latest);
    assert.equal(next.unchanged, undefined);
    assert.equal(tags.has(next.tag), false);
    tags.add(next.tag);
    latest = next.tag;
    assert.deepEqual(await view(latest), { status: 200, unchanged: true });
    return next;
  };
  const path = 'specimens/' + first.id;
  assert.equal((await api(path, { cookie: alice, method: 'PUT', data: { ...first, revision: record.revision, displaySize: 120 } })).status, 200);
  assert.equal((await changed()).stock.freshwater[0].displaySize, 120);
  const second = { ...specimen('나중에 온 표본'), tank: 'marine' };
  assert.equal((await api('specimens', { cookie: alice, method: 'POST', data: second })).status, 201);
  assert.equal((await changed()).stock.marine.length, 1);
  assert.equal((await api('aquarium', { cookie: alice, method: 'PUT', data: { title: '새 이름' } })).status, 200);
  assert.equal((await changed()).title, '새 이름');
  const profile = { name: '연구자', affiliation: '', website: '', email: '', instagram: '', avatar: '' };
  assert.equal((await api('aquarium/researcher', { cookie: alice, method: 'PUT', data: profile })).status, 200);
  assert.equal((await changed()).researcher.name, '연구자');
  const [{ revision }] = (await (await api('specimens', { cookie: alice })).json()).marine;
  assert.equal((await api('specimens/' + second.id, { cookie: alice, method: 'DELETE', headers: { 'If-Match': revision } })).status, 200);
  assert.deepEqual((await changed()).stock.marine, []);
  // With the link closed, what a browser kept is not confirmed any more.
  assert.equal((await api('aquarium/share', { cookie: alice, method: 'DELETE' })).status, 200);
  assert.equal((await view(latest)).status, 404);
});

test('a single permitted editor can share photos, and other emails and old sessions cannot edit', async t => {
  const { api, db, login } = await startFixture(t, { editorEmails: ' ' + accounts.alice.email.toUpperCase() + ' ' });
  const alice = await login({ email: ' ' + accounts.alice.email.toUpperCase() + ' ' });
  assert.equal((await api('auth/login', { method: 'POST', data: { email: accounts.bob.email, password: fixturePassword } })).status, 403);
  assert.equal((await api('auth/code', { method: 'POST', data: { email: accounts.alice.email } })).status, 404);

  const formerToken = 'b'.repeat(64);
  const formerCookie = '__Host-aquadex=' + formerToken;
  await db.query(
    "INSERT INTO aquadex_sessions (token_hash, owner, email, expires_at) VALUES ($1, $2, $3, CURRENT_TIMESTAMP + INTERVAL '1 day')",
    [createHash('sha256').update(formerToken).digest('hex'), accounts.bob.id, accounts.bob.email],
  );
  assert.equal((await (await api('session', { cookie: formerCookie })).json()).authenticated, false);
  assert.equal((await api('specimens', { cookie: formerCookie })).status, 401);

  assert.equal((await api('specimens', { cookie: alice, method: 'POST', data: specimen('공유 표본') })).status, 201);
  const enabled = await api('aquarium/share', { cookie: alice, method: 'POST' });
  assert.equal(enabled.status, 200);
  const shared = viewer((await enabled.json()).viewerToken);
  const view = await api('viewer', shared);
  assert.equal(view.status, 200);
  const [record] = (await view.json()).stock.freshwater;
  assert.equal(record.details.name, '공유 표본');
  assert.equal((await api('viewer/photos/' + record.revision + '/0', shared)).status, 200);
  assert.equal((await api('aquarium/share', { ...shared, cookie: formerCookie, method: 'DELETE' })).status, 401);
  assert.equal((await api('specimens', { ...shared, method: 'POST', data: specimen('관람객 수정') })).status, 401);
});

test('viewer links allow only live shared galleries and never allow account operations', async t => {
  const { api, login, legacyToken } = await startFixture(t);
  const alice = await login(accounts.alice);
  const bob = await login(accounts.bob);
  const a = { ...specimen('공유 표본'), detailPhoto: dataURL(bobPhoto) };
  const b = specimen('별개의 수조', bobPhoto);
  assert.equal((await api('specimens', { cookie: alice, method: 'POST', data: a })).status, 201);
  assert.equal((await api('specimens', { cookie: bob, method: 'POST', data: b })).status, 201);
  const enable = cookie => api('aquarium/share', { cookie, method: 'POST' });
  const profile = {
    name: '테스트 연구자', affiliation: '테스트 연구실', website: 'https://example.test/',
    email: 'profile@example.test', instagram: 'https://www.instagram.com/example_profile/',
    avatar: dataURL(alicePhoto),
  };
  const emptyProfile = { name: '', affiliation: '', website: '', email: '', instagram: '', avatar: '' };
  const saveProfile = (data, options) => api('aquarium/researcher', { method: 'PUT', data, ...options });
  assert.equal((await saveProfile({ ...profile, affiliation: 'a'.repeat(121) }, { cookie: alice })).status, 400);
  assert.equal((await saveProfile({ ...profile, website: 'javascript:void(0)' }, { cookie: alice })).status, 400);
  assert.equal((await saveProfile({ ...profile, instagram: 'https://example.test/' }, { cookie: alice })).status, 400);
  assert.equal((await saveProfile({ ...profile, avatar: 'data:image/svg+xml;base64,PHN2Zy8+' }, { cookie: alice })).status, 400);
  assert.equal((await saveProfile({ ...profile, owner: accounts.bob.id }, { cookie: alice })).status, 200);
  assert.equal((await (await api('aquarium', { cookie: bob })).json()).researcherAvatar, '');
  const { viewerToken, viewerPhotos } = await (await enable(alice)).json();
  const shared = viewer(viewerToken);
  assert.match(viewerToken, /^[0-9a-f]{32}$/);
  assert.equal(viewerPhotos, true);
  assert.equal((await (await enable(alice)).json()).viewerToken, viewerToken);
  assert.equal((await api('viewer')).status, 404);
  const [bobRecord] = (await (await api('specimens', { cookie: bob })).json()).freshwater;
  const response = await api('viewer', shared);
  assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
  const { stock, researcher } = await response.json();
  assert.deepEqual(researcher, profile);
  assert.equal(stock.freshwater.length, 1);
  const [record] = stock.freshwater;
  assert.deepEqual(record.details, { name: a.details.name, scientific: a.details.scientific, taxonomy: a.details.taxonomy });
  assert.deepEqual(Object.keys(record).sort(), ['details', 'displaySize', 'headDirection', 'id', 'motionGroup', 'photoCount', 'revision', 'sprite']);
  assert.equal(record.motionGroup, 'Caridea');
  assert.equal(record.photoCount, 2);
  const gallery = 'viewer/photos/' + record.revision + '/';
  const photo = await api(gallery + '0', shared);
  assert.equal(photo.headers.get('Content-Type'), 'image/png');
  assert.equal(photo.headers.get('Cache-Control'), 'private, no-store');
  assert.deepEqual(Buffer.from(await photo.arrayBuffer()), bobPhoto);
  assert.deepEqual(Buffer.from(await (await api(gallery + '1', shared)).arrayBuffer()), alicePhoto);
  assert.equal((await api(gallery + '2', shared)).status, 404);
  assert.equal((await api(gallery + '0')).status, 404);
  assert.equal((await api('viewer/photos/' + bobRecord.revision + '/0', shared)).status, 404);
  assert.equal((await api('specimens/' + a.id + '/photo', shared)).status, 401);
  assert.equal((await api('aquarium', shared)).status, 401);
  assert.equal((await saveProfile({ name: '', affiliation: '' }, shared)).status, 401);
  assert.equal((await api('aquarium/share', { ...shared, method: 'DELETE' })).status, 401);
  assert.equal((await api('specimens/' + a.id, { ...shared, method: 'PUT', data: a })).status, 401);
  assert.equal((await api(gallery + '0', { ...shared, method: 'DELETE' })).status, 401);
  const legacy = await (await api('viewer', viewer(legacyToken))).json();
  assert.equal(legacy.stock.freshwater[0].photoCount, 0);
  assert.deepEqual(legacy.researcher, emptyProfile);
  assert.equal((await (await enable(bob)).json()).viewerPhotos, false);
  assert.equal((await api('viewer/photos/' + bobRecord.revision + '/0', viewer(legacyToken))).status, 404);

  const edited = await api('specimens/' + a.id, { cookie: alice, method: 'PUT', data: { ...a, revision: record.revision, gallery: [0] } });
  const { revision } = await edited.json();
  assert.equal(edited.status, 200);
  const updatedGallery = 'viewer/photos/' + revision + '/';
  assert.equal((await api(gallery + '1', shared)).status, 404);
  assert.equal((await api(updatedGallery + '0', shared)).status, 200);
  assert.equal((await api(updatedGallery + '1', shared)).status, 404);
  assert.equal((await api('aquarium/share', { cookie: alice, method: 'DELETE' })).status, 200);
  assert.equal((await api('viewer', shared)).status, 404);
  assert.equal((await api(updatedGallery + '0', shared)).status, 404);
  const replacement = await (await enable(alice)).json();
  const newLink = viewer(replacement.viewerToken);
  assert.notEqual(replacement.viewerToken, viewerToken);
  assert.equal((await saveProfile({ name: '', affiliation: '' }, { cookie: alice })).status, 200);
  assert.equal((await (await api('viewer', newLink)).json()).researcher.avatar, profile.avatar);
  assert.equal((await saveProfile({ name: '', affiliation: '', avatar: '' }, { cookie: alice })).status, 200);
  assert.deepEqual((await (await api('viewer', newLink)).json()).researcher, emptyProfile);
  assert.equal((await api(updatedGallery + '0', newLink)).status, 200);
  assert.equal((await api('specimens/' + a.id, { cookie: alice, method: 'DELETE', headers: { 'If-Match': revision } })).status, 200);
  assert.equal((await api(updatedGallery + '0', newLink)).status, 404);
  assert.deepEqual((await (await api('viewer', newLink)).json()).stock, emptyStock);
});

test('Supabase client roles cannot bypass Aquadex or read its private bucket through a broad policy', async t => {
  const { db } = await startFixture(t);
  await db.exec("INSERT INTO storage.objects VALUES ('specimen-photos', 'private.png'), ('another-bucket', 'other.png')");
  const { rows: [bucket] } = await db.query("SELECT public FROM storage.buckets WHERE id = 'specimen-photos'");
  assert.equal(bucket.public, false);
  for (const role of ['anon', 'authenticated']) {
    await db.exec('SET ROLE ' + role);
    try {
      for (const table of ['specimens', 'aquarium_settings', 'aquadex_sessions']) {
        await assert.rejects(db.query('SELECT * FROM public.' + table), { code: '42501' });
      }
      const { rows } = await db.query('SELECT name FROM storage.objects');
      assert.deepEqual(rows, [{ name: 'other.png' }]);
      await assert.rejects(db.query("INSERT INTO storage.objects VALUES ('specimen-photos', 'blocked.png')"), { code: '42501' });
    } finally {
      await db.exec('RESET ROLE');
    }
  }
});

test('no Supabase client role, service_role included, can read or write Aquadex tables; only the server connection can', async t => {
  const { db } = await startFixture(t);
  const owner = accounts.alice.id;
  await db.query("INSERT INTO specimens (owner, id, tank, sprite, metadata, revision, created_at) VALUES ($1, 'seed', 'freshwater', 'x', '{}', 'r', 1)", [owner]);
  await db.query("INSERT INTO aquadex_sessions VALUES ($1, $2, 'alice@example.test', now() + interval '1 hour')", ['a'.repeat(64), owner]);
  const attempts = {
    specimens: [
      'SELECT * FROM public.specimens',
      `INSERT INTO public.specimens (owner, id, tank, sprite, metadata, revision, created_at) VALUES ('${owner}', 'x', 'marine', 'x', '{}', 'r', 1)`,
      `UPDATE public.specimens SET owner = '${accounts.bob.id}'`,
      'DELETE FROM public.specimens',
    ],
    aquarium_settings: [
      'SELECT * FROM public.aquarium_settings',
      `INSERT INTO public.aquarium_settings (owner) VALUES ('${owner}')`,
      "UPDATE public.aquarium_settings SET viewer_token = NULL, viewer_photos = false",
      'DELETE FROM public.aquarium_settings',
    ],
    aquadex_sessions: [
      'SELECT * FROM public.aquadex_sessions',
      `INSERT INTO public.aquadex_sessions VALUES ('${'b'.repeat(64)}', '${owner}', 'x@example.test', now())`,
      "UPDATE public.aquadex_sessions SET expires_at = now() + interval '1 year'",
      'DELETE FROM public.aquadex_sessions',
    ],
  };
  // service_role bypasses RLS, so only the revoked grants keep it out: the server uses the table owner instead.
  for (const role of ['anon', 'authenticated', 'service_role']) {
    await db.exec('SET ROLE ' + role);
    try {
      for (const statements of Object.values(attempts)) {
        for (const sql of statements) await assert.rejects(db.query(sql), { code: '42501' }, role + ': ' + sql);
      }
    } finally {
      await db.exec('RESET ROLE');
    }
  }
  assert.equal((await db.query("SELECT count(*)::int AS n FROM specimens WHERE id = 'seed' AND owner = $1", [owner])).rows[0].n, 1);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM aquadex_sessions')).rows[0].n, 1);
  await db.exec('BEGIN');
  for (const statements of Object.values(attempts)) {
    for (const sql of statements) await db.query(sql);
  }
  await db.exec('ROLLBACK');
});
