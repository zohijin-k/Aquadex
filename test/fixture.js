import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { Readable } from 'node:stream';
import { PGlite } from '@electric-sql/pglite';
import { createDispatch } from '../api/dispatch.js';
import { postgresBinding, supabaseEnvironment } from '../server/supabase.js';

const config = JSON.parse(await readFile(new URL('../vercel.json', import.meta.url)));
const apiRewrite = config.rewrites.find(rule => rule.source.startsWith('/api/'));
const mineRewrite = config.rewrites.find(rule => rule.source === '/mine');
const publicRoot = new URL('../public/', import.meta.url);
const types = new Map([
  ['html', 'text/html'], ['css', 'text/css'], ['js', 'text/javascript'], ['mjs', 'text/javascript'],
  ['png', 'image/png'], ['jpg', 'image/jpeg'], ['webp', 'image/webp'], ['svg', 'image/svg+xml'],
  ['wasm', 'application/wasm'],
]);

export const otp = '123456';
export const accounts = {
  alice: { id: 'aa000000-0000-4000-a000-000000000001', email: 'alice@example.test' },
  bob: { id: 'bb000000-0000-4000-a000-000000000002', email: 'bob@example.test' },
};

export async function startFixture(t, { editorEmails = Object.values(accounts).map(account => account.email).join(',') } = {}) {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    CREATE ROLE anon;
    CREATE ROLE authenticated;
    CREATE ROLE service_role BYPASSRLS;
    CREATE SCHEMA auth;
    CREATE TABLE auth.users (id uuid PRIMARY KEY);
    CREATE SCHEMA storage;
    CREATE TABLE storage.buckets (id text PRIMARY KEY, name text, public boolean,
      file_size_limit integer, allowed_mime_types text[]);
    CREATE TABLE storage.objects (bucket_id text, name text);
    ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
    GRANT USAGE ON SCHEMA storage TO anon, authenticated, service_role;
    GRANT SELECT, INSERT, UPDATE, DELETE ON storage.objects TO anon, authenticated, service_role;
    CREATE POLICY fixture_broad_policy ON storage.objects FOR ALL TO anon, authenticated USING (TRUE);
  `);
  await db.exec(await readFile(new URL('../supabase/migrations/20261206000000_aquadex.sql', import.meta.url), 'utf8'));
  await db.query('INSERT INTO auth.users VALUES ($1), ($2)', [accounts.alice.id, accounts.bob.id]);
  const legacyToken = '1'.repeat(32);
  await db.query('INSERT INTO aquarium_settings (owner, title, viewer_token) VALUES ($1, $2, $3)',
    [accounts.bob.id, '기존 수조', legacyToken]);
  await db.exec(await readFile(new URL('../supabase/migrations/20261206000100_viewer_photos.sql', import.meta.url), 'utf8'));
  await db.exec(await readFile(new URL('../supabase/migrations/20261206000200_researcher_profile.sql', import.meta.url), 'utf8'));
  await db.exec(await readFile(new URL('../supabase/migrations/20261206000300_researcher_contacts.sql', import.meta.url), 'utf8'));

  const sentCodes = new Set();
  const objects = new Map();
  const apiRequests = [];
  let dispatch;

  async function route(request) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/auth/v1/')) {
      assert.equal(request.headers.get('apikey'), 'sb_publishable_fixture');
      const { email, token, type, create_user } = await request.json();
      const account = Object.values(accounts).find(entry => entry.email === email);
      if (!account) return new Response(null, { status: 400 });
      if (url.pathname === '/auth/v1/otp') {
        assert.equal(create_user, true);
        sentCodes.add(email);
        return Response.json({});
      }
      assert.equal(url.pathname, '/auth/v1/verify');
      if (type !== 'email' || token !== otp || !sentCodes.delete(email)) {
        return Response.json({}, { status: 403 });
      }
      return Response.json({ user: { ...account, email_confirmed_at: new Date().toISOString() } });
    }

    if (url.pathname.startsWith('/storage/v1/object/')) {
      assert.equal(request.headers.get('apikey'), 'sb_secret_fixture');
      const key = url.pathname.split('/').at(-1);
      if (request.method === 'POST' && url.pathname.startsWith('/storage/v1/object/specimen-photos/')) {
        objects.set(key, { body: await request.arrayBuffer(), type: request.headers.get('Content-Type') });
        return Response.json({});
      }
      if (request.method === 'DELETE' && url.pathname === '/storage/v1/object/specimen-photos') {
        const { prefixes } = await request.json();
        for (const prefix of prefixes) objects.delete(prefix);
        return Response.json({});
      }
      assert.equal(request.method, 'GET');
      assert.ok(url.pathname.startsWith('/storage/v1/object/authenticated/specimen-photos/'));
      const object = objects.get(key);
      return object ? new Response(object.body, { headers: { 'Content-Type': object.type } })
        : new Response(null, { status: 404 });
    }

    if (url.pathname.startsWith('/api/')) {
      apiRequests.push(url.pathname);
      if (url.pathname === '/api/dispatch') return dispatch.fetch(request);
      const destination = new URL(apiRewrite.destination.replace(':aquadexPath', url.pathname.slice(5)), url.origin);
      for (const [key, value] of url.searchParams) destination.searchParams.append(key, value);
      return dispatch.fetch(new Request(destination, request));
    }

    const path = url.pathname === mineRewrite.source ? mineRewrite.destination : url.pathname;
    const file = path === '/' ? 'index.html' : path.slice(1);
    try {
      const body = await readFile(new URL(file, publicRoot));
      return new Response(body, { headers: { 'Content-Type': types.get(file.split('.').at(-1)) ?? 'application/octet-stream' } });
    } catch (error) {
      if (error.code === 'ENOENT') return new Response(null, { status: 404 });
      throw error;
    }
  }

  const server = createServer(async (incoming, outgoing) => {
    try {
      const request = new Request(new URL(incoming.url, origin), {
        method: incoming.method, headers: incoming.headers, duplex: 'half',
        body: ['GET', 'HEAD'].includes(incoming.method) ? undefined : Readable.toWeb(incoming),
      });
      const response = await route(request);
      outgoing.writeHead(response.status, Object.fromEntries(response.headers));
      if (response.body) Readable.fromWeb(response.body).pipe(outgoing);
      else outgoing.end();
    } catch (error) {
      t.diagnostic(error.stack);
      outgoing.writeHead(500).end();
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;
  t.after(() => new Promise(resolve => server.close(resolve)));

  const environment = supabaseEnvironment({
    DATABASE_URL: 'postgres://fixture@127.0.0.1:1/fixture', SUPABASE_URL: origin,
    SUPABASE_SECRET_KEY: 'sb_secret_fixture', SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_fixture',
    AQUADEX_EDITOR_EMAILS: editorEmails,
  });
  t.after(() => environment.pool.end());
  dispatch = createDispatch(() => ({ ...environment, pool: db, DB: postgresBinding(db) }));

  function api(path, { method = 'GET', cookie, data, headers = {} } = {}) {
    return fetch(origin + '/api/' + path, {
      method,
      headers: {
        Origin: origin, ...(cookie && { Cookie: cookie }),
        ...(data && { 'Content-Type': 'application/json' }), ...headers,
      },
      body: data && JSON.stringify(data),
    });
  }

  async function login(account) {
    const { email } = account;
    assert.equal((await api('auth/code', { method: 'POST', data: { email } })).status, 200);
    const verified = await api('auth/verify', { method: 'POST', data: { email, token: otp } });
    assert.equal(verified.status, 200);
    const cookie = verified.headers.get('Set-Cookie');
    assert.match(cookie, /^__Host-aquadex=[0-9a-f]{64}; Path=\/; Max-Age=\d+; HttpOnly; Secure; SameSite=Lax$/);
    return cookie.split(';')[0];
  }

  return { origin, db, api, login, legacyToken, apiRequests };
}
