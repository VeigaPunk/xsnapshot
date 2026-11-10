import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { authConfigured, base64urlDecodeText, cleanLabel, readSession, readSignedCookie, sessionClearCookie, sessionSetCookie, timingSafeEqual } from '../functions/_lib/session.js';

const secret = 'test-only-session-secret-0123456789abcdef';
const env = { SESSION_SECRET: secret };
const identity = { userKey: 'a'.repeat(64), provider: 'github', label: '@octo' };
const now = () => Math.floor(Date.now() / 1000);
const b64 = value => Buffer.from(value).toString('base64url');

function forge(payload, { key = secret, version = 'v1', raw } = {}) {
  const body = `${version}.${raw ?? b64(JSON.stringify(payload))}`;
  return `${body}.${createHmac('sha256', key).update(body).digest('base64url')}`;
}
const request = (url, cookie) => new Request(url, cookie === undefined ? {} : { headers: { cookie } });
const split = setCookie => {
  const [pair, ...attributes] = setCookie.split(';').map(part => part.trim());
  const at = pair.indexOf('=');
  return { name: pair.slice(0, at), value: pair.slice(at + 1), attributes };
};

test('authConfigured requires a session secret of at least 32 characters', () => {
  assert.equal(authConfigured({ SESSION_SECRET: secret }), true);
  assert.equal(authConfigured({ SESSION_SECRET: 'x'.repeat(32) }), true);
  assert.equal(authConfigured({ SESSION_SECRET: 'x'.repeat(31) }), false);
  assert.equal(authConfigured({}), false);
  assert.equal(authConfigured(undefined), false);
});

test('session creation rejects identity values that would reassign or corrupt a signed account', async () => {
  const request = new Request('https://example.test/');
  const cases = {
    shortUserKey: { ...identity, userKey: 'a'.repeat(63) },
    longUserKey: { ...identity, userKey: 'a'.repeat(65) },
    prototypeProvider: { ...identity, provider: '__proto__' },
    constructorProvider: { ...identity, provider: 'constructor' },
    emptyLabel: { ...identity, label: '' },
    controlOnlyLabel: { ...identity, label: '\n\r\t' },
    unknownProvider: { ...identity, provider: 'not-a-provider' },
  };
  for (const [name, invalid] of Object.entries(cases)) await assert.rejects(sessionSetCookie(request, env, invalid), TypeError, name);
});

test('exp is valid only in the future, including exact-second expiry', async () => {
  const before = Math.floor(Date.now() / 1000);
  const current = forge({ u: identity.userKey, p: 'github', n: '@octo', exp: before });
  assert.equal(await readSession(request('https://example.test/', `__Host-xs_session=${current}`), env), null);
});

test('signed payload shape, key exactness and decoder grammar reject invalid encodings', async () => {
  assert.equal(await readSession(request('https://example.test/', `__Host-xs_session=${forge(null, { raw: 'WzEsMiwz' })}`), env), null);
  assert.equal(await readSession(request('https://example.test/', `__Host-xs_session=${forge({ u: 'a'.repeat(63), p: 'github', n: '@octo', exp: now() + 60 })}`), env), null);
  assert.equal(await readSignedCookie(request('https://example.test/', `__Host-xs_session=${forge(null, { raw: 'WzEsMiwz' })}`), env, 'xs_session'), null);
  const parts = forge({ u: identity.userKey, p: 'github', n: '@octo', exp: now() + 60 }).split('.');
  assert.equal(await readSession(request('https://example.test/', `__Host-xs_session=v1.${parts[1]}.A`), env), null);
  assert.throws(() => base64urlDecodeText('A%41'), /malformed base64url/);
  assert.equal(base64urlDecodeText('eyJvayI6dHJ1ZX0'), '{"ok":true}');
});

test('https session cookie round-trips with __Host- name and secure attributes', async () => {
  const set = await sessionSetCookie(new Request('https://example.test/auth/github/callback'), env, identity);
  const cookie = split(set);
  assert.equal(cookie.name, '__Host-xs_session');
  assert.match(cookie.value, /^v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/);
  for (const attribute of ['HttpOnly', 'SameSite=Lax', 'Path=/', 'Secure', 'Max-Age=2592000']) assert.ok(cookie.attributes.includes(attribute), attribute);
  assert.ok(!cookie.attributes.some(attribute => /^domain=/i.test(attribute)));
  const payload = JSON.parse(Buffer.from(cookie.value.split('.')[1], 'base64url').toString());
  assert.deepEqual(Object.keys(payload).sort(), ['exp', 'n', 'p', 'u']);
  assert.ok(Math.abs(payload.exp - (now() + 30 * 86400)) < 5);
  const session = await readSession(request('https://example.test/account', `other=1; ${cookie.name}=${cookie.value}`), env);
  assert.deepEqual(session, identity);
  // The plain name is not accepted over https.
  assert.equal(await readSession(request('https://example.test/', `xs_session=${cookie.value}`), env), null);
});

test('loopback http uses the plain name without Secure; other http hosts get no cookie', async () => {
  for (const origin of ['http://127.0.0.1:8861', 'http://localhost:8861']) {
    const cookie = split(await sessionSetCookie(new Request(`${origin}/x`), env, identity));
    assert.equal(cookie.name, 'xs_session');
    assert.ok(!cookie.attributes.includes('Secure'));
    for (const attribute of ['HttpOnly', 'SameSite=Lax', 'Path=/']) assert.ok(cookie.attributes.includes(attribute), attribute);
    assert.deepEqual(await readSession(request(`${origin}/`, `xs_session=${cookie.value}`), env), identity);
    assert.equal(await readSession(request(`${origin}/`, `__Host-xs_session=${cookie.value}`), env), null);
    const clear = split(sessionClearCookie(new Request(`${origin}/`)));
    assert.equal(clear.name, 'xs_session');
    assert.ok(clear.attributes.includes('Max-Age=0'));
  }
  const value = forge({ u: identity.userKey, p: 'github', n: '@octo', exp: now() + 60 });
  assert.equal(await sessionSetCookie(new Request('http://example.test/'), env, identity), null);
  assert.equal(sessionClearCookie(new Request('http://example.test/')), null);
  assert.equal(await readSession(request('http://example.test/', `xs_session=${value}`), env), null);
  assert.equal(await readSession(request('http://[::1]:8861/', `xs_session=${value}`), env), null);
});

test('clear cookie removes the https session with matching attributes', () => {
  const clear = split(sessionClearCookie(new Request('https://example.test/')));
  assert.equal(clear.name, '__Host-xs_session');
  assert.equal(clear.value, '');
  for (const attribute of ['Max-Age=0', 'HttpOnly', 'SameSite=Lax', 'Path=/', 'Secure']) assert.ok(clear.attributes.includes(attribute), attribute);
});

test('an independently signed v1 cookie in the contract format is accepted', async () => {
  const value = forge({ u: identity.userKey, p: 'kimi', n: 'Kimi User', exp: now() + 60 });
  assert.deepEqual(await readSession(request('https://example.test/', `__Host-xs_session=${value}`), env), { userKey: identity.userKey, provider: 'kimi', label: 'Kimi User' });
});

test('tampered, expired, mis-signed, malformed or oversized cookies yield no session and never throw', async () => {
  const valid = { u: identity.userKey, p: 'github', n: '@octo', exp: now() + 60 };
  const good = forge(valid);
  const flipped = good.slice(0, -1) + (good.endsWith('A') ? 'B' : 'A');
  const swapped = `v1.${b64(JSON.stringify({ ...valid, u: 'b'.repeat(64) }))}.${good.split('.')[2]}`;
  const cases = {
    'tampered signature': flipped,
    'tampered payload': swapped,
    expired: forge({ ...valid, exp: now() - 1 }),
    'wrong secret': forge(valid, { key: 'another-test-secret-0123456789abcdef' }),
    'wrong version': forge(valid, { version: 'v2' }),
    'unknown provider': forge({ ...valid, p: 'facebook' }),
    'prototype provider': forge({ ...valid, p: '__proto__' }),
    'bad user key': forge({ ...valid, u: 'A'.repeat(64) }),
    'control character label': forge({ ...valid, n: 'a\nb' }),
    'long label': forge({ ...valid, n: 'x'.repeat(65) }),
    'string exp': forge({ ...valid, exp: String(now() + 60) }),
    'missing exp': forge({ u: valid.u, p: valid.p, n: valid.n }),
    'non-json payload': forge(null, { raw: b64('not json') }),
    'array payload': forge(null, { raw: b64('[1,2]') }),
    'invalid utf-8 payload': forge(null, { raw: Buffer.from([0xff, 0xfe]).toString('base64url') }),
    'not base64': 'v1.@@@.' + 'A'.repeat(43),
    'missing parts': 'v1.abc',
    empty: '',
    oversized: forge({ ...valid, pad: 'x'.repeat(5000) }),
  };
  for (const [name, value] of Object.entries(cases)) {
    assert.equal(await readSession(request('https://example.test/', `__Host-xs_session=${value}`), env), null, name);
  }
  assert.equal(await readSession(request('https://example.test/', `__Host-xs_session=${good}`), {}), null, 'missing secret');
  assert.equal(await readSession(request('https://example.test/', `__Host-xs_session=${good}`), { SESSION_SECRET: secret.slice(0, 31) }), null, 'short secret');
  assert.equal(await readSession(request('https://example.test/'), env), null, 'no cookie header');
  assert.equal(await readSession(request('https://example.test/', '%%%; ;=;__Host-xs_session'), env), null, 'garbage header');
  assert.equal(await readSession(undefined, env), null, 'no request');
});

test('cookie values up to the 4096 limit are accepted; 4097 rejected before parsing', async () => {
  const valid = { u: identity.userKey, p: 'github', n: '@octo', exp: now() + 60 };
  let largest;
  for (let padding = 2890; padding < 2920; padding += 1) {
    const candidate = forge({ ...valid, pad: 'x'.repeat(padding) });
    if (candidate.length <= 4096 && candidate.length > (largest?.length || 0)) largest = candidate;
  }
  assert.equal(largest?.length, 4095, 'largest representable length at the limit');
  assert.deepEqual(await readSession(request('https://example.test/', `__Host-xs_session=${largest}`), env), identity);
  assert.equal(await readSession(request('https://example.test/', `__Host-xs_session=${largest}xA`), env), null);
  const cookie = split(await sessionSetCookie(new Request('https://example.test/'), env, { ...identity, label: '😀'.repeat(64) }));
  assert.ok(cookie.value.length < 1024, 'maximum code-point label with multi-byte UTF-8 remains a quarter of the cookie limit');
});

test('markup, extended labels and an old signing secret behave as signed data', async () => {
  const markup = '<img src=x onerror=alert(1)>';
  const cookie = split(await sessionSetCookie(new Request('https://example.test/'), env, { ...identity, label: markup }));
  assert.deepEqual(await readSession(request('https://example.test/', `__Host-xs_session=${cookie.value}`), env), { ...identity, label: markup }, 'markup remains signed inert text; the separate output renderer must escape it');
  assert.equal(cleanLabel('e\u0301'.repeat(64)), 'e\u0301'.repeat(32));
  assert.equal(cleanLabel('e\u0301'.repeat(65)), 'e\u0301'.repeat(32));
  assert.equal(cleanLabel('😀'.repeat(65)), '😀'.repeat(64));
  assert.equal(await readSession(request('https://example.test/', `__Host-xs_session=${forge({ u: identity.userKey, p: 'github', n: '@octo', exp: now() + 60 }, { key: 'older-test-secret-0123456789abcdef' })}`), env), null);
});

test('HMAC comparison accepts identical values and rejects changed or malformed inputs', () => {
  const a = 'A'.repeat(43), b = 'B'.repeat(43);
  assert.equal(timingSafeEqual(a, a), true);
  assert.equal(timingSafeEqual(a, b), false);
  assert.equal(timingSafeEqual('', ''), true);
  assert.equal(timingSafeEqual('', 'A'), false);
  assert.equal(timingSafeEqual(null, ''), false);
  assert.equal(timingSafeEqual({}, {}), false);
});

test('labels are stripped of control characters and capped at 64 characters', async () => {
  const set = split(await sessionSetCookie(new Request('https://example.test/'), env, { ...identity, label: `\u0007${'é'.repeat(70)}\u009f` }));
  const session = await readSession(request('https://example.test/', `${set.name}=${set.value}`), env);
  assert.equal(session.label, 'é'.repeat(64));
});
