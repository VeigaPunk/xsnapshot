import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CredentialExistsError,
  PasswordPolicyError,
  createCredential,
  credentialExists,
  verifyCredential,
} from '../functions/_lib/credentials.js';
import { checkAndBump } from '../functions/_lib/ratelimit.js';
import { setUserUsername } from '../functions/_lib/users.js';
import { onRequestDelete as deleteAccount } from '../functions/api/me.js';
import { onRequestPost as signIn } from '../functions/auth/email.js';
import { memoryBucket } from '../test-support/memory-r2.mjs';

// In-memory R2 stand-in: get returns { text, etag } or null; put honours the
// if-none-match "*" conditional the credential store relies on.
function fakeBucket() {
  const store = new Map();
  return {
    store,
    async get(key) {
      if (!store.has(key)) return null;
      const value = store.get(key);
      return { etag: '"v1"', text: async () => value };
    },
    async put(key, value, options) {
      const onlyIf = options?.onlyIf;
      if (onlyIf instanceof Headers && onlyIf.get('if-none-match') === '*' && store.has(key)) return null;
      store.set(key, String(value));
      return { etag: '"v2"' };
    },
  };
}

const KEY_A = 'a'.repeat(64);
const KEY_B = 'b'.repeat(64);
const PASSWORD = 'correct horse battery';

test('credential roundtrip: create, exists, verify', async () => {
  const bucket = fakeBucket();
  assert.equal(await credentialExists(bucket, KEY_A), false);
  await createCredential(bucket, KEY_A, PASSWORD);
  assert.equal(await credentialExists(bucket, KEY_A), true);
  assert.equal(await verifyCredential(bucket, KEY_A, PASSWORD), true);
  assert.equal(await verifyCredential(bucket, KEY_A, 'wrong horse battery'), false);
  assert.equal(await verifyCredential(bucket, KEY_B, PASSWORD), false);
});

test('stored credential is a PBKDF2 record, never the password', async () => {
  const bucket = fakeBucket();
  await createCredential(bucket, KEY_A, PASSWORD);
  const raw = bucket.store.get(`credentials/${KEY_A}.json`);
  const record = JSON.parse(raw);
  assert.equal(record.v, 1);
  assert.equal(record.algo, 'PBKDF2-SHA256');
  assert.ok(record.iterations >= 100_000);
  assert.equal(record.salt.length, 22); // 16 bytes, base64url
  assert.equal(record.hash.length, 43); // 32 bytes, base64url
  assert.equal(raw.includes(PASSWORD), false);
});

test('creating twice never overwrites the first credential', async () => {
  const bucket = fakeBucket();
  await createCredential(bucket, KEY_A, PASSWORD);
  await assert.rejects(createCredential(bucket, KEY_A, 'another password!'), CredentialExistsError);
  assert.equal(await verifyCredential(bucket, KEY_A, PASSWORD), true);
});

test('password policy: 12 to 128 characters', async () => {
  const bucket = fakeBucket();
  await assert.rejects(createCredential(bucket, KEY_A, 'too short'), PasswordPolicyError);
  await assert.rejects(createCredential(bucket, KEY_A, 'x'.repeat(129)), PasswordPolicyError);
  await assert.rejects(createCredential(bucket, KEY_A, 42), PasswordPolicyError);
  await createCredential(bucket, KEY_A, 'x'.repeat(12));
  await createCredential(bucket, KEY_B, 'y'.repeat(128));
});

test('a record with an absurd iteration count is not honoured', async () => {
  const bucket = fakeBucket();
  await createCredential(bucket, KEY_A, PASSWORD);
  const key = `credentials/${KEY_A}.json`;
  const record = JSON.parse(bucket.store.get(key));
  record.iterations = 999_999_999;
  bucket.store.set(key, JSON.stringify(record));
  assert.equal(await verifyCredential(bucket, KEY_A, PASSWORD), false);
});

test('rate limit allows up to the limit, then reports a retry delay', async () => {
  const bucket = fakeBucket();
  for (let i = 0; i < 3; i += 1) {
    const result = await checkAndBump(bucket, 'email-auth', 'user@example.com', 3, 60);
    assert.equal(result.allowed, true);
    assert.equal(result.retryAfterSecs, 0);
  }
  const blocked = await checkAndBump(bucket, 'email-auth', 'user@example.com', 3, 60);
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSecs >= 1 && blocked.retryAfterSecs <= 60);
  // A different identity has its own counter.
  const other = await checkAndBump(bucket, 'email-auth', 'other@example.com', 3, 60);
  assert.equal(other.allowed, true);
});

test('rate limit window resets', async () => {
  const bucket = fakeBucket();
  assert.equal((await checkAndBump(bucket, 'email-auth', 'user@example.com', 1, 1)).allowed, true);
  assert.equal((await checkAndBump(bucket, 'email-auth', 'user@example.com', 1, 1)).allowed, false);
  await new Promise(resolve => setTimeout(resolve, 1100));
  assert.equal((await checkAndBump(bucket, 'email-auth', 'user@example.com', 1, 1)).allowed, true);
});

test('rate limit fails open when storage throws', async () => {
  const bucket = {
    async get() { throw new Error('down'); },
    async put() { throw new Error('down'); },
  };
  const result = await checkAndBump(bucket, 'email-auth', 'user@example.com', 1, 60);
  assert.equal(result.allowed, true);
  assert.equal(result.retryAfterSecs, 0);
});

test('rate limit counters never store the raw identifier', async () => {
  const bucket = fakeBucket();
  await checkAndBump(bucket, 'email-auth', 'user@example.com', 3, 60);
  for (const key of bucket.store.keys()) {
    assert.match(key, /^ratelimit\/email-auth\/[0-9a-f]{64}\.json$/);
  }
});

test('deleting the account removes its password, and the address can register again', async () => {
  for (const published of [false, true]) {
    const bucket = memoryBucket(), env = { SNAPSHOTS: bucket, SESSION_SECRET: 'test-only-session-secret-0123456789abcdef' };
    const origin = 'https://example.test';
    const send = (action, password) => signIn({ env, request: new Request(`${origin}/auth/email`, {
      method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify({ action, email: 'a@example.test', password }),
    }) });
    const registered = await send('register', PASSWORD);
    assert.equal(registered.status, 200);
    const cookie = registered.headers.get('set-cookie').split(';')[0];
    const [key] = [...bucket.objects.keys()].filter(name => name.startsWith('credentials/'));
    const userKey = key.slice('credentials/'.length, -'.json'.length);
    if (published) await setUserUsername(bucket, { userKey, provider: 'email' }, 'alice');
    const erase = () => deleteAccount({ env, request: new Request(`${origin}/api/me`, { method: 'DELETE', headers: { origin, cookie } }) });

    // A failed removal is not reported as done, and a retry finishes it.
    const remove = bucket.delete;
    bucket.delete = async name => { if (name === key) throw new Error('storage'); return remove(name); };
    assert.equal((await erase()).status, 503);
    bucket.delete = remove;
    assert.equal((await erase()).status, 200);

    assert.equal(bucket.objects.has(key), false);
    assert.equal((await send('login', PASSWORD)).status, 401);
    assert.equal((await send('register', 'another password!')).status, 200);
  }
});
