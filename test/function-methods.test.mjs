import test from 'node:test';
import assert from 'node:assert/strict';
import * as collection from '../functions/api/snapshots.js';
import * as item from '../functions/api/snapshots/[id].js';
import { onRequest as unknownApi, onRequestHead as unknownApiHead } from '../functions/api/[[path]].js';
import { CONTENT_SECURITY_POLICY, PERMISSIONS_POLICY } from '../functions/_lib/security.js';
import * as share from '../functions/s/[id].js';

const id = '0'.repeat(32);
const url = `https://example.test/api/snapshots/${id}`;
const env = { SNAPSHOTS: { get: async () => null, head: async () => null } };

function instrumentedBucket(found) {
  const calls = { get: 0, head: 0, bytes: 0, assets: 0 };
  const bucket = {
    async get() {
      calls.get++;
      return found ? {
        async text() { calls.bytes += 42; return '{"schema":"xsnapshot/v1"}'; },
      } : null;
    },
    async head() { calls.head++; return found ? { size: 42 } : null; },
  };
  const assets = { async fetch(input) {
    calls.assets++;
    const path = new URL(input.url).pathname;
    if (path === '/view.html') return new Response('<main id="xsnapshot-app"></main><!--SNAPSHOT-->');
    if (path === '/404.html') return new Response('<main id="status-content">Not found.</main>');
    throw new Error(`unexpected asset path: ${path}`);
  } };
  return { calls, env: { SNAPSHOTS: bucket, ASSETS: assets } };
}

function request(method, accept = 'text/html') {
  return new Request(`https://example.test/s/${id}`, { method, headers: { accept } });
}
async function assertMethod(response, allow) {
  assert.equal(response.status, 405);
  assert.equal(response.headers.get('allow'), allow);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(response.headers.get('x-robots-tag'), 'noindex, nofollow');
  assert.equal(response.headers.get('content-type'), 'application/json; charset=utf-8');
  const body = await response.json();
  assert.equal(body.error, 'method_not_allowed');
  assert.equal(typeof body.message, 'string');
  assert.ok(body.message.length > 0);
}

test('collection rejects unsupported methods itself; explicit GET keeps its explanation', async () => {
  for (const method of ['PUT', 'PATCH', 'OPTIONS']) {
    await assertMethod(await collection.onRequest({ request: new Request(url, { method }), env }), 'POST');
  }
  await assertMethod(collection.onRequestGet(), 'POST');
  await assertMethod(collection.onRequestDelete(), 'POST');
});

test('item and share catch-all handlers give correct Allow and never fall through to assets', async () => {
  for (const method of ['PUT', 'PATCH', 'OPTIONS', 'MOVE']) {
    await assertMethod(await item.onRequest({ request: new Request(url, { method }), env }), 'GET, HEAD, DELETE');
    await assertMethod(await share.onRequest({ request: new Request(url, { method }), env }), 'GET, HEAD, DELETE');
  }
});

test('item HEAD adds the JSON representation type and not-found errors retain their code', async () => {
  const response = await item.onRequestGet({ request: new Request(url), params: { id }, env });
  assert.equal(response.status, 404);
  assert.deepEqual(await response.json(), { error: 'not_found', message: 'Snapshot not found.' });
  const head = await item.onRequestHead({ request: new Request(url, { method: 'HEAD' }), params: { id }, env });
  assert.equal(head.status, 404);
  assert.equal(head.headers.get('content-type'), 'application/json; charset=utf-8');
  assert.equal(await head.text(), '');
});
test('unknown API paths return JSON 404 for any method with full protections', async () => {
  for (const path of ['/api/', '/api/nope', '/api/nope/deeper', `/api/snapshots/${id}/x`]) {
    for (const method of ['GET', 'HEAD', 'POST', 'DELETE', 'PUT', 'PATCH', 'OPTIONS']) {
      const response = method === 'HEAD'
        ? unknownApiHead()
        : unknownApi({ request: new Request(`https://example.test${path}`, { method, headers: { accept: 'text/html' } }) });
      assert.equal(response.status, 404);
      assert.equal(response.headers.get('content-type'), 'application/json; charset=utf-8');
      assert.equal(response.headers.get('cache-control'), 'no-store');
      assert.equal(response.headers.get('x-robots-tag'), 'noindex, nofollow');
      assert.equal(response.headers.get('content-security-policy'), CONTENT_SECURITY_POLICY);
      assert.equal(response.headers.get('permissions-policy'), PERMISSIONS_POLICY);
      assert.equal(response.headers.get('x-frame-options'), 'DENY');
      assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
      assert.equal(response.headers.get('referrer-policy'), 'no-referrer');
      assert.ok(!response.headers.has('access-control-allow-origin'));
      if (method === 'HEAD') {
        assert.equal(await response.text(), '');
      } else {
        assert.deepEqual(await response.json(), { error: 'not_found', message: 'API route not found.' });
      }
    }
  }
});

test('registered collection and item errors remain specific beside the API catch-all', async () => {
  for (const method of ['DELETE', 'PUT', 'PATCH', 'OPTIONS']) {
    await assertMethod(await collection.onRequest({ request: new Request('https://example.test/api/snapshots', { method }), env }), 'POST');
    await assertMethod(await item.onRequest({ request: new Request(url, { method }), params: { id }, env }), 'GET, HEAD, DELETE');
  }
  await assertMethod(await item.onRequestPost({ request: new Request(url, { method: 'POST' }), params: { id }, env }), 'GET, HEAD, DELETE');
  const missing = await item.onRequestGet({ request: new Request(url), params: { id }, env });
  assert.equal(missing.status, 404);
  assert.deepEqual(await missing.json(), { error: 'not_found', message: 'Snapshot not found.' });
});

test('share HEAD reads only metadata and equals GET status and headers', async () => {
  for (const [name, found, idValue, accept, expectedHeadCalls] of [
    ['found', true, id, 'text/html', 1],
    ['missing-html', false, id, 'text/html', 2],
    ['missing-plain', false, id, 'application/json', 2],
    ['invalid-html', false, 'not-an-id', 'text/html', 0],
    ['invalid-plain', false, 'not-an-id', 'application/json', 0],
  ]) {
    const { calls, env } = instrumentedBucket(found);
    const context = { env, params: { id: idValue } };
    const get = await share.onRequestGet({ ...context, request: request('GET', accept) });
    const head = await share.onRequestHead({ ...context, request: request('HEAD', accept) });
    assert.equal(calls.get, idValue === id ? (found ? 1 : 2) : 0, name);
    assert.equal(calls.bytes, found ? 42 : 0, name);
    assert.equal(calls.assets, accept === 'text/html' ? 1 : 0, name);
    assert.equal(head.status, get.status, name);
    assert.deepEqual([...head.headers].sort(), [...get.headers].sort(), name);
    assert.equal(head.body, null, name);
    calls.get = calls.bytes = calls.assets = calls.head = 0;
    const secondHead = await share.onRequestHead({ ...context, request: request('HEAD', accept) });
    assert.equal(secondHead.status, get.status, name);
    assert.deepEqual([...secondHead.headers].sort(), [...get.headers].sort(), name);
    assert.equal(secondHead.body, null, name);
    assert.deepEqual(calls, { get: 0, head: expectedHeadCalls, bytes: 0, assets: 0 }, name);
  }
});

test('share HEAD matches binding and storage failure metadata without forbidden reads', async () => {
  const missingGet = await share.onRequestGet({ env: {}, params: { id }, request: request('GET') });
  const missingHead = await share.onRequestHead({ env: {}, params: { id }, request: request('HEAD') });
  assert.equal(missingHead.status, missingGet.status);
  assert.deepEqual([...missingHead.headers].sort(), [...missingGet.headers].sort());
  assert.equal(missingHead.body, null);

  for (const accept of ['text/html', 'application/json']) {
    const failure = async () => { throw new Error('synthetic failure'); };
    const bucket = { get: failure, head: failure };
    const get = await share.onRequestGet({ env: { SNAPSHOTS: bucket }, params: { id }, request: request('GET', accept) });
    const head = await share.onRequestHead({ env: { SNAPSHOTS: bucket, ASSETS: { fetch: failure } }, params: { id }, request: request('HEAD', accept) });
    assert.equal(head.status, 503);
    assert.equal(head.status, get.status);
    assert.deepEqual([...head.headers].sort(), [...get.headers].sort());
    assert.equal(head.headers.get('retry-after'), '30');
    assert.equal(head.body, null);
  }
});
