import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { addressPath, parseName, parseSelector, resolveAddress } from '../functions/_lib/addresses.js';
import { claimUsername, removeUsername } from '../functions/_lib/usernames.js';
import { addUserSnapshot, setUserPins } from '../functions/_lib/users.js';
import { putSnapshot, removeSnapshot } from '../functions/_lib/store.js';
import { onRequest as rootRoute } from '../functions/[username]/index.js';
import { onRequest as addressRoute } from '../functions/[username]/[address].js';
import { onRequestGet as shareGet } from '../functions/s/[id].js';
import { memoryBucket } from '../test-support/memory-r2.mjs';
import { renderSheet } from '../public/assets/agent-sheet.js';

const fixture = JSON.parse(readFileSync(new URL('../public/fixtures/sample-snapshot.json', import.meta.url), 'utf8'));
const shell = readFileSync(new URL('../public/view.html', import.meta.url), 'utf8');
const notFoundPage = readFileSync(new URL('../public/404.html', import.meta.url), 'utf8');
const origin = 'https://example.test';
const alice = { userKey: 'a'.repeat(64), provider: 'github' };
const bob = { userKey: 'b'.repeat(64), provider: 'github' };
const id = number => number.toString(16).padStart(32, '0');
const assets = { fetch: async input => {
  const path = new URL(input.url).pathname;
  if (path === '/view.html') return new Response(shell, { headers: { 'content-type': 'text/html; charset=utf-8' } });
  if (path === '/404.html') return new Response(notFoundPage, { headers: { 'content-type': 'text/html; charset=utf-8' } });
  return new Response(null, { status: 404 });
} };

/** Publishes snapshot `number` into `who`'s account, `number` hours after a base time. */
async function publish(bucket, who, number, { snapshot_id = '2026-11-10', captured_at = '2026-11-10T09:41:56-03:00', listCapturedAt = true, host = `host-${number}` } = {}) {
  const data = { ...fixture, snapshot_id, captured_at, host: { ...fixture.host, hostname: host } };
  const text = JSON.stringify(data);
  const now = new Date(Date.now() - (100 - number) * 3_600_000);
  await putSnapshot(bucket, id(number), text, data, `token-${number}`, { owner: who.userKey, now });
  await addUserSnapshot(bucket, who, {
    id: id(number), published_at: now.toISOString(), expires_at: new Date(now.getTime() + 180 * 86_400_000).toISOString(),
    snapshot_id, host, ...(listCapturedAt ? { captured_at } : {}),
  });
}

function ctx(bucket, path, { method = 'GET', accept = 'text/html,application/xhtml+xml', next } = {}) {
  const url = new URL(path, origin);
  const segments = url.pathname.split('/').filter(Boolean);
  const params = segments.length === 1 ? { username: segments[0] } : { username: segments[0], address: segments[1] };
  const calls = { next: 0 };
  return {
    calls,
    context: {
      env: { SNAPSHOTS: bucket, ASSETS: assets }, params,
      request: new Request(url, { method, headers: { accept } }),
      next: next || (async () => { calls.next += 1; return new Response('static', { status: 299 }); }),
    },
    route: segments.length === 1 ? rootRoute : addressRoute,
  };
}

async function open(bucket, path, options) {
  const { context, route, calls } = ctx(bucket, path, options);
  const response = await route(context);
  return { response, calls };
}

// --- parsing ----------------------------------------------------------------

test('address segments: lower-case names, latest, lkg and real dates, each optionally .md', () => {
  assert.deepEqual(parseName('veigapunk'), { name: 'veigapunk', sheet: false });
  assert.deepEqual(parseName('VeigaPunk.md'), { name: 'veigapunk', sheet: true });
  for (const segment of ['assets', 'account', 'api', 's', 'latest', 'favicon.ico', 'a', 'x.json', '', undefined]) assert.equal(parseName(segment), null, String(segment));
  assert.deepEqual(parseSelector('latest'), { selector: 'latest', sheet: false });
  assert.deepEqual(parseSelector('lkg.md'), { selector: 'lkg', sheet: true });
  assert.deepEqual(parseSelector('2026-11-10'), { selector: '2026-11-10', sheet: false });
  for (const segment of ['2026-02-30', '2026-11-1', 'LATEST', 'front', 'today', '']) assert.equal(parseSelector(segment), null, segment);
  assert.equal(addressPath('veigapunk', 'front'), '/veigapunk');
  assert.equal(addressPath('veigapunk', 'lkg'), '/veigapunk/lkg');
});

// --- resolution ----------------------------------------------------------------

test('latest is the newest kept snapshot; lkg and front follow their pointer, else the newest', async () => {
  const bucket = memoryBucket();
  await claimUsername(bucket, alice, 'veigapunk');
  for (const number of [1, 2, 3]) await publish(bucket, alice, number);
  assert.equal((await resolveAddress(bucket, 'veigapunk', 'latest')).id, id(3));
  assert.equal((await resolveAddress(bucket, 'veigapunk', 'lkg')).id, id(3));
  assert.equal((await resolveAddress(bucket, 'veigapunk', 'front')).id, id(3));
  await setUserPins(bucket, alice, { lkg: id(1), front: id(2) });
  assert.equal((await resolveAddress(bucket, 'veigapunk', 'lkg')).id, id(1));
  assert.equal((await resolveAddress(bucket, 'veigapunk', 'front')).id, id(2));
  assert.equal((await resolveAddress(bucket, 'veigapunk', 'latest')).id, id(3));
  await publish(bucket, alice, 4);
  assert.equal((await resolveAddress(bucket, 'veigapunk', 'latest')).id, id(4), 'a new publication moves latest');
  assert.equal((await resolveAddress(bucket, 'veigapunk', 'lkg')).id, id(1), 'but not a pointer');
});

test('a dated address is the newest kept snapshot captured that day, from snapshot_id or captured_at', async () => {
  const bucket = memoryBucket();
  await claimUsername(bucket, alice, 'veigapunk');
  await publish(bucket, alice, 1, { snapshot_id: '2026-11-09' });
  await publish(bucket, alice, 2, { snapshot_id: '2026-11-10' });
  await publish(bucket, alice, 3, { snapshot_id: '2026-11-10' });
  await publish(bucket, alice, 4, { snapshot_id: 'manual-name', captured_at: '2026-11-08T23:00:00-03:00' });
  await publish(bucket, alice, 5, { snapshot_id: 'older-entry', captured_at: '2026-11-07T10:00:00Z', listCapturedAt: false });
  assert.equal((await resolveAddress(bucket, 'veigapunk', '2026-11-10')).id, id(3));
  assert.equal((await resolveAddress(bucket, 'veigapunk', '2026-11-09')).id, id(1));
  assert.equal((await resolveAddress(bucket, 'veigapunk', '2026-11-08')).id, id(4));
  assert.equal((await resolveAddress(bucket, 'veigapunk', '2026-11-07')).id, id(5), 'an entry without captured_at reads it from the stored record');
  assert.deepEqual(await resolveAddress(bucket, 'veigapunk', '2026-11-11'), { claimed: true, found: null, id: null });
});

const unclaimed = { claimed: false, found: null, id: null };
const nothing = { claimed: true, found: null, id: null };

test('unknown and removed names are unclaimed; empty names, deleted, expired and foreign objects serve nothing', async () => {
  const bucket = memoryBucket();
  assert.deepEqual(await resolveAddress(bucket, 'nobody', 'latest'), unclaimed);
  await claimUsername(bucket, alice, 'veigapunk');
  assert.deepEqual(await resolveAddress(bucket, 'veigapunk', 'latest'), nothing, 'a name with no snapshots');
  await publish(bucket, alice, 1);
  await publish(bucket, alice, 2);
  await setUserPins(bucket, alice, { lkg: id(2) });
  await removeSnapshot(bucket, id(2));
  assert.equal((await resolveAddress(bucket, 'veigapunk', 'latest')).id, id(1), 'a deleted object never resolves');
  assert.equal((await resolveAddress(bucket, 'veigapunk', 'lkg')).id, id(1), 'a gone pointer falls back to the newest');
  const stored = bucket.objects.get(`owned/${id(1)}.json`);
  stored.options.customMetadata = { ...stored.options.customMetadata, owner: bob.userKey };
  assert.deepEqual(await resolveAddress(bucket, 'veigapunk', 'latest'), nothing, 'an object owned by another account');
  stored.options.customMetadata = { ...stored.options.customMetadata, owner: alice.userKey, expires_at: '2020-01-01T00:00:00.000Z' };
  assert.deepEqual(await resolveAddress(bucket, 'veigapunk', 'latest'), nothing, 'an expired object');
});

test('removing the username stops every address at once; the record must name the claim', async () => {
  const bucket = memoryBucket();
  await claimUsername(bucket, alice, 'veigapunk');
  await publish(bucket, alice, 1);
  await removeUsername(bucket, alice);
  for (const selector of ['latest', 'lkg', 'front', '2026-11-10']) assert.deepEqual(await resolveAddress(bucket, 'veigapunk', selector), unclaimed, selector);
  await bucket.put('usernames/stale.json', JSON.stringify({ v: 1, user: alice.userKey }));
  assert.deepEqual(await resolveAddress(bucket, 'stale', 'latest'), unclaimed, 'a claim the record does not name');
});

// --- routes -----------------------------------------------------------------------

test('the three address forms serve the page with the asked-for address, and the sheet by .md or Accept', async () => {
  const bucket = memoryBucket();
  await claimUsername(bucket, alice, 'veigapunk');
  await publish(bucket, alice, 1);
  await publish(bucket, alice, 2);
  await setUserPins(bucket, alice, { lkg: id(1) });
  for (const [path, served] of [['/veigapunk', id(2)], ['/veigapunk/latest', id(2)], ['/veigapunk/lkg', id(1)], ['/veigapunk/2026-11-10', id(2)]]) {
    const { response } = await open(bucket, path);
    assert.equal(response.status, 200, path);
    assert.equal(response.headers.get('content-type'), 'text/html; charset=utf-8');
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
    assert.equal(response.headers.get('x-robots-tag'), 'noindex, nofollow');
    assert.equal(response.headers.get('vary'), 'Accept');
    assert.match(response.headers.get('x-snapshot-expires'), /^\d{4}-/);
    assert.ok(response.headers.get('content-security-policy'));
    const document = new JSDOM(await response.text()).window.document;
    const main = document.querySelector('#xsnapshot-app');
    assert.equal(main.getAttribute('data-share-id'), served, path);
    assert.equal(main.getAttribute('data-share-path'), path);
    assert.equal(document.querySelector('.snapshot-access a[type="text/markdown"]').getAttribute('href'), `${path}.md`);
    assert.match(document.querySelector('.snapshot-sheet').textContent, new RegExp(`Interactive page: ${origin}${path}\\n`));
    assert.match(document.querySelector('.snapshot-sheet').textContent, new RegExp(`listed in the full sheet at ${origin}${path}\\.md`));

    const sheet = await open(bucket, `${path}.md`);
    assert.equal(sheet.response.status, 200);
    assert.equal(sheet.response.headers.get('content-type'), 'text/markdown; charset=utf-8');
    assert.equal(sheet.response.headers.get('vary'), null);
    assert.equal(sheet.response.headers.get('cache-control'), 'private, no-store');
    const body = await sheet.response.text();
    assert.match(body, new RegExp(`- This sheet: ${origin}${path}\\.md\\n`));
    assert.match(body, new RegExp(`- Unlisted link to this exact snapshot: ${origin}/s/${served}\\n`));

    const negotiated = await open(bucket, path, { accept: 'text/markdown' });
    assert.equal(negotiated.response.headers.get('content-type'), 'text/markdown; charset=utf-8');
    assert.equal(negotiated.response.headers.get('vary'), 'Accept');
    const curl = await open(bucket, path, { accept: '*/*' });
    assert.match(await curl.response.text(), /^# xsnapshot of /);

    const head = await open(bucket, path, { method: 'HEAD' });
    assert.equal(head.response.status, 200); assert.equal(await head.response.text(), '');
  }
});

test('the sheet links only a username address or /s/<id>; any other path falls back to /s/<id>', () => {
  const sheetFor = path => renderSheet(fixture, { id: id(7), origin, path });
  assert.match(sheetFor('/veigapunk/lkg'), new RegExp(`- This sheet: ${origin}/veigapunk/lkg\\.md\\n`));
  for (const path of ['/s/../api', '//evil.test/x', 'https://evil.test/a', '/VeigaPunk/latest', '/veigapunk/whatever', '/a', '/veigapunk/latest/extra', '/veigapunk/2026-11-10.md', '', undefined]) {
    const sheet = sheetFor(path);
    assert.match(sheet, new RegExp(`- Interactive page: ${origin}/s/${id(7)}\\n`), String(path));
    assert.doesNotMatch(sheet, /Unlisted link to this exact snapshot/, String(path));
  }
});

test('/s/<id> keeps its own address and unlisted wording', async () => {
  const bucket = memoryBucket();
  await publish(bucket, alice, 1);
  const response = await shareGet({ env: { SNAPSHOTS: bucket, ASSETS: assets }, params: { id: id(1) }, request: new Request(`${origin}/s/${id(1)}`, { headers: { accept: 'text/html' } }) });
  const document = new JSDOM(await response.text()).window.document;
  assert.equal(document.querySelector('#xsnapshot-app').getAttribute('data-share-path'), `/s/${id(1)}`);
  assert.equal(document.querySelector('.snapshot-access a[type="text/markdown"]').getAttribute('href'), `/s/${id(1)}.md`);
  assert.doesNotMatch(document.querySelector('.snapshot-sheet').textContent, /Unlisted link to this exact snapshot/);
});

test('a claimed name with nothing to show answers the designed 404; unknown, removed and malformed addresses fall through', async () => {
  const bucket = memoryBucket();
  await claimUsername(bucket, bob, 'empty');
  await claimUsername(bucket, alice, 'veigapunk');
  await publish(bucket, alice, 1);
  for (const path of ['/empty', '/empty/lkg', '/veigapunk/2026-01-01']) {
    const { response, calls } = await open(bucket, path);
    assert.equal(calls.next, 0, path);
    assert.equal(response.status, 404, path);
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
    assert.match(await response.text(), /<html/i, path);
    const sheet = await open(bucket, `${path}.md`);
    assert.equal(sheet.response.status, 404);
    assert.equal(sheet.response.headers.get('content-type'), 'text/plain; charset=utf-8');
  }
  for (const [path, method] of [['/nobody', 'GET'], ['/nobody.md', 'GET'], ['/nobody/latest', 'GET'], ['/nobody/latest', 'HEAD'], ['/nobody', 'POST'], ['/veigapunk/whatever', 'GET'], ['/veigapunk/2026-02-30', 'GET']]) {
    const { response, calls } = await open(bucket, path, { method });
    assert.equal(calls.next, 1, `${method} ${path}`);
    assert.equal(response.status, 299, `${method} ${path}`);
  }
  await removeUsername(bucket, alice);
  for (const path of ['/veigapunk', '/veigapunk.md', '/veigapunk/latest', '/veigapunk/lkg.md', '/veigapunk/2026-11-10']) {
    const { response, calls } = await open(bucket, path);
    assert.equal(calls.next, 1, path);
    assert.equal(response.status, 299, path);
  }
  const share = await shareGet({ env: { SNAPSHOTS: bucket, ASSETS: assets }, params: { id: id(1) }, request: new Request(`${origin}/s/${id(1)}`, { headers: { accept: '*/*' } }) });
  assert.equal(share.status, 200, 'the /s/ link keeps working');
});

test('reserved and non-name segments fall through without reading storage; other methods on a claimed name are refused', async () => {
  const bucket = { get: async () => { throw new Error('storage must not be read'); } };
  for (const path of ['/assets/base.css', '/fixtures/sample-snapshot.json', '/account', '/api/nope', '/favicon.ico', '/s/', '/latest', '/lkg/latest', '/veigapunk.md/latest', '/veigapunk/whatever']) {
    const { response, calls } = await open(bucket, path);
    assert.equal(calls.next, 1, path);
    assert.equal(response.status, 299, path);
  }
  const claimed = memoryBucket();
  await claimUsername(claimed, alice, 'veigapunk');
  const { response, calls } = await open(claimed, '/veigapunk/latest', { method: 'POST' });
  assert.equal(calls.next, 0);
  assert.equal(response.status, 405);
  assert.equal(response.headers.get('allow'), 'GET, HEAD');
});
