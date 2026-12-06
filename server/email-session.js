import { createHash, randomBytes } from 'node:crypto';

const cookie = '__Host-aquadex';
const sessionSeconds = 60 * 60 * 24 * 30;
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ownerPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

const digest = token => createHash('sha256').update(token).digest('hex');
const normalizeEmail = email => typeof email === 'string' ? email.trim().toLowerCase() : '';
const json = (data, status = 200, headers = {}) => Response.json(data, {
  status,
  headers: { 'Cache-Control': 'private, no-store', ...headers },
});

function sessionToken(request) {
  const cookies = request.headers.get('Cookie')?.split(';') ?? [];
  const stored = cookies.map(value => value.trim()).find(value => value.startsWith(cookie + '='));
  const token = stored?.slice(cookie.length + 1);
  return /^[a-f0-9]{64}$/.test(token ?? '') ? token : null;
}

function sessionCookie(token, age) {
  return cookie + '=' + token + '; Path=/; Max-Age=' + age + '; HttpOnly; Secure; SameSite=Lax';
}

export async function emailIdentity(request, { pool, auth }) {
  const token = sessionToken(request);
  if (!token) return null;
  const { rows } = await pool.query(
    'SELECT owner, email FROM aquadex_sessions WHERE token_hash = $1 AND expires_at > CURRENT_TIMESTAMP',
    [digest(token)]
  );
  const [user] = rows;
  if (!user || !auth.editorEmails.has(normalizeEmail(user.email))) return null;
  return { ...user, name: user.email };
}

async function supabaseAuth(env, route, body) {
  return fetch(new URL('/auth/v1/' + route, env.auth.origin), {
    method: 'POST',
    headers: { apikey: env.auth.key, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

export async function emailAuth(request, url, env) {
  if (request.method !== 'POST') return json({ error: '요청한 페이지를 찾을 수 없어요.' }, 404);
  if (request.headers.get('Origin') !== url.origin || request.headers.get('Sec-Fetch-Site') === 'cross-site') {
    return json({ error: '아쿠아덱스에서 다시 시도해 주세요.' }, 403);
  }

  if (url.pathname === '/api/auth/logout') {
    const token = sessionToken(request);
    if (token) await env.pool.query('DELETE FROM aquadex_sessions WHERE token_hash = $1', [digest(token)]);
    return json({ ok: true }, 200, { 'Set-Cookie': sessionCookie('', 0) });
  }
  if (url.pathname !== '/api/auth/login') {
    return json({ error: '요청한 페이지를 찾을 수 없어요.' }, 404);
  }

  const data = await request.json().catch(() => null);
  const email = normalizeEmail(data?.email);
  if (email.length > 254 || !emailPattern.test(email)) {
    return json({ error: '이메일 주소를 확인해 주세요.' }, 400);
  }
  if (!env.auth.editorEmails.has(email)) {
    return json({ error: '편집이 허용된 이메일로 로그인해 주세요.' }, 403);
  }

  const { password } = data;
  if (typeof password !== 'string' || !password || password.length > 1024) {
    return json({ error: '비밀번호를 확인해 주세요.' }, 400);
  }
  const response = await supabaseAuth(env, 'token?grant_type=password', { email, password });
  if (response.status === 429) return json({ error: '잠시 뒤 다시 로그인해 주세요.' }, 429);
  if (response.status >= 500) return json({ error: '로그인 서비스에 연결하지 못했어요. 다시 시도해 주세요.' }, 502);
  if (!response.ok) return json({ error: '이메일 또는 비밀번호를 확인해 주세요.' }, 401);
  const { user } = await response.json();
  if (!user?.email_confirmed_at || !ownerPattern.test(user.id ?? '') || normalizeEmail(user.email) !== email) {
    return json({ error: '이메일 주소를 확인하지 못했어요.' }, 401);
  }

  const activeToken = randomBytes(32).toString('hex');
  const previous = sessionToken(request);
  await env.pool.query(
    'WITH stale_sessions AS (' +
    '  DELETE FROM aquadex_sessions WHERE expires_at <= CURRENT_TIMESTAMP OR token_hash = $1' +
    ') ' +
    'INSERT INTO aquadex_sessions (token_hash, owner, email, expires_at) ' +
    'VALUES ($2, $3, $4, CURRENT_TIMESTAMP + ($5 * INTERVAL \'1 second\'))',
    [previous ? digest(previous) : null, digest(activeToken), user.id, email, sessionSeconds]
  );
  return json({ ok: true }, 200, { 'Set-Cookie': sessionCookie(activeToken, sessionSeconds) });
}
