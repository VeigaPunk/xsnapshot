import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { onRequestPost } from '../functions/api/snapshots.js';
import { addUserSnapshot, readUserRecord } from '../functions/_lib/users.js';
import { putSnapshot, findSnapshot } from '../functions/_lib/store.js';
import { sessionSetCookie } from '../functions/_lib/session.js';
import { memoryBucket } from '../test-support/memory-r2.mjs';
import { createPublication, publicationHeaders } from '../public/assets/publication.js';

const raw = readFileSync(new URL('../public/fixtures/sample-snapshot.json', import.meta.url), 'utf8');
const data = JSON.parse(raw);
const origin = 'https://example.test';
const secret = 'test-only-session-secret-0123456789abcdef';
const identity = { userKey: 'a'.repeat(64), provider: 'github', label: '@fake' };
const key = `users/${identity.userKey}.json`;
async function setup({ cookie = true } = {}) {
  const bucket = memoryBucket(); const env = { SNAPSHOTS: bucket, SESSION_SECRET: secret };
  const sessionCookie = cookie ? (await sessionSetCookie(new Request(origin), env, identity)).split(';')[0] : '';
  const publish = (text = raw, receipt = null) => onRequestPost({ env, request: new Request(`${origin}/api/snapshots`, { method: 'POST', headers: { 'content-type': 'application/json', cookie: sessionCookie, ...(receipt ? publicationHeaders(receipt) : {}) }, body: text }) });
  return { bucket, env, publish, key };
}
async function dates(body, owned) {
  const duration = Date.parse(body.expires_at) - Date.now(); const days = owned ? 180 : 30;
  assert.ok(duration >= (days * 86400 - 2) * 1000 && duration <= days * 86400 * 1000);
}

test('owned publication keeps object and list atomic and anonymous still works unchanged', async () => {
  const owned = await setup(); const response = await owned.publish(); const body = await response.json();
  assert.equal(response.status, 201); assert.equal(body.owner, true); assert.equal(body.rotated_id, null); await dates(body, true);
  const stored = await owned.bucket.objects.get(`owned/${body.id}.json`);
  assert.equal(stored.options.customMetadata.owner, identity.userKey);
  assert.equal(stored.options.customMetadata.token_sha256.includes(body.delete_token), false);
  const record = await readUserRecord(owned.bucket, identity.userKey);
  assert.deepEqual(record.record.snapshots.map(item => ({ id: item.id, published_at: item.published_at, expires_at: item.expires_at, snapshot_id: item.snapshot_id, host: item.host })), [{ id: body.id, published_at: record.record.snapshots[0].published_at, expires_at: body.expires_at, snapshot_id: data.snapshot_id, host: data.host.hostname }]);
  const anonymous = await setup({ cookie: false }); const anonResponse = await anonymous.publish(); const anon = await anonResponse.json();
  assert.equal(anon.owner, false); assert.equal('rotated_id' in anon, false); await dates(anon, false);
  assert.ok(anonymous.bucket.objects.has(`snapshots/${anon.id}.json`)); assert.equal(anonymous.bucket.objects.has(key), false);
});

test('listed recovery replay preserves ownership and timestamps without replacing bytes', async () => {
  const { bucket, publish } = await setup(); const receipt = await createPublication();
  const firstResponse = await publish(raw, receipt); const first = await firstResponse.json();
  const record = JSON.parse(bucket.objects.get(key).text);
  const existing = bucket.objects.get(`owned/${receipt.id}.json`);
  const replay = await publish(raw, receipt); const body = await replay.json();
  assert.equal(replay.status, 200); assert.equal(body.owner, true); assert.equal(body.rotated_id, null); assert.equal(body.replayed, true);
  assert.equal(bucket.objects.get(`owned/${receipt.id}.json`), existing);
  assert.equal(bucket.objects.get(key).text, JSON.stringify(record));
  const anonymousReceipt = await createPublication();
  await putSnapshot(bucket, anonymousReceipt.id, raw, data, anonymousReceipt.delete_token, { owner: null });
  const anonymous = await publish(raw, anonymousReceipt);
  assert.equal(anonymous.status, 200); assert.equal((await anonymous.json()).owner, false);
  assert.equal((await publish(raw, { ...receipt, id: first.id, delete_token: 'B'.repeat(43) })).status, 400);
});

test('a recovery cookie cannot adopt an owned object into another account list', async () => {
  const setupWithOwner = await setup();
  const receipt = await createPublication();
  assert.equal((await setupWithOwner.publish(raw, receipt)).status, 201);
  const record = setupWithOwner.bucket.objects.get(key).text;
  const outsiderCookie = (await sessionSetCookie(new Request(origin), setupWithOwner.env, { ...identity, userKey: 'b'.repeat(64) })).split(';')[0];
  const response = await onRequestPost({ env: setupWithOwner.env, request: new Request(`${origin}/api/snapshots`, { method: 'POST', headers: { 'content-type': 'application/json', cookie: outsiderCookie, ...publicationHeaders(receipt) }, body: raw }) });
  assert.equal(response.status, 401);
  assert.equal(setupWithOwner.bucket.objects.get(key).text, record);
  assert.equal(await readUserRecord(setupWithOwner.bucket, 'b'.repeat(64)), null);
});

test('record failure rolls back the newly published object; existing recovery remains', async () => {
  const { bucket, publish } = await setup();
  const originalPut = bucket.put.bind(bucket);
  bucket.put = async (path, text, options) => path === key ? null : originalPut(path, text, options);
  const response = await publish(); assert.equal(response.status, 503); assert.equal((await response.json()).error, 'store_failed');
  assert.equal([...bucket.objects.keys()].filter(path => path.startsWith('owned/')).length, 0);
  const receipt = await createPublication(); await putSnapshot(bucket, receipt.id, raw, data, receipt.delete_token, { owner: identity.userKey });
  const replay = await publish(raw, receipt);
  assert.equal(replay.status, 503); assert.equal((await findSnapshot(bucket, receipt.id)).owned, true);
});

test('publication gate still rejects invalid content before any object or user write', async () => {
  const { bucket, publish } = await setup(); const invalid = { ...data, schema: 'xsnapshot/private-recovery/v1' };
  const response = await publish(JSON.stringify(invalid)); assert.equal(response.status, 400);
  assert.equal(bucket.objects.size, 0);
});

test('the eleventh publication rotates only the oldest own entry and object', async () => {
  const { bucket, publish } = await setup(); let oldest = null;
  for (let number = 0; number < 10; number += 1) {
    const body = await (await publish()).json(); if (!oldest) oldest = body;
  }
  const other = 'b'.repeat(64);
  await putSnapshot(bucket, 'f'.repeat(32), raw, data, 'C'.repeat(43), { owner: other });
  await addUserSnapshot(bucket, { userKey: other, provider: 'x' }, { id: 'f'.repeat(32), published_at: '2000-01-01T00:00:00.000Z', expires_at: '2099-01-01T00:00:00.000Z', snapshot_id: 'other', host: 'other' });
  const response = await publish(); const body = await response.json(); assert.equal(response.status, 201);
  assert.equal(body.rotated_id, oldest.id); assert.equal(await findSnapshot(bucket, oldest.id), null);
  assert.equal((await findSnapshot(bucket, 'f'.repeat(32))).owned, true);
  const record = await readUserRecord(bucket, identity.userKey);
  assert.equal(record.record.snapshots.length, 10); assert.equal(record.record.snapshots.some(item => item.id === oldest.id), false);
  assert.equal(record.record.snapshots[0].id, body.id);
});

test('expired entries do not force deletion of a live owner object', async () => {
  const { bucket, publish } = await setup();
  for (let number = 0; number < 10; number += 1) {
    const id = number.toString(16).padStart(32, '0'); await putSnapshot(bucket, id, raw, data, 'D'.repeat(43), { owner: identity.userKey });
    await addUserSnapshot(bucket, identity, { id, published_at: `2020-02-${String(number + 1).padStart(2, '0')}T00:00:00.000Z`, expires_at: '2020-03-01T00:00:00.000Z', snapshot_id: 'expired', host: 'gone' });
  }
  const response = await publish(); assert.equal(response.status, 201); assert.equal((await response.json()).rotated_id, null);
  assert.equal((await readUserRecord(bucket, identity.userKey)).record.snapshots.length, 1);
});

test('sticky stale writers eventually roll back rather than claim an owned list', async () => {
  const { bucket, publish } = await setup(); const originalGet = bucket.get.bind(bucket);
  await bucket.put(key, JSON.stringify({ v: 1, provider: 'github', created_at: '2020-01-01T00:00:00.000Z', snapshots: [] }));
  bucket.get = async path => path === key ? { ...await originalGet(path), etag: 'stale' } : originalGet(path);
  const response = await publish(); assert.equal(response.status, 503);
  assert.equal([...bucket.objects.keys()].filter(path => path.startsWith('owned/')).length, 0);
});
