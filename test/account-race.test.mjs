import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { onRequestDelete } from '../functions/api/me.js';
import { addUserSnapshot, readUserRecord, deleteUserRecord, userRecordKey } from '../functions/_lib/users.js';
import { putSnapshot } from '../functions/_lib/store.js';
import { sessionSetCookie } from '../functions/_lib/session.js';
import { memoryBucket } from '../test-support/memory-r2.mjs';

const origin = 'https://example.test';
const secret = 'test-only-session-secret-0123456789abcdef';
const identity = { userKey: 'a'.repeat(64), provider: 'kimi', label: 'Fake User' };
const key = userRecordKey(identity.userKey);
const raw = readFileSync(new URL('../public/fixtures/sample-snapshot.json', import.meta.url), 'utf8');
const data = JSON.parse(raw);
const now = new Date('2027-01-01T00:00:00.000Z');
const entry = (number) => ({
  id: String(number).padStart(32, '0'),
  published_at: `2027-01-0${number}T00:00:00.000Z`,
  expires_at: '2027-07-01T00:00:00.000Z',
  snapshot_id: '2027-01-01',
  host: 'checkpoint',
});

async function deleteContext(bucket) {
  const env = {
    SNAPSHOTS: bucket,
    SESSION_SECRET: secret,
    KIMI_CLIENT_ID: 'fake-id',
    KIMI_CLIENT_SECRET: 'fake-secret',
    KIMI_AUTHORIZE_URL: 'https://fake.invalid/auth',
    KIMI_TOKEN_URL: 'https://fake.invalid/token',
    KIMI_USERINFO_URL: 'https://fake.invalid/user',
  };
  const cookie = (await sessionSetCookie(new Request(origin), env, identity)).split(';')[0];
  return {
    env,
    request: new Request(`${origin}/api/me`, { method: 'DELETE', headers: { cookie, origin } }),
  };
}

test('concurrent publication during cleanup keeps the new entry and refuses cookie clear', async () => {
  const bucket = memoryBucket();
  await putSnapshot(bucket, entry(1).id, raw, data, 'A'.repeat(43), { owner: identity.userKey, now });
  await addUserSnapshot(bucket, identity, entry(1));

  const originalDelete = bucket.delete.bind(bucket);
  let injected = false;
  bucket.delete = async (path) => {
    if (path.startsWith('owned/') && !injected) {
      injected = true;
      await putSnapshot(bucket, entry(2).id, raw, data, 'B'.repeat(43), { owner: identity.userKey, now });
      await addUserSnapshot(bucket, identity, entry(2));
    }
    return originalDelete(path);
  };

  const response = await onRequestDelete(await deleteContext(bucket));
  assert.equal(response.status, 503);
  assert.equal(response.headers.has('set-cookie'), false);
  assert.equal(bucket.objects.has(`owned/${entry(2).id}.json`), true);
  const kept = await readUserRecord(bucket, identity.userKey);
  assert.equal(kept.record.snapshots.some(item => item.id === entry(2).id), true);
});

test('stale etag conditional put returns false and leaves the newer list', async () => {
  const bucket = memoryBucket();
  await addUserSnapshot(bucket, identity, entry(1));
  const first = await readUserRecord(bucket, identity.userKey);
  await addUserSnapshot(bucket, identity, entry(2));
  assert.equal(await deleteUserRecord(bucket, identity.userKey, { etag: first.etag }), false);
  const kept = await readUserRecord(bucket, identity.userKey);
  assert.deepEqual(kept.record.snapshots.map(item => item.id), [entry(2).id, entry(1).id]);
});

test('matching etag commits the clear and then removes the record key', async () => {
  const bucket = memoryBucket();
  await addUserSnapshot(bucket, identity, entry(1));
  const current = await readUserRecord(bucket, identity.userKey);
  assert.equal(await deleteUserRecord(bucket, identity.userKey, { etag: current.etag }), true);
  assert.equal(bucket.objects.has(key), false);
});

test('absent account is already deleted, without creating or overwriting another record', async () => {
  const bucket = memoryBucket();
  const response = await onRequestDelete(await deleteContext(bucket));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { deleted: true, snapshots: 0 });
  assert.match(response.headers.get('set-cookie') || '', /Max-Age=0/);
  assert.equal(bucket.objects.has(key), false);
});

test('three failed conditional puts answer 503 without clearing the session cookie', async () => {
  const bucket = memoryBucket();
  await putSnapshot(bucket, entry(1).id, raw, data, 'A'.repeat(43), { owner: identity.userKey, now });
  await addUserSnapshot(bucket, identity, entry(1));
  const originalPut = bucket.put.bind(bucket);
  bucket.put = async (path, text, options) => {
    if (path === key && options?.onlyIf) return null;
    return originalPut(path, text, options);
  };
  const response = await onRequestDelete(await deleteContext(bucket));
  assert.equal(response.status, 503);
  assert.equal(response.headers.has('set-cookie'), false);
  assert.deepEqual((await readUserRecord(bucket, identity.userKey)).record.snapshots.map(item => item.id), [entry(1).id]);
});
