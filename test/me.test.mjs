import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { onRequestGet, onRequestDelete, onRequest } from '../functions/api/me.js';
import { addUserSnapshot } from '../functions/_lib/users.js';
import { putSnapshot } from '../functions/_lib/store.js';
import { sessionSetCookie } from '../functions/_lib/session.js';
import { memoryBucket } from '../test-support/memory-r2.mjs';

const origin = 'https://example.test';
const secret = 'test-only-session-secret-0123456789abcdef';
const identity = { userKey: 'a'.repeat(64), provider: 'kimi', label: 'Fake User' };
const key = `users/${identity.userKey}.json`;
const raw = readFileSync(new URL('../public/fixtures/sample-snapshot.json', import.meta.url), 'utf8');
const data = JSON.parse(raw);
const now = () => new Date('2027-01-01T00:00:00.000Z');
const entry = (number, expiry = '2027-07-01T00:00:00.000Z') => ({
  id: number.toString().padStart(32, '0'), published_at: `2027-01-0${number}T00:00:00.000Z`, expires_at: expiry,
  snapshot_id: '2027-01-01', host: 'checkpoint',
});
async function context({ bucket = memoryBucket(), session = true, method = 'GET', headers = {} } = {}) {
  const env = { SNAPSHOTS: bucket, SESSION_SECRET: secret, KIMI_CLIENT_ID: 'fake-id', KIMI_CLIENT_SECRET: 'fake-secret', KIMI_AUTHORIZE_URL: 'https://fake.invalid/auth', KIMI_TOKEN_URL: 'https://fake.invalid/token', KIMI_USERINFO_URL: 'https://fake.invalid/user' };
  let cookie = '';
  if (session) cookie = (await sessionSetCookie(new Request(origin), env, identity)).split(';')[0];
  return { bucket, env, ctx: { env, request: new Request(`${origin}/api/me`, { method, headers: { cookie, ...headers } }) } };
}

test('signed-out me is always safe, has an ordered provider list and no-store security', async () => {
  for (const session of [false, true]) {
    const { ctx } = await context({ bucket: { get: async () => { throw Error('unused'); } }, session });
    if (session) ctx.request.headers.set('cookie', '__Host-xs_session=v1.invalid.tampered');
    const response = await onRequestGet(ctx); const body = await response.json();
    assert.equal(response.status, 200); assert.deepEqual(body, { signed_in: false, providers: ['kimi'], email_auth: true });
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.ok(response.headers.get('content-security-policy'));
  }
});

test('signed-in history includes safe descriptive fields, paths and drops expired entries', async () => {
  const { ctx, bucket } = await context();
  await addUserSnapshot(bucket, identity, entry(1));
  await addUserSnapshot(bucket, identity, entry(2));
  await addUserSnapshot(bucket, identity, entry(3, '1970-01-02T00:00:00.000Z'), { now: new Date(0) });
  const response = await onRequestGet(ctx); const body = await response.json();
  assert.equal(response.status, 200); assert.equal(body.signed_in, true);
  assert.equal(body.provider, identity.provider); assert.equal(body.label, identity.label);
  assert.equal(body.limit, 10); assert.equal(body.retention_days, 180); assert.deepEqual(body.providers, ['kimi']);
  assert.deepEqual(body.snapshots, [{ ...entry(2), path: `/s/${entry(2).id}`, capture_date: '2027-01-01' }, { ...entry(1), path: `/s/${entry(1).id}`, capture_date: '2027-01-01' }]);
  assert.equal(JSON.stringify(body).includes(secret), false);
});

test('account history storage failures never leak storage details', async () => {
  const { ctx } = await context({ bucket: { get: async () => { throw secret; } } });
  const response = await onRequestGet(ctx);
  assert.equal(response.status, 503); assert.deepEqual(await response.json(), { error: 'storage_unavailable', message: 'Account storage is temporarily unavailable. Please try again.' });
});

test('account history drops an expired entry that was already stored, rather than filtering at write time', async () => {
  const { ctx, bucket } = await context();
  await addUserSnapshot(bucket, identity, entry(1));
  await addUserSnapshot(bucket, identity, entry(3, '1970-01-02T00:00:00.000Z'), { now: new Date(0) });
  const response = await onRequestGet(ctx);
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).snapshots, [{ ...entry(1), path: `/s/${entry(1).id}`, capture_date: '2027-01-01' }]);
});

test('signed-in me without R2 answers binding_missing without storage access', async () => {
  const { ctx } = await context({ bucket: null });
  const response = await onRequestGet(ctx);
  assert.equal(response.status, 500);
  assert.deepEqual(await response.json(), { error: 'binding_missing', message: 'R2 binding SNAPSHOTS is not configured. See the README.' });
});

test('account deletion requires a present same-origin Origin, including signed-out', async () => {
  for (const headers of [{}, { origin: 'https://attacker.invalid' }, { origin: 'null' }]) {
    const { ctx, bucket } = await context({ headers, method: 'DELETE' });
    await addUserSnapshot(bucket, identity, entry(1));
    const response = await onRequestDelete(ctx);
    assert.equal(response.status, 403);
    assert.equal((await response.json()).error, 'origin_not_allowed');
    assert.ok(bucket.objects.has(key));
  }
});

test('partial object account deletion preserves the record and session for a retry', async () => {
  const { ctx, bucket } = await context({ method: 'DELETE', headers: { origin } });
  for (const number of [1, 2]) {
    await putSnapshot(bucket, entry(number).id, raw, data, 'A'.repeat(43), { owner: identity.userKey, now: now() });
    await addUserSnapshot(bucket, identity, entry(number));
  }
  let removed = 0;
  const originalDelete = bucket.delete.bind(bucket);
  bucket.delete = async path => { if (path.startsWith('owned/')) { removed++; if (removed === 2) throw Error('delete failed'); } return originalDelete(path); };
  const response = await onRequestDelete(ctx);
  assert.equal(response.status, 503); assert.ok(bucket.objects.has(key));
  assert.equal(response.headers.has('set-cookie'), false);
  assert.ok(bucket.objects.has(`owned/${entry(1).id}.json`) || bucket.objects.has(`owned/${entry(2).id}.json`));
});

test('a successful account deletion removes own objects and preserves foreign objects even when the list is stale', async () => {
  const { ctx, bucket } = await context({ method: 'DELETE', headers: { origin } });
  for (const number of [1, 2]) await putSnapshot(bucket, entry(number).id, raw, data, 'A'.repeat(43), { owner: identity.userKey, now: now() });
  await addUserSnapshot(bucket, identity, entry(1)); await addUserSnapshot(bucket, identity, entry(2));
  await putSnapshot(bucket, entry(9).id, raw, data, 'B'.repeat(43), { owner: 'b'.repeat(64), now: now() });
  await putSnapshot(bucket, entry(3).id, raw, data, 'B'.repeat(43), { owner: 'b'.repeat(64), now: now() });
  await addUserSnapshot(bucket, identity, entry(3));
  const response = await onRequestDelete(ctx);
  assert.equal(response.status, 200); assert.deepEqual(await response.json(), { deleted: true, snapshots: 3 });
  assert.match(response.headers.get('set-cookie'), /^__Host-xs_session=; Max-Age=0;/);
  assert.equal(bucket.objects.has(key), false);
  assert.deepEqual([...bucket.objects.keys()].sort(), [`owned/${entry(3).id}.json`, `owned/${entry(9).id}.json`].sort());
});

test('signed-in account deletion without R2 answers binding_missing before accessing storage', async () => {
  const { ctx } = await context({ method: 'DELETE', headers: { origin }, bucket: null });
  const response = await onRequestDelete(ctx);
  assert.equal(response.status, 500);
  assert.deepEqual(await response.json(), { error: 'binding_missing', message: 'R2 binding SNAPSHOTS is not configured. See the README.' });
});

test('account deletion filters expired stored entries and reports only unexpired listed entries', async () => {
  const { ctx, bucket } = await context({ method: 'DELETE', headers: { origin } });
  await addUserSnapshot(bucket, identity, entry(1));
  await addUserSnapshot(bucket, identity, entry(3, '1970-01-02T00:00:00.000Z'), { now: new Date(0) });
  const response = await onRequestDelete(ctx);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { deleted: true, snapshots: 1 });
});

test('signed-out account deletion does not emit an invalid cookie outside HTTPS or loopback HTTP', async () => {
  const request = new Request('http://example.test/api/me', { method: 'DELETE', headers: { origin: 'http://example.test' } });
  const response = await onRequestDelete({ env: { SNAPSHOTS: memoryBucket(), SESSION_SECRET: secret }, request });
  assert.equal(response.status, 401);
  assert.equal(response.headers.has('set-cookie'), false);
});

test('signed-out deletion clears the cookie without needing a bucket and other methods are refused', async () => {
  const { ctx } = await context({ session: false, method: 'DELETE', headers: { origin }, bucket: null });
  const response = await onRequestDelete(ctx);
  assert.equal(response.status, 401); assert.deepEqual(await response.json(), { error: 'unauthorized', message: 'Sign in to delete the account history.' });
  assert.match(response.headers.get('set-cookie'), /Max-Age=0/);
  const other = onRequest(); assert.equal(other.status, 405); assert.equal(other.headers.get('allow'), 'GET, DELETE');
});
