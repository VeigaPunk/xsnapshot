import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { onRequestDelete as deleteSnapshot } from '../functions/api/snapshots/[id].js';
import { createPublication, publicationHeaders } from '../public/assets/publication.js';
import { sha256Hex } from '../public/assets/schema.js';
import { findSnapshot, putSnapshot, removeSnapshot, RETENTION_DAYS, HISTORY_LIMIT } from '../functions/_lib/store.js';
import { onRequestPost } from '../functions/api/snapshots.js';
import { onRequestGet as getSnapshot, onRequestHead as headSnapshot } from '../functions/api/snapshots/[id].js';
import { onRequestGet as getPage, onRequestHead as headPage, onRequestDelete as deletePage } from '../functions/s/[id].js';
import { memoryBucket } from '../test-support/memory-r2.mjs';

const raw = readFileSync(new URL('../public/fixtures/sample-snapshot.json', import.meta.url), 'utf8');
const data = JSON.parse(raw);
const token = 'A'.repeat(43);
const id = (await sha256Hex(token)).slice(0, 32);
const owner = 'f'.repeat(64);
const context = (env, method = 'GET', extraHeaders = {}) => ({
  env, params: { id },
  request: new Request(`https://example.test/s/${id}`, { method, headers: { accept: 'text/html', ...extraHeaders } }),
});
async function seedOwned(bucket, options = {}) {
  await putSnapshot(bucket, id, raw, data, token, { owner, now: new Date('2027-01-01T00:00:00.000Z'), ...options });
}

test('owned and anonymous objects use their keys, retention and metadata, including find/remove', async () => {
  const owned = memoryBucket();
  const anonymous = memoryBucket();
  await seedOwned(owned);
  await putSnapshot(anonymous, id, raw, data, token, { now: new Date('2027-01-01T00:00:00.000Z') });
  assert.ok(owned.objects.has(`owned/${id}.json`));
  assert.ok(anonymous.objects.has(`snapshots/${id}.json`));
  const ownedMetadata = owned.objects.get(`owned/${id}.json`).options.customMetadata;
  const anonymousMetadata = anonymous.objects.get(`snapshots/${id}.json`).options.customMetadata;
  assert.equal(ownedMetadata.owner, owner);
  assert.equal(anonymousMetadata.owner, undefined);
  assert.equal(ownedMetadata.expires_at, '2027-06-30T00:00:00.000Z');
  assert.equal(anonymousMetadata.expires_at, '2027-01-31T00:00:00.000Z');
  assert.equal(RETENTION_DAYS.anonymous, 30);
  assert.equal(RETENTION_DAYS.owned, 180);
  assert.equal(HISTORY_LIMIT, 10);
  for (const storage of [owned, anonymous]) {
    for (const head of [false, true]) {
      const found = await findSnapshot(storage, id, { head });
      assert.equal(found.owned, storage === owned);
      assert.equal(found.expiresAt, storage.objects.values().next().value.options.customMetadata.expires_at);
    }
    for (const response of [await getSnapshot(context({ SNAPSHOTS: storage })), await getPage(context({ SNAPSHOTS: storage }))]) {
      assert.equal(response.status, 200);
      assert.equal(response.headers.get('x-snapshot-expires'), storage.objects.values().next().value.options.customMetadata.expires_at);
    }
    await removeSnapshot(storage, id);
    assert.equal(storage.objects.size, 0);
  }
  assert.equal(anonymous.objects.has(`snapshots/${id}.json`), false);
  assert.equal(owned.objects.has(`owned/${id}.json`), false);
});

test('publish and replay carry expires_at without replacing the stored expiry', async () => {
  const bucket = memoryBucket();
  const receipt = await createPublication();
  const request = () => onRequestPost({ env: { SNAPSHOTS: bucket }, request: new Request('https://example.test/api/snapshots', { method: 'POST', headers: publicationHeaders(receipt), body: raw }) });
  const first = await request();
  const firstBody = await first.json();
  const entry = bucket.objects.get(`snapshots/${receipt.id}.json`);
  assert.equal(first.status, 201);
  assert.equal(firstBody.expires_at, entry.options.customMetadata.expires_at);
  const stored = entry;
  const replay = await request();
  const replayBody = await replay.json();
  assert.equal(replay.status, 200);
  assert.equal(replayBody.replayed, true);
  assert.equal(replayBody.expires_at, firstBody.expires_at);
  assert.equal(bucket.objects.get(`snapshots/${receipt.id}.json`), stored);
});

test('recovery matches only the same token and bytes even when the id uses the other key', async () => {
  for (const anonymous of [false, true]) {
    const bucket = memoryBucket();
    const receipt = await createPublication();
    const otherId = (await sha256Hex(receipt.delete_token)).slice(0, 32);
    await putSnapshot(bucket, otherId, raw, data, receipt.delete_token, { owner: anonymous ? null : owner });
    const before = bucket.objects.get(`${anonymous ? 'snapshots' : 'owned'}/${otherId}.json`);
    const replay = await onRequestPost({ env: { SNAPSHOTS: bucket }, request: new Request('https://example.test/api/snapshots', { method: 'POST', headers: publicationHeaders(receipt), body: raw }) });
    assert.equal(replay.status, 200);
    assert.equal((await replay.json()).replayed, true);
    assert.equal(bucket.objects.get(`${anonymous ? 'snapshots' : 'owned'}/${otherId}.json`), before);
    const conflict = await onRequestPost({ env: { SNAPSHOTS: bucket }, request: new Request('https://example.test/api/snapshots', { method: 'POST', headers: publicationHeaders(receipt), body: raw + '\n' }) });
    assert.equal(conflict.status, 409);
    assert.equal(bucket.objects.get(`${anonymous ? 'snapshots' : 'owned'}/${otherId}.json`), before);
    assert.equal(bucket.objects.size, 1);
  }
});

test('expired objects are missing on every route, HEAD and DELETE and are cleaned up best-effort', async () => {
  for (const prefix of ['owned', 'snapshots']) {
    const bucket = memoryBucket();
    const expiresAt = new Date(Date.now() - 60_000).toISOString();
    bucket.objects.set(`${prefix}/${id}.json`, { text: raw, options: { customMetadata: { expires_at: expiresAt, token_sha256: await sha256Hex(token) } } });
    for (const route of [getSnapshot, getPage, headSnapshot, headPage, deletePage]) {
      const response = await route(context({ SNAPSHOTS: bucket }, route === headSnapshot || route === headPage ? 'HEAD' : route === deletePage ? 'DELETE' : 'GET', { authorization: `Bearer ${token}` }));
      assert.equal(response.status, 404, `${prefix} ${route.name}`);
      assert.equal(response.headers.has('x-snapshot-expires'), false);
      bucket.objects.set(`${prefix}/${id}.json`, { text: raw, options: { customMetadata: { expires_at: expiresAt, token_sha256: await sha256Hex(token) } } });
    }
    const originalDelete = bucket.delete;
    bucket.delete = async () => { throw new Error('cleanup temporarily unavailable'); };
    const response = await getSnapshot(context({ SNAPSHOTS: bucket }));
    assert.equal(response.status, 404);
    bucket.delete = originalDelete;
  }
});

test('findSnapshot treats expires_at equal to Date.now as missing on get and head', async () => {
  const realNow = Date.now;
  try {
    for (const prefix of ['owned', 'snapshots']) {
      for (const head of [false, true]) {
        const bucket = memoryBucket();
        const key = `${prefix}/${id}.json`;
        const fixed = realNow() + 1;
        Date.now = () => fixed;
        bucket.objects.set(key, {
          text: raw,
          options: { customMetadata: { expires_at: new Date(fixed).toISOString(), token_sha256: await sha256Hex(token) } },
        });
        assert.equal(await findSnapshot(bucket, id, { head }), null);
        assert.equal(bucket.objects.has(key), false);
      }
    }
  } finally {
    Date.now = realNow;
  }
});

test('findSnapshot best-effort deletes the expired key on get and head', async () => {
  for (const prefix of ['owned', 'snapshots']) {
    for (const head of [false, true]) {
      const bucket = memoryBucket();
      const key = `${prefix}/${id}.json`;
      const expiresAt = new Date(Date.now() - 1).toISOString();
      bucket.objects.set(key, {
        text: raw,
        options: { customMetadata: { expires_at: expiresAt, token_sha256: await sha256Hex(token) } },
      });
      let deleteCalls = 0;
      const originalDelete = bucket.delete.bind(bucket);
      bucket.delete = async (deleteKey) => {
        if (deleteKey !== key) return;
        deleteCalls += 1;
        return originalDelete(deleteKey);
      };
      assert.equal(await findSnapshot(bucket, id, { head }), null);
      assert.ok(deleteCalls > 0);
      assert.equal(bucket.objects.has(key), false);
    }
  }
});

test('legacy objects with no expiry never expire or expose expiry metadata', async () => {
  const bucket = memoryBucket();
  bucket.objects.set(`snapshots/${id}.json`, { text: raw, options: { customMetadata: { token_sha256: await sha256Hex(token) } } });
  const found = await findSnapshot(bucket, id);
  assert.equal(found.expiresAt, null);
  for (const response of [await getSnapshot(context({ SNAPSHOTS: bucket })), await getPage(context({ SNAPSHOTS: bucket })), await headSnapshot(context({ SNAPSHOTS: bucket }, 'HEAD')), await headPage(context({ SNAPSHOTS: bucket }, 'HEAD'))]) {
    assert.equal(response.status, 200);
    assert.equal(response.headers.has('x-snapshot-expires'), false);
  }
  const html = await (await getPage(context({ SNAPSHOTS: bucket }))).text();
  assert.equal(html.includes('data-expires='), false);
});

test('shared page data-expires matches its read and HEAD expiry headers', async () => {
  const bucket = memoryBucket();
  await seedOwned(bucket);
  const expiresAt = bucket.objects.values().next().value.options.customMetadata.expires_at;
  const page = await getPage(context({ SNAPSHOTS: bucket }));
  const html = await page.text();
  assert.equal(page.headers.get('x-snapshot-expires'), expiresAt);
  assert.match(html, new RegExp(`<main id="xsnapshot-app" data-expires="${expiresAt}"`));
  for (const handler of [getSnapshot, headSnapshot, getPage, headPage]) {
    const response = await handler(context({ SNAPSHOTS: bucket }, handler === headSnapshot || handler === headPage ? 'HEAD' : 'GET'));
    assert.equal(response.headers.get('x-snapshot-expires'), expiresAt);
  }
});
test('delete token removes an owned object through either delete route', async () => {
  for (const handler of [deletePage, deleteSnapshot]) {
    const bucket = memoryBucket();
    await seedOwned(bucket);
    const response = await handler(context({ SNAPSHOTS: bucket }, 'DELETE', { authorization: `Bearer ${token}` }));
    assert.equal(response.status, 200);
    assert.equal((await response.json()).deleted, true);
    assert.equal(bucket.objects.size, 0);
  }
});
