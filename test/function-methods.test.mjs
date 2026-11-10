import test from 'node:test';
import assert from 'node:assert/strict';
import * as collection from '../functions/api/snapshots.js';
import * as item from '../functions/api/snapshots/[id].js';
import * as share from '../functions/s/[id].js';

const id = '0'.repeat(32);
const url = `https://example.test/api/snapshots/${id}`;
const env = { SNAPSHOTS: { get: async () => null, head: async () => null } };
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
