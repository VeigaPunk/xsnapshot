import test from 'node:test';
import assert from 'node:assert/strict';
import { addUserSnapshot, readUserRecord, removeUserSnapshot, deleteUserRecord, userRecordKey } from '../functions/_lib/users.js';
import { memoryBucket } from '../test-support/memory-r2.mjs';

const identity = { userKey: 'a'.repeat(64), provider: 'github' };
const key = `users/${identity.userKey}.json`;
const entry = (number, publishedAt = new Date(Date.UTC(2027, 0, number + 1)).toISOString()) => ({
  id: number.toString(16).padStart(32, '0'), published_at: publishedAt,
  expires_at: '2027-05-11T00:00:00.000Z', snapshot_id: `synthetic-${number}`, host: 'test-host',
});

test('record starts empty, retains the shape, sorts newest first, deduplicates and rotates oldest', async () => {
  const bucket = memoryBucket();
  assert.equal(await readUserRecord(bucket, identity.userKey), null);
  const second = await addUserSnapshot(bucket, identity, entry(2));
  await addUserSnapshot(bucket, identity, entry(1));
  assert.deepEqual(second.record.snapshots.map(item => item.id), [entry(2).id]);
  await addUserSnapshot(bucket, identity, entry(1));
  assert.equal((await readUserRecord(bucket, identity.userKey)).record.snapshots.length, 2);
  for (let number = 3; number <= 11; number += 1) {
    const result = await addUserSnapshot(bucket, identity, entry(number));
    assert.deepEqual(result.rotated.map(item => item.id), number === 11 ? [entry(1).id] : []);
    assert.equal(result.record.snapshots.length, Math.min(number, 10));
  }
  const saved = JSON.parse(bucket.objects.get(key).text);
  assert.equal(saved.v, 1); assert.equal(saved.provider, identity.provider);
  assert.match(saved.created_at, /^\d{4}-/); assert.deepEqual(saved.snapshots[0], entry(11));
  assert.equal(saved.snapshots.some(item => item.id === entry(1).id), false);
});

test('malformed or wrong-shaped records are treated as empty and repaired conditionally', async () => {
  for (const text of ['not-json', '{}', JSON.stringify({ v: 1, provider: 'github', created_at: new Date().toISOString(), snapshots: [{ id: '../bad' }] })]) {
    const bucket = memoryBucket();
    await bucket.put(key, text);
    assert.deepEqual((await readUserRecord(bucket, identity.userKey)).record.snapshots, []);
    await addUserSnapshot(bucket, identity, entry(1), { now: new Date('2027-01-10T00:00:00.000Z') });
    assert.deepEqual((await readUserRecord(bucket, identity.userKey, { now: new Date('2027-01-10T00:00:00.000Z') })).record.snapshots, [entry(1)]);
  }
});

test('expired entries are filtered and free slots; reads and no-op removals do not write', async () => {
  const bucket = memoryBucket();
  const now = new Date('2027-03-01T00:00:00.000Z');
  const exact = { ...entry(1), expires_at: now.toISOString() };
  await addUserSnapshot(bucket, identity, exact, { now: new Date('2027-02-01T00:00:00.000Z') });
  assert.deepEqual((await readUserRecord(bucket, identity.userKey, { now })).record.snapshots.map(item => item.id), []);
  const freed = await addUserSnapshot(bucket, identity, entry(2), { now });
  assert.deepEqual(freed.rotated, []);
  assert.deepEqual(freed.record.snapshots.map(item => item.id), [entry(2).id]);
  await addUserSnapshot(bucket, identity, { ...entry(4), expires_at: '2026-01-01T00:00:00.000Z' }, { now });
  assert.deepEqual((await readUserRecord(bucket, identity.userKey, { now })).record.snapshots.map(item => item.id), [entry(2).id]);
  const written = bucket.objects.get(key);
  await readUserRecord(bucket, identity.userKey);
  await addUserSnapshot(bucket, identity, entry(2));
  const removed = await removeUserSnapshot(bucket, identity.userKey, entry(9).id);
  assert.equal(removed.removed, null);
  assert.equal(bucket.objects.get(key), written);
  const result = await addUserSnapshot(bucket, identity, entry(3));
  assert.deepEqual(result.record.snapshots.map(item => item.id), [entry(3).id, entry(2).id]);
  const deleted = await removeUserSnapshot(bucket, identity.userKey, entry(2).id);
  assert.deepEqual(deleted.removed, entry(2));
});

test('a writer retries a stale ETag and preserves the competing update', async () => {
  const bucket = memoryBucket();
  const originalPut = bucket.put.bind(bucket); let conflicts = 0;
  bucket.put = async (path, text, options) => {
    if (path !== key || conflicts) return originalPut(path, text, options);
    conflicts += 1;
    await addUserSnapshot(bucket, identity, entry(1));
    return null;
  };
  const result = await addUserSnapshot(bucket, identity, entry(2));
  assert.equal(conflicts, 1);
  assert.deepEqual(result.record.snapshots.map(item => item.id), [entry(2).id, entry(1).id]);
});

test('two interleaved writers are both listed after conditional retries', async () => {
  const bucket = memoryBucket(); const originalGet = bucket.get.bind(bucket);
  let release; const gate = new Promise(resolve => { release = resolve; }); let reads = 0;
  bucket.get = async path => {
    const found = await originalGet(path);
    if (path === key && reads < 2) { reads += 1; await gate; }
    return found;
  };
  const first = addUserSnapshot(bucket, identity, entry(1));
  const second = addUserSnapshot(bucket, identity, entry(2));
  release();
  const results = await Promise.all([first, second]);
  assert.equal(results.reduce((n, result) => n + result.record.snapshots.length, 0), 3);
  assert.deepEqual((await readUserRecord(bucket, identity.userKey)).record.snapshots.map(item => item.id), [entry(2).id, entry(1).id]);
});

test('three failed updates return a failure without pretending to commit', async () => {
  const bucket = memoryBucket(); const originalGet = bucket.get.bind(bucket);
  await bucket.put(key, JSON.stringify({ v: 1, provider: 'github', created_at: '2026-01-01T00:00:00.000Z', snapshots: [] }));
  bucket.get = async path => path === key ? { ...await originalGet(path), etag: 'changing-etag' } : originalGet(path);
  await assert.rejects(addUserSnapshot(bucket, identity, entry(1)));
  assert.equal(JSON.parse(bucket.objects.get(key).text).snapshots.length, 0);
});

test('invalid identities and entries cannot produce arbitrary keys', async () => {
  const bucket = memoryBucket();
  assert.throws(() => userRecordKey('../other'));
  await assert.rejects(async () => addUserSnapshot(bucket, identity, { ...entry(1), id: '../other' }));
  await deleteUserRecord(bucket, identity.userKey);
  assert.equal(bucket.objects.size, 0);
});
