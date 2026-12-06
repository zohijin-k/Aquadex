import aquarium from '../worker/index.js';
import { emailAuth, emailIdentity } from '../server/email-session.js';
import { supabaseEnvironment } from '../server/supabase.js';

export function createDispatch(loadEnvironment = () => supabaseEnvironment(process.env)) {
  let environment;

  return {
    async fetch(incoming) {
      const url = new URL(incoming.url);
      let request = incoming;
      if (url.pathname === '/api/dispatch') {
        const path = url.searchParams.get('__aquadex_path');
        if (!path || !/^[a-z0-9-]+(?:\/[a-z0-9-]+)*$/i.test(path)) {
          return Response.json({ error: '요청한 페이지를 찾을 수 없어요.' }, { status: 404 });
        }
        url.pathname = '/api/' + path;
        url.searchParams.delete('__aquadex_path');
        request = new Request(url, {
          method: incoming.method,
          headers: incoming.headers,
          body: incoming.body,
          signal: incoming.signal,
          duplex: 'half',
        });
      }
      try {
        environment ??= loadEnvironment();
        if (url.pathname.startsWith('/api/auth/')) return await emailAuth(request, url, environment);

        return await aquarium.fetch(request, {
          ...environment,
          authenticate: req => emailIdentity(req, environment),
        });
      } catch (error) {
        console.error('Aquadex request failed', error?.code ?? error?.name ?? 'Error');
        return Response.json(
          { error: '저장 공간에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.' },
          { status: 503, headers: { 'Cache-Control': 'private, no-store' } }
        );
      }
    },
  };
}

export default createDispatch();
