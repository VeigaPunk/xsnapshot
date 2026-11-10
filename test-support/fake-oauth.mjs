/** Test-only OAuth 2.0 provider on loopback: authorize, token and userinfo.
 * Codes are single-use, bound to the redirect URI and the PKCE S256 challenge.
 * All credentials are fake. It never listens on a public interface.
 */
import { createServer } from 'node:http';
import { once } from 'node:events';
import { createHash, randomBytes } from 'node:crypto';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const challengeOf = verifier => createHash('sha256').update(verifier).digest('base64url');

export async function startFakeOAuth({
  clientId = 'fake-kimi-client',
  clientSecret = 'fake-kimi-secret-not-real',
  user = { sub: 'fake-user-1', name: 'Fake Kimi User' },
  deny = false,
  port = 0,
} = {}) {
  const codes = new Map(), tokens = new Set(), requests = [];
  const server = createServer(async (incoming, outgoing) => {
    const url = new URL(incoming.url, 'http://127.0.0.1');
    const send = (status, body) => {
      outgoing.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      outgoing.end(JSON.stringify(body));
    };
    const redirect = location => { outgoing.writeHead(302, { location, 'cache-control': 'no-store' }); outgoing.end(); };
    let body = '';
    for await (const chunk of incoming) body += chunk;
    requests.push({ method: incoming.method, path: url.pathname, query: url.search, body, headers: incoming.headers });

    if (incoming.method === 'GET' && url.pathname === '/authorize') {
      const query = url.searchParams;
      let target;
      try { target = new URL(query.get('redirect_uri')); } catch { return send(400, { error: 'invalid_request' }); }
      if (target.protocol !== 'http:' || !['127.0.0.1', 'localhost'].includes(target.hostname)) return send(400, { error: 'invalid_request' });
      if (query.get('response_type') !== 'code' || query.get('client_id') !== clientId || !query.get('state')
          || query.get('code_challenge_method') !== 'S256' || !/^[A-Za-z0-9_-]{43}$/.test(query.get('code_challenge') || '')) {
        return send(400, { error: 'invalid_request' });
      }
      target.searchParams.set('state', query.get('state'));
      target.searchParams.delete('error');
      target.searchParams.delete('error_description');
      if (deny) {
        target.searchParams.set('error', 'access_denied');
        target.searchParams.set('error_description', 'fake provider says the user refused');
        return redirect(target.href);
      }
      const code = randomBytes(16).toString('hex');
      codes.set(code, { challenge: query.get('code_challenge'), redirectUri: target.origin + target.pathname });
      target.searchParams.set('code', code);
      return redirect(target.href);
    }

    if (incoming.method === 'POST' && url.pathname === '/token') {
      const form = new URLSearchParams(body);
      const grant = codes.get(form.get('code'));
      codes.delete(form.get('code'));
      if (form.get('grant_type') !== 'authorization_code' || form.get('client_id') !== clientId
          || form.get('client_secret') !== clientSecret || !grant || form.get('redirect_uri') !== grant.redirectUri
          || challengeOf(form.get('code_verifier') || '') !== grant.challenge) {
        return send(400, { error: 'invalid_grant' });
      }
      const token = randomBytes(24).toString('base64url');
      tokens.add(token);
      return send(200, { access_token: token, token_type: 'Bearer', expires_in: 600 });
    }

    if (incoming.method === 'GET' && url.pathname === '/userinfo') {
      const bearer = /^Bearer (\S+)$/.exec(incoming.headers.authorization || '');
      if (!bearer || !tokens.has(bearer[1])) return send(401, { error: 'invalid_token' });
      return send(200, user);
    }
    send(404, { error: 'not_found' });
  });
  server.listen(port, '127.0.0.1');
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;
  return {
    origin,
    requests,
    env: {
      KIMI_CLIENT_ID: clientId,
      KIMI_CLIENT_SECRET: clientSecret,
      KIMI_AUTHORIZE_URL: `${origin}/authorize`,
      KIMI_TOKEN_URL: `${origin}/token`,
      KIMI_USERINFO_URL: `${origin}/userinfo`,
    },
    async close() { const closed = new Promise(done => server.close(done)); server.closeAllConnections(); await closed; },
  };
}

// `node test-support/fake-oauth.mjs [port]` prints the provider's KIMI_* variables as JSON.
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const provider = await startFakeOAuth({ port: Number(process.argv[2] || 0) });
  console.log(JSON.stringify(provider.env));
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => provider.close());
}
