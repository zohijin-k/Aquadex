import pg from 'pg';

export function postgresBinding(pool) {
  return {
    prepare(sql) {
      let position = 0;
      const statement = sql.replace(/\?/g, () => '$' + (++position));
      return {
        bind(...values) {
          const query = () => pool.query(statement, values);
          return {
            async first() { return (await query()).rows[0] ?? null; },
            async all() { return { results: (await query()).rows }; },
            async run() { return { meta: { changes: (await query()).rowCount } }; },
          };
        },
      };
    },
  };
}

function objectName(path) {
  return path.split('/').slice(1).map(encodeURIComponent).join('/');
}

function privateBucket(origin, key) {
  const objects = new URL('/storage/v1/object/specimen-photos', origin);
  const params = { apikey: key };
  const headers = key.startsWith('sb_secret_') ? params : { ...params, Authorization: 'Bearer ' + key };

  return {
    async put(path, body, { httpMetadata }) {
      const response = await fetch(objects + '/' + objectName(path), {
        method: 'POST', headers: { ...headers, 'Content-Type': httpMetadata.contentType }, body,
      });
      if (!response.ok) throw new Error('Storage upload failed (' + response.status + ')');
    },
    async get(path) {
      const prefix = new URL('/storage/v1/object/authenticated/specimen-photos/', origin);
      const response = await fetch(prefix + objectName(path), { headers });
      if (response.status === 404) return null;
      if (!response.ok) throw new Error('Storage read failed (' + response.status + ')');
      return { body: response.body, httpMetadata: { contentType: response.headers.get('Content-Type') } };
    },
    async delete(paths) {
      const response = await fetch(objects, {
        method: 'DELETE',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ prefixes: paths.map(objectName) }),
      });
      if (!response.ok) throw new Error('Storage deletion failed (' + response.status + ')');
    },
  };
}

export function supabaseEnvironment(processEnv) {
  const { DATABASE_URL, SUPABASE_URL, SUPABASE_SECRET_KEY, SUPABASE_PUBLISHABLE_KEY, AQUADEX_EDITOR_EMAILS = '' } = processEnv;
  if (![DATABASE_URL, SUPABASE_URL, SUPABASE_SECRET_KEY, SUPABASE_PUBLISHABLE_KEY].every(Boolean)) {
    const error = new Error('Missing Aquadex server configuration');
    error.code = 'AQUADEX_CONFIGURATION_MISSING';
    throw error;
  }
  const connection = URL.parse(DATABASE_URL);
  if (!connection?.hostname || !['postgres:', 'postgresql:'].includes(connection.protocol)) {
    const error = new Error('Invalid PostgreSQL connection URL');
    error.code = 'AQUADEX_DATABASE_URL_INVALID';
    throw error;
  }
  const pool = new pg.Pool({
    connectionString: DATABASE_URL,
    max: 3,
    connectionTimeoutMillis: 5000,
    idleTimeoutMillis: 10000,
  });
  pool.on('error', error => console.error('Idle database connection failed', error.code));
  const editorEmails = new Set(AQUADEX_EDITOR_EMAILS.split(',').map(email => email.trim().toLowerCase()).filter(Boolean));
  return {
    pool,
    DB: postgresBinding(pool),
    BUCKET: privateBucket(SUPABASE_URL, SUPABASE_SECRET_KEY),
    auth: { origin: SUPABASE_URL, key: SUPABASE_PUBLISHABLE_KEY, editorEmails },
  };
}
