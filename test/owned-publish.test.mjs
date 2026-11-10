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

test('replay with identical bytes is refused when the stored object has another delete token', async () => {
  for (const owner of [identity.userKey, null]) {
    const { bucket, publish } = await setup();
    const receipt = await createPublication();
    await putSnapshot(bucket, receipt.id, raw, data, 'Z'.repeat(43), { owner });
    const storedKey = `${owner ? 'owned' : 'snapshots'}/${receipt.id}.json`;
    const before = bucket.objects.get(storedKey);
    const response = await publish(raw, receipt);
    assert.equal(response.status, 409);
    assert.equal((await response.json()).error, 'publication_conflict');
    assert.equal(bucket.objects.get(storedKey), before);
    assert.equal(bucket.objects.size, 1);
  }
});

test('stale oldest list entry cannot delete a foreign owned object', async () => {
  const { bucket, publish } = await setup();
  const other = 'b'.repeat(64);
  const foreign = await createPublication();
  await putSnapshot(bucket, foreign.id, raw, data, foreign.delete_token, { owner: other });
  await addUserSnapshot(bucket, { userKey: other, provider: 'x' }, { id: foreign.id, published_at: '2000-01-01T00:00:00.000Z', expires_at: '2099-01-01T00:00:00.000Z', snapshot_id: 'other', host: 'other' });
  await addUserSnapshot(bucket, identity, { id: foreign.id, published_at: '2000-01-01T00:00:00.000Z', expires_at: '2099-01-01T00:00:00.000Z', snapshot_id: 'stale', host: 'stale' });
  for (let number = 0; number < 9; number += 1) await publish();
  const response = await publish(); const body = await response.json();
  assert.equal(response.status, 201); assert.equal(body.owner, true); assert.equal(body.rotated_id, foreign.id);
  const found = await findSnapshot(bucket, foreign.id);
  assert.equal(found?.owned, true); assert.equal(found.object.customMetadata.owner, other);
  assert.equal((await readUserRecord(bucket, identity.userKey)).record.snapshots.some(item => item.id === foreign.id), false);
  assert.equal((await readUserRecord(bucket, other)).record.snapshots.some(item => item.id === foreign.id), true);
});

test('stale oldest list entry cannot delete an anonymous object', async () => {
  const { bucket, publish } = await setup();
  const anonymous = await createPublication();
  await putSnapshot(bucket, anonymous.id, raw, data, anonymous.delete_token, { owner: null });
  await addUserSnapshot(bucket, identity, { id: anonymous.id, published_at: '2000-01-01T00:00:00.000Z', expires_at: '2099-01-01T00:00:00.000Z', snapshot_id: 'stale', host: 'stale' });
  for (let number = 0; number < 9; number += 1) await publish();
  const response = await publish(); const body = await response.json();
  assert.equal(response.status, 201); assert.equal(body.owner, true); assert.equal(body.rotated_id, anonymous.id);
  const found = await findSnapshot(bucket, anonymous.id);
  assert.equal(found?.owned, false); assert.ok(bucket.objects.has(`snapshots/${anonymous.id}.json`));
});

test('unlisted recovery replay keeps the object and never self-rotates after a failed deletion', async () => {
  const { bucket, publish } = await setup();
  const receipt = await createPublication();
  assert.equal((await publish(raw, receipt)).status, 201);
  let blocked = false;
  const originalDelete = bucket.delete.bind(bucket);
  bucket.delete = async path => {
    if (!blocked && path === `owned/${receipt.id}.json`) { blocked = true; throw Error('rotation delete failed'); }
    return originalDelete(path);
  };
  for (let number = 0; number < 10; number += 1) await publish();
  bucket.delete = originalDelete;
  assert.equal(blocked, true);
  assert.equal((await findSnapshot(bucket, receipt.id))?.owned, true);
  assert.equal((await readUserRecord(bucket, identity.userKey)).record.snapshots.some(item => item.id === receipt.id), false);

  const beforeSelf = (await readUserRecord(bucket, identity.userKey)).record.snapshots.map(item => item.id);
  const selfReplay = await publish(raw, receipt); const selfBody = await selfReplay.json();
  assert.equal(selfReplay.status, 200); assert.equal(selfBody.owner, true); assert.equal(selfBody.replayed, true);
  assert.equal(selfBody.rotated_id, null);
  assert.equal((await findSnapshot(bucket, receipt.id))?.owned, true);
  // Capacity re-add of the oldest unlisted id is a no-op list reflection; object stays.
  assert.deepEqual((await readUserRecord(bucket, identity.userKey)).record.snapshots.map(item => item.id), beforeSelf);
  assert.equal(beforeSelf.includes(receipt.id), false);

  const olderCase = await setup();
  const olderReceipt = await createPublication();
  assert.equal((await olderCase.publish(raw, olderReceipt)).status, 201);
  let olderBlocked = false;
  const olderDelete = olderCase.bucket.delete.bind(olderCase.bucket);
  olderCase.bucket.delete = async path => {
    if (!olderBlocked && path === `owned/${olderReceipt.id}.json`) { olderBlocked = true; throw Error('rotation delete failed'); }
    return olderDelete(path);
  };
  for (let number = 0; number < 10; number += 1) await olderCase.publish();
  olderCase.bucket.delete = olderDelete;
  const older = await createPublication();
  await putSnapshot(olderCase.bucket, older.id, raw, data, older.delete_token, { owner: identity.userKey, now: new Date('1999-01-01T00:00:00.000Z') });
  const stored = JSON.parse(olderCase.bucket.objects.get(key).text);
  stored.snapshots.sort((left, right) => Date.parse(right.published_at) - Date.parse(left.published_at));
  stored.snapshots[stored.snapshots.length - 1] = { id: older.id, published_at: '1999-01-01T00:00:00.000Z', expires_at: '2099-01-01T00:00:00.000Z', snapshot_id: 'older', host: 'older' };
  await olderCase.bucket.put(key, JSON.stringify(stored));
  const olderReplay = await olderCase.publish(raw, olderReceipt); const olderBody = await olderReplay.json();
  assert.equal(olderReplay.status, 200); assert.equal(olderBody.owner, true); assert.equal(olderBody.replayed, true);
  assert.notEqual(olderBody.rotated_id, olderReceipt.id); assert.equal(olderBody.rotated_id, older.id);
  assert.equal((await findSnapshot(olderCase.bucket, olderReceipt.id))?.owned, true);
  assert.equal(await findSnapshot(olderCase.bucket, older.id), null);
  assert.equal((await readUserRecord(olderCase.bucket, identity.userKey)).record.snapshots.some(item => item.id === olderReceipt.id), true);
  assert.equal((await readUserRecord(olderCase.bucket, identity.userKey)).record.snapshots.some(item => item.id === older.id), false);
});

test('replay re-lists an owned object with its original publication time and expiry', async () => {
  const { bucket, publish } = await setup();
  const receipt = await createPublication();
  const published = new Date(Date.now() - 20 * 86400 * 1000);
  await putSnapshot(bucket, receipt.id, raw, data, receipt.delete_token, { owner: identity.userKey, now: published });
  const response = await publish(raw, receipt);
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.owner, true);
  const entries = (await readUserRecord(bucket, identity.userKey)).record.snapshots;
  assert.equal(entries.length, 1);
  assert.equal(entries[0].id, receipt.id);
  assert.equal(entries[0].published_at, published.toISOString());
  assert.equal(entries[0].expires_at, body.expires_at);
  assert.equal(Date.parse(body.expires_at), published.getTime() + 180 * 86400 * 1000);
});

test('replay deletes the distinct object it rotates out of a full history, not the replayed one', async () => {
  const { bucket, publish } = await setup();
  const receipt = await createPublication();
  for (let number = 1; number <= 10; number += 1) {
    const id = number.toString(16).padStart(32, '0');
    await putSnapshot(bucket, id, raw, data, 'T'.repeat(43), { owner: identity.userKey });
    await addUserSnapshot(bucket, identity, {
      id, published_at: new Date(Date.UTC(2001, 0, number)).toISOString(),
      expires_at: '2400-01-01T00:00:00.000Z', snapshot_id: 's', host: 'h',
    });
  }
  await putSnapshot(bucket, receipt.id, raw, data, receipt.delete_token, { owner: identity.userKey });
  const response = await publish(raw, receipt);
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.rotated_id, '1'.padStart(32, '0'));
  assert.equal(await findSnapshot(bucket, body.rotated_id), null);
  assert.equal((await findSnapshot(bucket, '2'.padStart(32, '0'))).owned, true);
  assert.equal((await findSnapshot(bucket, receipt.id)).owned, true);
});
