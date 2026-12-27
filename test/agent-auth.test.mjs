import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { agentsRoute, authorizeRoute, metadata, register, revoke, token } from '../functions/_lib/agent-auth.js';
import { listGrants } from '../functions/_lib/agent-grants.js';
import { onRequest as mcpRoute } from '../functions/api/mcp.js';
import { onRequestDelete } from '../functions/api/me.js';
import { sessionSetCookie } from '../functions/_lib/session.js';
import { memoryBucket } from '../test-support/memory-r2.mjs';

const origin = 'https://example.test', redirect = 'https://app.test/callback';
const userKey = 'a'.repeat(64), verifier = 'v'.repeat(43);
const s256 = text => createHash('sha256').update(text).digest('base64url');
const SESSION_SECRET = 'test-only-session-secret-0123456789abcdef';
const pair = cookie => cookie.split(';')[0];

function site() {
  const bucket = memoryBucket(), env = { SNAPSHOTS: bucket, SESSION_SECRET };
  const send = (route, path, init = {}) => route({ request: new Request(origin + path, init), env, params: {} });
  const form = (route, path, fields, headers = {}) => send(route, path, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', ...headers }, body: new URLSearchParams(fields).toString() });
  const session = (key = userKey) => sessionSetCookie(new Request(origin), env, { userKey: key, provider: 'github', label: '@alice' }).then(pair);
  const signUp = async (metadata = { client_name: 'Some App', redirect_uris: [redirect] }) =>
    (await (await send(register, '/oauth/register', { method: 'POST', body: JSON.stringify(metadata) })).json()).client_id;
  const ask = (client, change = {}) => {
    const params = new URLSearchParams({ response_type: 'code', client_id: client, redirect_uri: redirect, state: 's&1', code_challenge: s256(verifier), code_challenge_method: 'S256', resource: `${origin}/api/mcp` });
    for (const [key, value] of Object.entries(change)) value === null ? params.delete(key) : params.set(key, value);
    return `/oauth/authorize?${params}`;
  };
  /** Consents and returns the address the app is sent back to. */
  const consent = async (client, { access = 'edit', decision = 'connect', change, cookie, headers = { origin } } = {}) => {
    cookie ??= await session();
    const page = await (await send(authorizeRoute, ask(client, change), { headers: { cookie } })).text();
    const request = /name="request" value="([^"]+)"/.exec(page)?.[1];
    assert.ok(request, page);
    return form(authorizeRoute, '/oauth/authorize', { request, access, decision }, { cookie, ...headers });
  };
  const redeem = (client, code, change = {}) => form(token, '/oauth/token', { grant_type: 'authorization_code', client_id: client, code, redirect_uri: redirect, code_verifier: verifier, ...change });
  const renew = (client, refresh_token) => form(token, '/oauth/token', { grant_type: 'refresh_token', client_id: client, refresh_token });
  const connect = async options => {
    const client = await signUp();
    const back = new URL((await consent(client, options)).headers.get('location'));
    return { client, code: back.searchParams.get('code'), tokens: await (await redeem(client, back.searchParams.get('code'))).json() };
  };
  const status = async access => (await send(mcpRoute, '/api/mcp', { method: 'POST', headers: { authorization: `Bearer ${access}` }, body: '{"jsonrpc":"2.0","id":1,"method":"ping"}' })).status;
  return { bucket, env, send, form, session, signUp, ask, consent, redeem, renew, connect, status };
}

test('the metadata names this site, the resource and what is supported', async () => {
  const { send } = site();
  const resource = await (await send(context => metadata(context, false), '/')).json();
  assert.equal(resource.resource, `${origin}/api/mcp`);
  assert.deepEqual(resource.authorization_servers, [origin]);
  const server = await (await send(context => metadata(context, true), '/')).json();
  assert.equal(server.issuer, origin);
  assert.deepEqual(server.code_challenge_methods_supported, ['S256']);
  assert.equal(server.client_id_metadata_document_supported, true);
  assert.equal((await metadata({ request: new Request(origin), env: {} }, true)).status, 503);
});

test('registration takes https and loopback redirects only', async () => {
  const { send } = site();
  const attempt = async body => (await send(register, '/oauth/register', { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) })).status;
  assert.equal(await attempt({ redirect_uris: ['https://app.test/cb', 'http://127.0.0.1/cb', 'http://localhost:9/cb'] }), 201);
  for (const uri of ['http://app.test/cb', 'javascript:alert(1)', 'https://user@app.test/', 'https://app.test/#x', 'https://app.test/a b', 'app://cb', 7]) {
    assert.equal(await attempt({ redirect_uris: [uri] }), 400, String(uri));
  }
  for (const body of ['{', '[]', {}, { redirect_uris: [] }, { redirect_uris: Array(11).fill(redirect) }]) assert.equal(await attempt(body), 400);
  assert.equal(await attempt('x'.repeat(9000)), 413);
});

test('someone who is not signed in goes to the account page and comes back to the same request', async () => {
  const { send, signUp, ask, session } = site();
  const client = await signUp();
  const away = await send(authorizeRoute, ask(client));
  assert.equal(away.status, 303);
  assert.equal(away.headers.get('location'), '/account?connect=1');
  const waiting = pair(away.headers.get('set-cookie'));
  assert.match(waiting, /^__Host-xs_connect=/);
  const page = await send(authorizeRoute, '/oauth/authorize', { headers: { cookie: `${waiting}; ${await session()}` } });
  assert.equal(page.status, 200);
  assert.match(await page.text(), /Connect Some App to your xsnapshot\?/);
  assert.equal((await send(authorizeRoute, '/oauth/authorize', { headers: { cookie: await session() } })).status, 400);
});

test('the consent page shows who, where to and what, and may lead only to the app', async () => {
  const { send, signUp, ask, session } = site(), cookie = await session();
  const client = await signUp({ client_name: '<b>Evil</b>\u202e', redirect_uris: [redirect] });
  const page = await send(authorizeRoute, ask(client), { headers: { cookie } });
  const text = await page.text();
  assert.match(text, /@alice/);
  assert.match(text, /app\.test/);
  assert.match(text, /&lt;b&gt;Evil&lt;\/b&gt;/);
  assert.doesNotMatch(text, /<b>Evil|<script|\u202e/);
  assert.match(page.headers.get('content-security-policy'), /form-action 'self' https:\/\/app\.test(?:;|$)/);
  assert.equal(page.headers.get('x-frame-options'), 'DENY');
  assert.equal(page.headers.get('referrer-policy'), 'same-origin');
  assert.doesNotMatch(await (await send(authorizeRoute, ask(client, { scope: 'snapshots:read' }), { headers: { cookie } })).text(), /value="edit"/);
});

test('a wrong request is explained to the person and never redirects', async () => {
  const { send, signUp, ask, session } = site(), cookie = await session(), client = await signUp();
  for (const change of [
    { response_type: 'token' }, { code_challenge: null }, { code_challenge_method: 'plain' }, { resource: 'https://evil.test/' }, { scope: 'admin' },
    { redirect_uri: 'https://evil.test/callback' }, { redirect_uri: `${redirect}/more` }, { redirect_uri: 'http://app.test/callback' }, { client_id: 'nope' },
  ]) {
    const response = await send(authorizeRoute, ask(client, change), { headers: { cookie } });
    assert.equal(response.status, 400, JSON.stringify(change));
    assert.equal(response.headers.get('location'), null);
  }
  assert.equal((await send(authorizeRoute, `${ask(client)}&state=2`, { headers: { cookie } })).status, 400);
  assert.equal((await send(authorizeRoute, ask(client, { state: 'x'.repeat(3000) }), { headers: { cookie } })).status, 400);
  const local = await signUp({ redirect_uris: ['http://127.0.0.1:1/cb'] });
  assert.equal((await send(authorizeRoute, ask(local, { redirect_uri: 'http://127.0.0.1:5123/cb' }), { headers: { cookie } })).status, 200);
  assert.equal((await send(authorizeRoute, ask(local, { redirect_uri: 'http://127.0.0.1:5123/other' }), { headers: { cookie } })).status, 400);
});

test('an app may name itself by the address of its description', async t => {
  const { send, ask, session } = site(), cookie = await session(), address = 'https://app.example/client.json';
  const fetched = [];
  t.mock.method(globalThis, 'fetch', async url => { fetched.push(url); return Response.json({ client_id: address, client_name: 'Described', redirect_uris: [redirect] }); });
  assert.equal((await send(authorizeRoute, ask(address))).status, 303);
  assert.deepEqual(fetched, [], 'nothing is fetched for someone who is not signed in');
  const page = await (await send(authorizeRoute, ask(address), { headers: { cookie } })).text();
  assert.match(page, /Connect Described/);
  assert.match(page, /Described at/);
  assert.equal((await send(authorizeRoute, ask('https://app.example/other.json'), { headers: { cookie } })).status, 400);
  fetched.length = 0;
  for (const bad of ['https://127.0.0.1/c', 'https://app.example:8443/c', 'https://app.internal/c', 'https://app.test/c', 'https://localhost/c', 'https://example.test/c', 'https://app.example/', 'https://www.xsnapshot.app/c']) {
    assert.equal((await send(authorizeRoute, ask(bad), { headers: { cookie } })).status, 400, bad);
  }
  assert.deepEqual(fetched, []);
});

test('the decision counts only from this page, for this person', async () => {
  const { signUp, consent, session, bucket, send, ask, form } = site(), client = await signUp();
  for (const headers of [{}, { origin: 'https://evil.test' }, { origin: 'null' }]) assert.equal((await consent(client, { headers })).status, 400);
  const page = await (await send(authorizeRoute, ask(client), { headers: { cookie: await session() } })).text();
  const request = /name="request" value="([^"]+)"/.exec(page)[1];
  const other = await form(authorizeRoute, '/oauth/authorize', { request, access: 'edit', decision: 'connect' }, { origin, cookie: await session('b'.repeat(64)) });
  assert.equal(other.status, 400);
  const cancelled = new URL((await consent(client, { decision: 'cancel' })).headers.get('location'));
  assert.equal(cancelled.searchParams.get('error'), 'access_denied');
  assert.equal(cancelled.searchParams.get('state'), 's&1');
  assert.equal(cancelled.searchParams.get('iss'), origin);
  assert.equal([...bucket.objects.keys()].filter(key => key.startsWith('agent-grants/')).length, 0);
});

test('a code opens one connection, once, and only with its verifier, client and address', async () => {
  const { signUp, consent, redeem, status, bucket } = site(), client = await signUp(), stranger = await signUp({ redirect_uris: ['https://other.test/'] });
  const back = await consent(client);
  assert.match(back.headers.get('set-cookie'), /^__Host-xs_connect=; Max-Age=0/);
  const url = new URL(back.headers.get('location')), code = url.searchParams.get('code');
  assert.equal(url.searchParams.get('state'), 's&1');
  for (const change of [{ code_verifier: 'w'.repeat(43) }, { client_id: stranger }, { redirect_uri: 'https://other.test/' }, { code: `${code}x` }]) {
    assert.equal((await redeem(client, code, change)).status, 400, JSON.stringify(change));
  }
  assert.equal((await (await redeem(client, code, { resource: 'https://evil.test/' })).json()).error, 'invalid_target');
  const answer = await redeem(client, code);
  assert.equal(answer.headers.get('cache-control'), 'no-store');
  const tokens = await answer.json();
  assert.equal(tokens.scope, 'snapshots:read snapshots:edit');
  assert.equal(await status(tokens.access_token), 200);
  const stored = [...bucket.objects].filter(([key]) => key.startsWith('agent-grants/')).map(([, entry]) => entry.text).join();
  for (const secret of [code, tokens.access_token, tokens.refresh_token]) assert.ok(!stored.includes(secret));
  assert.equal((await redeem(client, code)).status, 400);
  assert.equal(await status(tokens.access_token), 401, 'a replayed code ends the connection');
});

test('the chosen access is what the token gets, never more than was asked', async () => {
  const { connect } = site();
  assert.equal((await connect({ access: 'view' })).tokens.scope, 'snapshots:read');
  const { signUp, consent, redeem } = site(), client = await signUp();
  const back = new URL((await consent(client, { access: 'edit', change: { scope: 'snapshots:read' } })).headers.get('location'));
  assert.equal((await (await redeem(client, back.searchParams.get('code'))).json()).scope, 'snapshots:read');
});

test('a refresh token rotates, may repeat once shortly, and ends the connection when an old one returns', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const { connect, renew, status, signUp } = site(), { client, tokens } = await connect();
  assert.equal((await renew(await signUp({ redirect_uris: ['https://other.test/'] }), tokens.refresh_token)).status, 400);
  const second = await (await renew(client, tokens.refresh_token)).json();
  assert.notEqual(second.refresh_token, tokens.refresh_token);
  assert.equal((await renew(client, tokens.refresh_token)).status, 200, 'the answer may have been lost');
  t.mock.timers.tick(61_000);
  assert.equal(await status(second.access_token), 200);
  assert.equal((await renew(client, tokens.refresh_token)).status, 400);
  assert.equal(await status(second.access_token), 401);
  assert.equal((await renew(client, second.refresh_token)).status, 400);
});

test('tokens expire: access after an hour, an unused connection after 90 days', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const { connect, renew, status } = site(), { client, tokens } = await connect();
  t.mock.timers.tick(3_600_001);
  assert.equal(await status(tokens.access_token), 401);
  const next = await (await renew(client, tokens.refresh_token)).json();
  t.mock.timers.tick(90 * 86_400_000 + 1);
  assert.equal((await renew(client, next.refresh_token)).status, 400);
});

test('two renewals at once both work and keep one connection', async () => {
  const { connect, renew, status } = site(), { client, tokens } = await connect();
  const both = await Promise.all([renew(client, tokens.refresh_token), renew(client, tokens.refresh_token)]);
  assert.deepEqual(both.map(item => item.status), [200, 200]);
  for (const item of both) assert.equal(await status((await item.json()).access_token), 200);
});

test('revocation, the disconnect button and account deletion each end access at once', async () => {
  const { connect, form, send, session, status, bucket } = site(), cookie = await session();
  const first = await connect();
  assert.equal((await form(revoke, '/oauth/revoke', { token: first.tokens.refresh_token })).status, 200);
  assert.equal(await status(first.tokens.access_token), 401);
  assert.equal((await form(revoke, '/oauth/revoke', { token: 'unknown' })).status, 200);

  const second = await connect();
  const page = await (await send(agentsRoute, '/oauth/agents', { headers: { cookie } })).text();
  assert.match(page, /Some App/);
  const id = /name="id" value="([^"]+)"/.exec(page)[1];
  assert.equal((await form(agentsRoute, '/oauth/agents', { id }, { cookie, origin: 'https://evil.test' })).status, 403);
  await form(agentsRoute, '/oauth/agents', { id }, { cookie: await session('b'.repeat(64)), origin });
  assert.equal(await status(second.tokens.access_token), 200, 'another person cannot disconnect it');
  assert.equal((await form(agentsRoute, '/oauth/agents', { id }, { cookie, origin })).status, 303);
  assert.equal(await status(second.tokens.access_token), 401);
  assert.match(await (await send(agentsRoute, '/oauth/agents')).text(), /Sign in to see/);

  const third = await connect();
  const deleted = await send(onRequestDelete, '/api/me', { method: 'DELETE', headers: { cookie, origin } });
  assert.equal(deleted.status, 200);
  assert.equal(await status(third.tokens.access_token), 401);
  assert.equal([...bucket.objects.keys()].filter(key => key.startsWith('agent-grants/')).length, 0);
});

test('an account keeps at most 20 connections', async () => {
  const { connect, bucket } = site();
  for (let index = 0; index < 21; index += 1) await connect();
  assert.equal((await listGrants(bucket, userKey)).length, 20);
});
