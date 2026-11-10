import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, createHmac } from 'node:crypto';
import * as start from '../functions/auth/[provider].js';
import * as callback from '../functions/auth/[provider]/callback.js';
import * as logout from '../functions/auth/logout.js';
import { readSession } from '../functions/_lib/session.js';
import { CONTENT_SECURITY_POLICY } from '../functions/_lib/security.js';
import { startFakeOAuth } from '../test-support/fake-oauth.mjs';

const origin = 'https://example.test';
const secret = 'test-only-session-secret-0123456789abcdef';
const env = {
  SESSION_SECRET: secret,
  GOOGLE_CLIENT_ID: 'fake-google-id.apps.example', GOOGLE_CLIENT_SECRET: 'fake-google-secret',
  GITHUB_CLIENT_ID: 'fake-github-id', GITHUB_CLIENT_SECRET: 'fake-github-secret',
  X_CLIENT_ID: 'fake-x-id', X_CLIENT_SECRET: 'fake-x-secret',
  KIMI_CLIENT_ID: 'fake-kimi-id', KIMI_CLIENT_SECRET: 'fake-kimi-secret',
  KIMI_AUTHORIZE_URL: 'https://kimi.example.test/oauth/authorize?tenant=t1',
  KIMI_TOKEN_URL: 'https://kimi.example.test/oauth/token',
  KIMI_USERINFO_URL: 'https://kimi.example.test/oauth/userinfo',
  KIMI_SCOPE: 'profile',
};
const sha = value => createHash('sha256').update(value).digest('hex');
const challengeOf = verifier => createHash('sha256').update(verifier).digest('base64url');
const nowSeconds = () => Math.floor(Date.now() / 1000);

function cookies(response) {
  return Object.fromEntries(response.headers.getSetCookie().map(line => {
    const [pair, ...attributes] = line.split(';').map(part => part.trim());
    const at = pair.indexOf('=');
    return [pair.slice(0, at), { value: pair.slice(at + 1), attributes }];
  }));
}
function protectedHeaders(response) {
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(response.headers.get('x-robots-tag'), 'noindex, nofollow');
  assert.equal(response.headers.get('content-security-policy'), CONTENT_SECURITY_POLICY);
  assert.equal(response.headers.get('referrer-policy'), 'no-referrer');
}
const flowPayload = value => JSON.parse(Buffer.from(value.split('.')[1], 'base64url').toString());
function forgedFlow(changes) {
  const payload = { s: 's'.repeat(43), v: 'v'.repeat(43), p: 'github', r: '/account', exp: nowSeconds() + 600, ...changes };
  const body = `v1.${Buffer.from(JSON.stringify(payload)).toString('base64url')}`;
  return `__Host-xs_oauth=${body}.${createHmac('sha256', secret).update(body).digest('base64url')}`;
}

async function begin(provider, query = '', base = origin, environment = env) {
  const response = await start.onRequestGet({ request: new Request(`${base}/auth/${provider}${query}`), env: environment, params: { provider } });
  return response;
}
async function startFlow(provider, query = '') {
  const response = await begin(provider, query);
  const flow = cookies(response)['__Host-xs_oauth'];
  const location = new URL(response.headers.get('location'));
  return { response, location, flowCookie: `__Host-xs_oauth=${flow.value}`, flow: flowPayload(flow.value) };
}
function finish(provider, query, cookie, environment = env, base = origin) {
  return callback.onRequestGet({
    request: new Request(`${base}/auth/${provider}/callback${query}`, cookie ? { headers: { cookie } } : {}),
    env: environment,
    params: { provider },
  });
}
async function withFetch(handler, fn) {
  const original = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (input, init = {}) => {
    const call = { url: String(input), init, headers: new Headers(init.headers), body: init.body === undefined ? '' : String(init.body) };
    calls.push(call);
    return handler(call, calls.length);
  };
  try { return await fn(calls); } finally { globalThis.fetch = original; }
}
const jsonResponse = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
function idToken(claims, header = { alg: 'RS256', typ: 'JWT' }) {
  const part = value => Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${part(header)}.${part(claims)}.${Buffer.from('provider-tls-authenticated-signature').toString('base64url')}`;
}
function assertFailed(response, outcome = 'failed') {
  assert.equal(response.status, 302);
  assert.equal(response.headers.get('location'), `/account?auth=${outcome}`);
  protectedHeaders(response);
  const set = cookies(response);
  assert.ok(set['__Host-xs_oauth'], 'flow cookie is cleared');
  assert.ok(set['__Host-xs_oauth'].attributes.includes('Max-Age=0'));
  assert.equal(set['__Host-xs_session'], undefined, 'no session is set');
}

const expectations = {
  google: { host: 'accounts.google.com', path: '/o/oauth2/v2/auth', scope: 'openid email', client: env.GOOGLE_CLIENT_ID },
  github: { host: 'github.com', path: '/login/oauth/authorize', scope: null, client: env.GITHUB_CLIENT_ID },
  x: { host: 'x.com', path: '/i/oauth2/authorize', scope: 'users.read tweet.read', client: env.X_CLIENT_ID },
  kimi: { host: 'kimi.example.test', path: '/oauth/authorize', scope: 'profile', client: env.KIMI_CLIENT_ID },
};

test('start redirects each provider with state, S256 challenge, scope and redirect URI, and sets the flow cookie', async () => {
  for (const [provider, expected] of Object.entries(expectations)) {
    const { response, location, flow } = await startFlow(provider);
    assert.equal(response.status, 302, provider);
    protectedHeaders(response);
    assert.equal(location.protocol, 'https:');
    assert.equal(location.host, expected.host);
    assert.equal(location.pathname, expected.path);
    const query = location.searchParams;
    assert.equal(query.get('response_type'), 'code');
    assert.equal(query.get('client_id'), expected.client);
    assert.equal(query.get('redirect_uri'), `${origin}/auth/${provider}/callback`);
    assert.equal(query.get('scope'), expected.scope, provider);
    assert.equal(query.get('code_challenge_method'), 'S256');
    assert.match(query.get('state'), /^[A-Za-z0-9_-]{43}$/);
    assert.equal(query.get('state'), flow.s);
    assert.equal(query.get('code_challenge'), challengeOf(flow.v));
    assert.ok(!location.href.includes(flow.v), 'verifier never appears in the authorize URL');
    assert.equal(flow.p, provider);
    assert.equal(flow.r, '/account');
    assert.ok(flow.exp > nowSeconds() && flow.exp <= nowSeconds() + 600);
    assert.ok(!location.href.includes(env[`${provider.toUpperCase()}_CLIENT_SECRET`]));
    const cookie = cookies(response)['__Host-xs_oauth'];
    for (const attribute of ['HttpOnly', 'SameSite=Lax', 'Path=/', 'Secure', 'Max-Age=600']) assert.ok(cookie.attributes.includes(attribute), attribute);
  }
  const kimi = (await startFlow('kimi')).location;
  assert.equal(kimi.searchParams.get('tenant'), 't1', 'existing authorize query parameters are kept');
  const second = await startFlow('github');
  const first = await startFlow('github');
  assert.notEqual(first.flow.s, second.flow.s);
  assert.notEqual(first.flow.v, second.flow.v);
});

test('loopback http start uses the plain flow cookie; other http hosts are unavailable', async () => {
  const loopback = await begin('github', '', 'http://127.0.0.1:8861');
  assert.equal(loopback.status, 302);
  const set = cookies(loopback);
  assert.ok(set.xs_oauth);
  assert.ok(!set.xs_oauth.attributes.includes('Secure'));
  assert.equal(new URL(loopback.headers.get('location')).searchParams.get('redirect_uri'), 'http://127.0.0.1:8861/auth/github/callback');
  const plain = await begin('github', '', 'http://example.test');
  assert.equal(plain.headers.get('location'), '/account?auth=unavailable');
  assert.deepEqual(plain.headers.getSetCookie(), []);
});

test('return accepts only / and /account', async () => {
  assert.equal((await startFlow('github', '?return=/')).flow.r, '/');
  assert.equal((await startFlow('github', '?return=/account')).flow.r, '/account');
  for (const value of ['//evil.example', 'https://evil.example/', '/account/', '/account?x=1', '/s/abc', '/%2F%2Fevil', '', 'account']) {
    assert.equal((await startFlow('github', `?return=${encodeURIComponent(value)}`)).flow.r, '/account', value);
  }
});

test('unknown or disabled providers redirect to unavailable without cookies', async () => {
  const disabled = { ...env, GITHUB_CLIENT_SECRET: '' };
  for (const [provider, environment] of [['facebook', env], ['__proto__', env], ['constructor', env], ['github', disabled], ['google', { ...env, SESSION_SECRET: '' }]]) {
    const response = await begin(provider, '', origin, environment);
    assert.equal(response.status, 302, provider);
    assert.equal(response.headers.get('location'), '/account?auth=unavailable');
    assert.deepEqual(response.headers.getSetCookie(), []);
    protectedHeaders(response);
  }
  const unknownCallback = await finish('facebook', '?code=c&state=s', null);
  assert.equal(unknownCallback.headers.get('location'), '/account?auth=failed');
  const flow = await startFlow('github');
  const disabledCallback = await finish('github', `?code=c&state=${flow.flow.s}`, flow.flowCookie, disabled);
  assertFailed(disabledCallback);
});

const successCases = {
  google: {
    respond: (call, n, flow) => n === 1 ? jsonResponse({ access_token: 'fake-at', id_token: idToken({ iss: 'https://accounts.google.com', aud: env.GOOGLE_CLIENT_ID, exp: nowSeconds() + 300, sub: '1098', email: 'ana@example.test', email_verified: true }) }) : null,
    calls: 1, subject: '1098', label: 'ana@example.test',
    check([token]) {
      assert.equal(token.url, 'https://oauth2.googleapis.com/token');
      const form = new URLSearchParams(token.body);
      assert.equal(form.get('client_id'), env.GOOGLE_CLIENT_ID);
      assert.equal(form.get('client_secret'), env.GOOGLE_CLIENT_SECRET);
    },
  },
  github: {
    respond: (call, n) => n === 1 ? jsonResponse({ access_token: 'fake-gh-token', token_type: 'bearer' }) : jsonResponse({ id: 583231, login: 'octocat', email: 'hidden@example.test' }),
    calls: 2, subject: '583231', label: '@octocat',
    check([token, user]) {
      assert.equal(token.url, 'https://github.com/login/oauth/access_token');
      assert.equal(token.headers.get('accept'), 'application/json');
      assert.equal(new URLSearchParams(token.body).get('client_secret'), env.GITHUB_CLIENT_SECRET);
      assert.equal(user.url, 'https://api.github.com/user');
      assert.equal(user.headers.get('authorization'), 'Bearer fake-gh-token');
      assert.ok(user.headers.get('user-agent'));
    },
  },
  x: {
    respond: (call, n) => n === 1 ? jsonResponse({ access_token: 'fake-x-token', token_type: 'bearer' }) : jsonResponse({ data: { id: '2244994945', username: 'xdev', name: 'X Dev' } }),
    calls: 2, subject: '2244994945', label: '@xdev',
    check([token, user]) {
      assert.equal(token.url, 'https://api.x.com/2/oauth2/token');
      assert.equal(token.init.method, 'POST');
      assert.equal(token.headers.get('authorization'), `Basic ${Buffer.from(`${env.X_CLIENT_ID}:${env.X_CLIENT_SECRET}`).toString('base64')}`);
      assert.equal(new URLSearchParams(token.body).get('client_secret'), null);
      assert.equal(user.url, 'https://api.x.com/2/users/me');
      assert.equal(user.headers.get('authorization'), 'Bearer fake-x-token');
    },
  },
  kimi: {
    respond: (call, n) => n === 1 ? jsonResponse({ access_token: 'fake-kimi-token' }) : jsonResponse({ sub: 'kimi-77', name: 'Kimi\u0000 Person' }),
    calls: 2, subject: 'kimi-77', label: 'Kimi Person',
    check([token, user]) {
      assert.equal(token.url, env.KIMI_TOKEN_URL);
      const form = new URLSearchParams(token.body);
      assert.equal(form.get('client_id'), env.KIMI_CLIENT_ID);
      assert.equal(form.get('client_secret'), env.KIMI_CLIENT_SECRET);
      assert.equal(user.url, env.KIMI_USERINFO_URL);
      assert.equal(user.headers.get('authorization'), 'Bearer fake-kimi-token');
    },
  },
};

test('callback succeeds for each provider: session set, flow cleared, return path honoured', async () => {
  for (const [provider, scenario] of Object.entries(successCases)) {
    const { flow, flowCookie } = await startFlow(provider, '?return=/');
    await withFetch((call, n) => scenario.respond(call, n, flow), async calls => {
      const response = await finish(provider, `?code=fake-code-1&state=${flow.s}`, flowCookie);
      assert.equal(response.status, 302, provider);
      assert.equal(response.headers.get('location'), '/');
      protectedHeaders(response);
      for (const call of calls) assert.equal(call.init.redirect, 'manual', 'provider replies are never followed');
      for (const call of calls) assert.ok(call.init.signal instanceof AbortSignal, 'outbound requests carry a timeout signal');
      const tokenForm = new URLSearchParams(calls[0].body);
      assert.equal(tokenForm.get('grant_type'), 'authorization_code');
      assert.equal(tokenForm.get('code'), 'fake-code-1');
      assert.equal(tokenForm.get('code_verifier'), flow.v);
      assert.equal(tokenForm.get('redirect_uri'), `${origin}/auth/${provider}/callback`);
      for (const call of calls.slice(1)) assert.ok(!call.url.includes(flow.v) && !call.body.includes(flow.v));
      scenario.check(calls);
      const set = cookies(response);
      assert.ok(set['__Host-xs_oauth'].attributes.includes('Max-Age=0'));
      const session = await readSession(new Request(`${origin}/`, { headers: { cookie: `__Host-xs_session=${set['__Host-xs_session'].value}` } }), env);
      assert.deepEqual(session, { userKey: sha(`${provider}:${scenario.subject}`), provider, label: scenario.label });
    });
  }
});

test('generic provider honours custom subject and label fields', async () => {
  const custom = { ...env, KIMI_SUBJECT_FIELD: 'user_id', KIMI_LABEL_FIELD: 'nickname', KIMI_SCOPE: '' };
  const begun = await start.onRequestGet({ request: new Request(`${origin}/auth/kimi`), env: custom, params: { provider: 'kimi' } });
  assert.equal(new URL(begun.headers.get('location')).searchParams.get('scope'), null);
  const flow = flowPayload(cookies(begun)['__Host-xs_oauth'].value);
  const cookie = `__Host-xs_oauth=${cookies(begun)['__Host-xs_oauth'].value}`;
  await withFetch((call, n) => n === 1 ? jsonResponse({ access_token: 't' }) : jsonResponse({ user_id: 42, nickname: 'K42', sub: 'ignored' }), async () => {
    const response = await finish('kimi', `?code=c&state=${flow.s}`, cookie, custom);
    const session = await readSession(new Request(`${origin}/`, { headers: { cookie: `__Host-xs_session=${cookies(response)['__Host-xs_session'].value}` } }), custom);
    assert.deepEqual(session, { userKey: sha('kimi:42'), provider: 'kimi', label: 'K42' });
  });
});

test('Google ID token with a wrong issuer, audience or expiry fails', async () => {
  const good = { iss: 'accounts.google.com', aud: env.GOOGLE_CLIENT_ID, exp: nowSeconds() + 300, sub: '1', email: 'a@example.test', email_verified: true };
  const variants = {
    issuer: { ...good, iss: 'https://evil.example' },
    audience: { ...good, aud: 'someone-else' },
    expired: { ...good, exp: nowSeconds() - 1 },
    'missing exp': { ...good, exp: undefined },
  };
  for (const [name, claims] of Object.entries(variants)) {
    const { flow, flowCookie } = await startFlow('google');
    await withFetch(() => jsonResponse({ access_token: 'a', id_token: idToken(claims) }), async () => {
      assertFailed(await finish('google', `?code=c&state=${flow.s}`, flowCookie));
    });
  }
  const { flow, flowCookie } = await startFlow('google');
  await withFetch(() => jsonResponse({ access_token: 'a', id_token: 'not-a-jwt' }), async () => {
    assertFailed(await finish('google', `?code=c&state=${flow.s}`, flowCookie));
  });
});
test('Google rejects an expiration at the current second and extra JWT segments', async () => {
  const claims = { iss: 'accounts.google.com', aud: env.GOOGLE_CLIENT_ID, exp: Date.now() / 1000, sub: '1', email: 'a@example.test', email_verified: true };
  for (const token of [idToken(claims), `${idToken({ ...claims, exp: nowSeconds() + 300 })}.extra`]) {
    const { flow, flowCookie } = await startFlow('google');
    await withFetch(() => jsonResponse({ id_token: token }), async () => {
      assertFailed(await finish('google', `?code=c&state=${flow.s}`, flowCookie));
    });
  }
});


test('callback rejects state mismatch, missing flow cookie and provider mismatch without calling the provider', async () => {
  await withFetch(() => { throw new Error('provider must not be called'); }, async calls => {
    const github = await startFlow('github');
    assertFailed(await finish('github', `?code=c&state=${'z'.repeat(43)}`, github.flowCookie));
    assertFailed(await finish('github', '?code=c', github.flowCookie));
    const missing = await finish('github', `?code=c&state=${github.flow.s}`, null);
    assert.equal(missing.headers.get('location'), '/account?auth=failed');
    assertFailed(await finish('google', `?code=c&state=${github.flow.s}`, github.flowCookie));
    const tampered = github.flowCookie.slice(0, -1) + (github.flowCookie.endsWith('A') ? 'B' : 'A');
    assertFailed(await finish('github', `?code=c&state=${github.flow.s}`, tampered));
    assertFailed(await finish('github', `?state=${github.flow.s}`, github.flowCookie));
    assert.equal(calls.length, 0);
  });
});

test('user refusal requires matching state and never echoes provider error text', async () => {
  await withFetch(() => { throw new Error('refusal must not call the provider'); }, async calls => {
    const { flow, flowCookie } = await startFlow('x');
    const answer = await finish('x', `?error=access_denied&error_description=Secret%20provider%20text&state=${flow.s}`, flowCookie);
    assertFailed(answer, 'denied');
    assert.equal(await answer.text(), '');
    const missing = await finish('x', '?error=access_denied&error_description=never+echo', flowCookie);
    assertFailed(missing);
    assert.equal(await missing.text(), '');
    const forged = await finish('x', `?error=access_denied&error_description=leak&state=${'z'.repeat(43)}`, flowCookie);
    assertFailed(forged);
    assert.equal(await forged.text(), '');
    const other = await startFlow('x');
    assertFailed(await finish('x', `?error=server_error&error_description=boom&state=${other.flow.s}`, other.flowCookie));
    assert.equal(calls.length, 0);
  });
});

test('token and userinfo failures redirect to failed', async () => {
  const failures = {
    'token 500 even with access_token': (call, n) => n === 1 ? jsonResponse({ access_token: 't' }, 500) : jsonResponse({ id: 1, login: 'octocat' }),
    'token error body with 200 and an access_token': (call, n) => n === 1 ? jsonResponse({ error: 'bad_verification_code', access_token: 't', error_description: 'leak me' }) : jsonResponse({ id: 1, login: 'octocat' }),
    'token body missing access_token': (call, n) => n === 1 ? jsonResponse({ token_type: 'bearer' }) : jsonResponse({ id: 1, login: 'octocat' }),
    'token empty access_token': (call, n) => n === 1 ? jsonResponse({ access_token: '' }) : jsonResponse({ id: 1, login: 'octocat' }),
    'token number access_token': (call, n) => n === 1 ? jsonResponse({ access_token: 1 }) : jsonResponse({ id: 1, login: 'octocat' }),
    'token non-JSON': () => new Response('<html>oops</html>', { status: 200 }),
    'token redirect': () => new Response(null, { status: 302, headers: { location: 'https://evil.example/' } }),
    'network failure or timeout': () => { throw new DOMException('timed out', 'TimeoutError'); },
    'userinfo 401 with identity': (call, n) => n === 1 ? jsonResponse({ access_token: 't' }) : jsonResponse({ id: 1, login: 'victim', error: 'private' }, 401),
    'userinfo redirect': (call, n) => n === 1 ? jsonResponse({ access_token: 't' }) : new Response(null, { status: 302, headers: { location: 'https://evil.example/' } }),
    'userinfo missing id': (call, n) => n === 1 ? jsonResponse({ access_token: 't' }) : jsonResponse({ login: 'octocat' }),
    'userinfo array': (call, n) => n === 1 ? jsonResponse({ access_token: 't' }) : jsonResponse([{ id: 1, login: 'a' }]),
  };
  for (const [name, handler] of Object.entries(failures)) {
    const { flow, flowCookie } = await startFlow('github');
    await withFetch(handler, async calls => {
      const response = await finish('github', `?code=c&state=${flow.s}`, flowCookie);
      assertFailed(response);
      assert.ok(!(await response.text()).includes('leak me'), name);
      assert.equal(calls.length, name.startsWith('userinfo ') ? 2 : 1, `${name}: failure stops at the correct provider call`);
    });
  }
});

test('flow fields are verified before exchange even when signed with the current key', async () => {
  await withFetch(() => { throw new Error('invalid flow must never reach provider'); }, async calls => {
    const state = 's'.repeat(43);
    const cases = [{ exp: nowSeconds() }, { s: 'forged-wrong-state' }, { s: {} }, { v: 'forged-verifier' }, { v: 123 }, { p: '__proto__' }, { r: 'https://evil.example/' }, { r: '//evil.example/' }, { r: '/account?code=other-person' }];
    for (const fields of cases) assertFailed(await finish('github', `?code=victim-code&state=${state}`, forgedFlow(fields)));
    assert.equal(calls.length, 0);
  });
});

test('oversized authorization codes are rejected before outbound fetch', async () => {
  const { flowCookie, flow } = await startFlow('github');
  await withFetch(() => jsonResponse({ access_token: 't' }), async calls => {
    assertFailed(await finish('github', `?code=${encodeURIComponent('x'.repeat(2049))}&state=${flow.s}`, flowCookie));
    assert.equal(calls.length, 0);
  });
});

test('Google enforces the expected signing algorithm and authorized presenter', async () => {
  const good = { iss: 'https://accounts.google.com', aud: env.GOOGLE_CLIENT_ID, exp: nowSeconds() + 300, sub: '1', email: 'a@example.test', email_verified: true };
  const cases = [
    idToken(good, { alg: 'none', typ: 'JWT' }),
    idToken(good, { alg: 'HS256', typ: 'JWT' }),
    idToken({ ...good, azp: 'another-client-id' }),
    idToken({ ...good, aud: [env.GOOGLE_CLIENT_ID, 'another-client-id'] }),
    idToken({ ...good, aud: [env.GOOGLE_CLIENT_ID, 'another-client-id'], azp: 'another-client-id' }),
  ];
  for (const token of cases) {
    const { flow, flowCookie } = await startFlow('google');
    await withFetch(() => jsonResponse({ id_token: token }), async () => {
      assertFailed(await finish('google', `?code=c&state=${flow.s}`, flowCookie));
    });
  }
});
test('Google accepts a registered-audience array with matching authorized presenter', async () => {
  const { flow, flowCookie } = await startFlow('google');
  const claims = { iss: 'https://accounts.google.com', aud: [env.GOOGLE_CLIENT_ID], azp: env.GOOGLE_CLIENT_ID, exp: nowSeconds() + 300, sub: '1098', email: 'ana@example.test', email_verified: true };
  await withFetch(() => jsonResponse({ id_token: idToken(claims) }), async () => {
    const response = await finish('google', `?code=c&state=${flow.s}`, flowCookie);
    assert.equal(response.headers.get('location'), '/account');
  });
});


test('unverified Google email is never used, but a valid subject signs in with a neutral label', async () => {
  for (const [email, verified] of [['unverified@example.test', false], ['unverified@example.test', undefined], ['unverified@example.test', 'false'], [undefined, true], [null, false], [123, false]]) {
    const { flow, flowCookie } = await startFlow('google');
    const claims = { iss: 'https://accounts.google.com', aud: env.GOOGLE_CLIENT_ID, exp: nowSeconds() + 300, sub: '1', email, email_verified: verified };
    await withFetch(() => jsonResponse({ id_token: idToken(claims) }), async () => {
      const response = await finish('google', `?code=c&state=${flow.s}`, flowCookie);
      const cookie = cookies(response)['__Host-xs_session'];
      const session = await readSession(new Request(`${origin}/`, { headers: { cookie: `__Host-xs_session=${cookie.value}` } }), env);
      assert.deepEqual(session, { userKey: sha('google:1'), provider: 'google', label: 'Google account' });
      assert.ok(cookies(response)['__Host-xs_oauth'].attributes.includes('Max-Age=0'));
    });
  }
  const { flow, flowCookie } = await startFlow('google');
  const claims = { iss: 'https://accounts.google.com', aud: env.GOOGLE_CLIENT_ID, exp: nowSeconds() + 300, sub: '1', email: 'verified@example.test', email_verified: true };
  await withFetch(() => jsonResponse({ id_token: idToken(claims) }), async () => {
    const response = await finish('google', `?code=c&state=${flow.s}`, flowCookie);
    const cookie = cookies(response)['__Host-xs_session'];
    const session = await readSession(new Request(`${origin}/`, { headers: { cookie: `__Host-xs_session=${cookie.value}` } }), env);
    assert.equal(session.label, 'verified@example.test');
  });
});

test('missing, empty, non-string or control-only labels use provider-neutral text for valid subjects', async () => {
  const cases = [
    { provider: 'github', subject: '583231', expected: 'GitHub account', user: { id: 583231 } },
    { provider: 'github', subject: '583231', expected: 'GitHub account', user: { id: 583231, login: '\r\n\u0000' } },
    { provider: 'x', subject: '2244994945', expected: 'X account', user: { data: { id: '2244994945' } } },
    { provider: 'x', subject: '2244994945', expected: 'X account', user: { data: { id: '2244994945', username: '\r\n\u0000' } } },
    { provider: 'kimi', subject: 'kimi-without-label', expected: 'Kimi account', user: { sub: 'kimi-without-label' } },
    { provider: 'kimi', subject: 'kimi-without-label', expected: 'Kimi account', user: { sub: 'kimi-without-label', name: null } },
    { provider: 'kimi', subject: 'kimi-without-label', expected: 'Kimi account', user: { sub: 'kimi-without-label', name: {} } },
    { provider: 'kimi', subject: 'kimi-without-label', expected: 'Kimi account', user: { sub: 'kimi-without-label', name: '\r\n\u0000' } },
  ];
  for (const { provider, subject, expected, user } of cases) {
    const { flow, flowCookie } = await startFlow(provider);
    await withFetch((call, n) => n === 1 ? jsonResponse({ access_token: 't' }) : jsonResponse(user), async () => {
      const response = await finish(provider, `?code=c&state=${flow.s}`, flowCookie);
      const cookie = cookies(response)['__Host-xs_session'];
      const session = await readSession(new Request(`${origin}/`, { headers: { cookie: `__Host-xs_session=${cookie.value}` } }), env);
      assert.deepEqual(session, { userKey: sha(`${provider}:${subject}`), provider, label: expected });
      assert.ok(cookies(response)['__Host-xs_oauth'].attributes.includes('Max-Age=0'));
      protectedHeaders(response);
    });
  }
});


test('provider subject accepts plain bounded strings and nonnegative safe integers only', async () => {
  const invalid = { empty: '', long: 'x'.repeat(257), object: {}, array: [], null: null, boolean: true, negative: -1, fractional: 1.5, unsafe: 9007199254740992 };
  for (const [name, id] of Object.entries(invalid)) {
    const { flow, flowCookie } = await startFlow('github');
    await withFetch((call, n) => n === 1 ? jsonResponse({ access_token: 't' }) : jsonResponse({ id, login: 'octocat' }), async () => {
      assertFailed(await finish('github', `?code=c&state=${flow.s}`, flowCookie));
    }, name);
  }
  const { flow, flowCookie } = await startFlow('github');
  await withFetch((call, n) => n === 1 ? jsonResponse({ access_token: 't' }) : new Response(`{"id":NaN,"login":"octocat"}`), async () => {
    assertFailed(await finish('github', `?code=c&state=${flow.s}`, flowCookie));
  });
});

test('provider bytes remain capped at exactly 64 KiB UTF-8 for an otherwise valid identity response', async () => {
  const size = extra => Buffer.byteLength(JSON.stringify({ access_token: 'token-ü', pad: 'x'.repeat(extra) }));
  let low = 0, high = 65536;
  while (low + 1 < high) { const n = (low + high) >> 1; if (size(n) <= 65536) low = n; else high = n; }
  for (const [bytes, allowed] of [[size(low), true], [size(low + 1), false]]) {
    const { flow, flowCookie } = await startFlow('github');
    await withFetch((call, n) => n === 1 ? jsonResponse({ access_token: 'token-ü', pad: 'x'.repeat(allowed ? low : low + 1) }) : jsonResponse({ id: 1, login: 'octocat' }), async () => {
      const response = await finish('github', `?code=c&state=${flow.s}`, flowCookie);
      assert.equal(response.headers.get('location'), allowed ? '/account' : '/account?auth=failed', `${bytes} UTF-8 bytes`);
    });
  }
});
test('provider response size boundary covers UTF-8 and an unbounded stream is cancelled at 64 KiB', async () => {
  for (const padding of [64 * 1024 - '{"pad":""}'.length, 64 * 1024 - '{"pad":""}'.length + 1]) {
    const { flow, flowCookie } = await startFlow('github');
    await withFetch(() => jsonResponse({ pad: 'x'.repeat(padding) }), async () => {
      assertFailed(await finish('github', `?code=c&state=${flow.s}`, flowCookie));
    });
  }
  const next = await startFlow('github');
  let reads = 0;
  let cancelled = false;
  const stream = new ReadableStream({
    pull(controller) {
      reads += 1;
      if (reads <= 1024) { controller.enqueue(new Uint8Array(65)); return; }
      controller.close();
    },
    cancel() { cancelled = true; },
  });
  await withFetch(() => new Response(stream, { status: 200 }), async () => {
    assertFailed(await finish('github', `?code=c&state=${next.flow.s}`, next.flowCookie));
    assert.ok(reads <= 1024, 'stop after the chunk that crosses 64 KiB, without reading the whole unbounded stream');
    assert.equal(cancelled, true, 'the unread provider stream is cancelled');
  });
});

test('generic provider round trip against the loopback fake OAuth server with real fetch', async t => {
  const provider = await startFakeOAuth();
  t.after(() => provider.close());
  const environment = { SESSION_SECRET: secret, ...provider.env };
  const local = 'http://127.0.0.1:8861';
  const begun = await begin('kimi', '?return=/', local, environment);
  const flowCookie = `xs_oauth=${cookies(begun).xs_oauth.value}`;
  const authorize = await fetch(begun.headers.get('location'), { redirect: 'manual' });
  assert.equal(authorize.status, 302);
  const back = new URL(authorize.headers.get('location'));
  assert.equal(back.origin + back.pathname, `${local}/auth/kimi/callback`);
  const done = await finish('kimi', back.search, flowCookie, environment, local);
  assert.equal(done.status, 302);
  assert.equal(done.headers.get('location'), '/');
  const session = await readSession(new Request(`${local}/`, { headers: { cookie: `xs_session=${cookies(done).xs_session.value}` } }), environment);
  assert.deepEqual(session, { userKey: sha('kimi:fake-user-1'), provider: 'kimi', label: 'Fake Kimi User' });
  // The verifier travelled only in the token request.
  const verifier = flowPayload(cookies(begun).xs_oauth.value).v;
  const seen = provider.requests.filter(entry => (entry.query + entry.body).includes(verifier)).map(entry => entry.path);
  assert.deepEqual(seen, ['/token']);
  // Replaying the used code fails.
  assertFailedLoopback(await finish('kimi', back.search, flowCookie, environment, local));
});
function assertFailedLoopback(response) {
  assert.equal(response.headers.get('location'), '/account?auth=failed');
  assert.ok(cookies(response).xs_oauth.attributes.includes('Max-Age=0'));
  assert.equal(cookies(response).xs_session, undefined);
}

test('fake provider refusal maps to denied', async t => {
  const provider = await startFakeOAuth({ deny: true });
  t.after(() => provider.close());
  const environment = { SESSION_SECRET: secret, ...provider.env };
  const local = 'http://localhost:8861';
  const begun = await begin('kimi', '', local, environment);
  const authorize = await fetch(begun.headers.get('location'), { redirect: 'manual' });
  const back = new URL(authorize.headers.get('location'));
  const done = await finish('kimi', back.search, `xs_oauth=${cookies(begun).xs_oauth.value}`, environment, local);
  assert.equal(done.headers.get('location'), '/account?auth=denied');
});

test('flow cookie replay and off-site fields cannot mint a session or redirect the browser', async t => {
  const provider = await startFakeOAuth();
  t.after(() => provider.close());
  const environment = { SESSION_SECRET: secret, ...provider.env };
  const local = 'http://127.0.0.1:8861';
  const begun = await begin('kimi', '?return=/', local, environment);
  const flowCookie = `xs_oauth=${cookies(begun).xs_oauth.value}`;
  const flow = flowPayload(cookies(begun).xs_oauth.value);
  const back = new URL((await fetch(begun.headers.get('location'), { redirect: 'manual' })).headers.get('location'));
  const injected = await finish('kimi', back.search, flowCookie, environment, local);
  assert.equal(injected.headers.get('location'), '/', 'valid code and original signed flow set one local test session');
  assert.ok(provider.requests.every(request => !request.headers.host.includes('evil.example')));
  for (let replay = 0; replay < 2; replay += 1) {
    const denied = await finish('kimi', `?error=access_denied&error_description=sensitive-provider-error&state=${flow.s}`, flowCookie, environment, local);
    assert.equal(denied.headers.get('location'), '/account?auth=denied', 'cookie clearing does not revoke signed denial state on a different browser');
    assert.equal(await denied.text(), '');
    assert.ok(!denied.headers.get('location').includes(flow.v));
  }
  for (const query of [`?error=access_denied&return=javascript:alert(1)&redirect_uri=https://evil.example/&state=${flow.s}`, `?code=someone-elses-code&state=${flow.s}`]) {
    const denied = await finish('kimi', query, flowCookie, environment, local);
    assert.equal(denied.headers.get('location').startsWith('/account'), true);
  }
  const body = `v1.${Buffer.from(JSON.stringify({ s: flow.s, v: flow.v, p: 'kimi', r: 'https://evil.example/', exp: nowSeconds() + 600 })).toString('base64url')}`;
  const cookie = `xs_oauth=${body}.${createHmac('sha256', secret).update(body).digest('base64url')}`;
  assertFailedLoopback(await finish('kimi', `?code=someone-elses-code&state=${flow.s}`, cookie, environment, local));
});

test('logout requires a same-origin Origin and clears the session', async () => {
  const post = headers => logout.onRequestPost({ request: new Request(`${origin}/auth/logout`, { method: 'POST', headers }), env });
  const ok = await post({ origin });
  assert.equal(ok.status, 204);
  protectedHeaders(ok);
  const cleared = cookies(ok)['__Host-xs_session'];
  assert.equal(cleared.value, '');
  assert.ok(cleared.attributes.includes('Max-Age=0'));
  for (const headers of [{}, { origin: 'https://evil.example' }, { origin: 'null' }]) {
    const denied = await post(headers);
    assert.equal(denied.status, 403);
    protectedHeaders(denied);
    assert.deepEqual(denied.headers.getSetCookie(), []);
  }
  const wrongMethod = await logout.onRequest({ request: new Request(`${origin}/auth/logout`), env });
  assert.equal(wrongMethod.status, 405);
  assert.equal(wrongMethod.headers.get('allow'), 'POST');
});

test('start and callback reject other methods', async () => {
  for (const handler of [start.onRequest, callback.onRequest]) {
    const response = await handler({ request: new Request(`${origin}/auth/github`, { method: 'POST' }), env, params: { provider: 'github' } });
    assert.equal(response.status, 405);
    assert.equal(response.headers.get('allow'), 'GET');
  }
});

test('a copied session outlives logout but expires or dies with signing-secret rotation', async () => {
  const { sessionSetCookie } = await import('../functions/_lib/session.js');
  const cookie = await sessionSetCookie(new Request(`${origin}/`), env, { userKey: sha('github:old-copy-user'), provider: 'github', label: '@copied' });
  const [name, value] = cookie.split(';')[0].split('=');
  const copy = new Request(`${origin}/account`, { headers: { cookie: `${name}=${value}` } });
  const identity = { userKey: sha('github:old-copy-user'), provider: 'github', label: '@copied' };
  assert.deepEqual(await readSession(copy, env), identity);
  const cleared = logout.onRequestPost({ request: new Request(`${origin}/auth/logout`, { method: 'POST', headers: { origin } }), env });
  assert.equal(cookies(cleared)[name].value, '');
  assert.deepEqual(await readSession(copy, env), identity);
  assert.equal(await readSession(copy, { ...env, SESSION_SECRET: 'rotated-test-only-secret-0123456789abcdef' }), null);
});

test('a declared oversized token response body is cancelled without relying on its stream cap', async () => {
  const { flow, flowCookie } = await startFlow('github');
  let cancelled = false;
  const body = new ReadableStream({
    cancel() { cancelled = true; },
  });
  await withFetch(() => new Response(body, { status: 200, headers: { 'content-length': String(64 * 1024 + 1) } }), async () => {
    assertFailed(await finish('github', `?code=c&state=${flow.s}`, flowCookie));
    assert.equal(cancelled, true);
  });
});

test('X authorize URL sends %20 between scopes rather than treating space as a plus', () => {
  return startFlow('x').then(({ location }) => {
    assert.match(location.search, /(?:^|&)scope=users\.read%20tweet\.read(?:&|$)/);
    assert.equal(location.search.includes('scope=users.read+tweet.read'), false);
    assert.equal(location.searchParams.get('scope'), 'users.read tweet.read');
  });
});
