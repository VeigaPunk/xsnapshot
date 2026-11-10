import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { onRequestDelete as deleteApi, onRequestGet as getApi } from '../functions/api/snapshots/[id].js';
import { onRequestDelete as deletePage } from '../functions/s/[id].js';
import { onRequestPost as publish } from '../functions/api/snapshots.js';
import { readUserRecord } from '../functions/_lib/users.js';
import { putSnapshot } from '../functions/_lib/store.js';
import { sessionSetCookie } from '../functions/_lib/session.js';
import { memoryBucket } from '../test-support/memory-r2.mjs';

const raw = readFileSync(new URL('../public/fixtures/sample-snapshot.json', import.meta.url), 'utf8');
const data = JSON.parse(raw); const origin = 'https://example.test';
const secret = 'test-only-session-secret-0123456789abcdef';
const owner = 'a'.repeat(64), outsider = 'b'.repeat(64), token = 'A'.repeat(43);
async function setup() {
  const bucket = memoryBucket(); const env = { SNAPSHOTS: bucket, SESSION_SECRET: secret };
  const cookie = (await sessionSetCookie(new Request(origin), env, { userKey: owner, provider: 'github', label: '@owner' })).split(';')[0];
  const response = await publish({ env, request: new Request(`${origin}/api/snapshots`, { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: raw }) });
  return { bucket, env, ownPublication: await response.json() };
}
async function requestFor(env, route, id, { owner: userKey = null, headers = {}, token: suppliedToken = '' } = {}) {
  let cookie = '';
  if (userKey) cookie = (await sessionSetCookie(new Request(origin), env, { userKey, provider: 'github', label: '@fake' })).split(';')[0];
  return (route === 'page' ? deletePage : deleteApi)({ env, params: { id }, request: new Request(`${origin}/${route === 'page' ? 's' : 'api/snapshots'}/${id}`, { method: 'DELETE', headers: { cookie, ...(suppliedToken ? { authorization: `Bearer ${suppliedToken}` } : {}), ...headers } }) });
}

for (const route of ['api', 'page']) {
  test(`stored owner may delete by session only with same-origin Origin (${route})`, async () => {
    const { bucket, env, ownPublication } = await setup();
    const accepted = await requestFor(env, route, ownPublication.id, { owner, headers: { origin } });
    assert.equal(accepted.status, 200); assert.equal((await accepted.json()).deleted, true);
    assert.equal((await getApi({ env, params: { id: ownPublication.id }, request: new Request(`${origin}/api/snapshots/${ownPublication.id}`) })).status, 404);
    assert.equal((await readUserRecord(bucket, owner)).record.snapshots.length, 0);
  });
}

test('foreign or missing Origin cannot exercise a session owner delete', async () => {
  for (const headers of [{}, { origin: 'https://attacker.invalid' }, { origin: 'null' }]) {
    const { env, ownPublication } = await setup();
    const response = await requestFor(env, 'api', ownPublication.id, { owner, headers });
    assert.equal(response.status === 403 || response.status === 401, true);
    assert.ok(env.SNAPSHOTS.objects.has(`owned/${ownPublication.id}.json`));
  }
});

test('another user or no signed-in user never deletes via owner mismatch or anonymous objects', async () => {
  const owned = await setup();
  for (const userKey of [outsider, null]) {
    const response = await requestFor(owned.env, 'api', owned.ownPublication.id, { owner: userKey, headers: { origin } });
    assert.equal(response.status, 401); assert.ok(owned.env.SNAPSHOTS.objects.has(`owned/${owned.ownPublication.id}.json`));
  }
  owned.env.SNAPSHOTS.objects.get(`owned/${owned.ownPublication.id}.json`).options.customMetadata.owner = outsider;
  const response = await requestFor(owned.env, 'api', owned.ownPublication.id, { owner, headers: { origin } });
  assert.equal(response.status, 401); assert.ok(owned.env.SNAPSHOTS.objects.has(`owned/${owned.ownPublication.id}.json`));
  const anonymousEnv = { SNAPSHOTS: memoryBucket(), SESSION_SECRET: secret };
  await putSnapshot(anonymousEnv.SNAPSHOTS, 'a'.repeat(32), raw, data, token);
  const anonResponse = await requestFor(anonymousEnv, 'api', 'a'.repeat(32), { owner, headers: { origin } });
  assert.equal(anonResponse.status, 401);
});

test('token deletion works for every snapshot and cleans its stored author list', async () => {
  const { env, ownPublication } = await setup();
  const response = await requestFor(env, 'api', ownPublication.id, { token: ownPublication.delete_token, owner: outsider, headers: { origin } });
  assert.equal(response.status, 200); assert.equal((await readUserRecord(env.SNAPSHOTS, owner)).record.snapshots.length, 0);
  assert.ok(!env.SNAPSHOTS.objects.has(`owned/${ownPublication.id}.json`));
  const bucket = memoryBucket(), anonymousEnv = { SNAPSHOTS: bucket, SESSION_SECRET: secret }, id = 'a'.repeat(32);
  await putSnapshot(bucket, id, raw, data, token);
  const anonResponse = await requestFor(anonymousEnv, 'api', id, { token });
  assert.equal(anonResponse.status, 200); assert.equal(bucket.objects.size, 0);
});

test('wrong tokens are rejected before a malformed owner record is rewritten', async () => {
  const { env, ownPublication } = await setup(); const key = `users/${owner}.json`;
  await env.SNAPSHOTS.put(key, '{broken');
  const wrong = await requestFor(env, 'api', ownPublication.id, { token: 'B'.repeat(43) });
  assert.equal(wrong.status, 401); assert.ok(env.SNAPSHOTS.objects.has(`owned/${ownPublication.id}.json`));
  const right = await requestFor(env, 'api', ownPublication.id, { token: ownPublication.delete_token });
  assert.equal(right.status, 200); assert.ok(!env.SNAPSHOTS.objects.has(`owned/${ownPublication.id}.json`));
});

test('malformed snapshot delete ids return 404 before any storage lookup', async () => {
  for (const route of ['api', 'page']) {
    let reads = 0;
    const env = { SNAPSHOTS: { get: async () => { reads++; }, head: async () => { reads++; } } };
    const response = await requestFor(env, route, 'invalid');
    assert.equal(response.status, 404);
    assert.equal((await response.json()).error, 'not_found');
    assert.equal(reads, 0);
  }
});

test('signed-out or session-less deletes of an absent id remain not found on both routes', async () => {
  for (const route of ['api', 'page']) {
    const response = await requestFor({ SNAPSHOTS: memoryBucket(), SESSION_SECRET: secret }, route, 'f'.repeat(32), { headers: { origin } });
    assert.equal(response.status, 404);
    assert.equal((await response.json()).error, 'not_found');
  }
});

test('snapshot delete reports an absent R2 binding without claiming storage failure', async () => {
  for (const route of ['api', 'page']) {
    const response = await requestFor({}, route, 'f'.repeat(32));
    assert.equal(response.status, 500);
    assert.equal((await response.json()).error, 'binding_missing');
  }
});

test('token deletion tolerates malformed stored owner metadata and does not rewrite another account', async () => {
  const bucket = memoryBucket();
  await putSnapshot(bucket, 'f'.repeat(32), raw, data, token, { owner: 'not-a-user-key' });
  const response = await requestFor({ SNAPSHOTS: bucket }, 'api', 'f'.repeat(32), { token });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { deleted: true, id: 'f'.repeat(32) });
  assert.ok(!bucket.objects.has(`owned/${'f'.repeat(32)}.json`));
});
