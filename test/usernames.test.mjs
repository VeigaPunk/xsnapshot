import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { calendarDay, captureDay, checkUsername, RESERVED_USERNAMES, suggestUsername, USERNAME_SHAPE } from '../public/assets/username.js';
import { claimHolder, claimUsername, heldUsername, releaseUsername, removeUsername } from '../functions/_lib/usernames.js';
import { addUserSnapshot, readUserRecord, removeUserSnapshot, setUserPins, userRecordKey } from '../functions/_lib/users.js';
import { onRequestPut as putUsername, onRequestDelete as deleteUsername, onRequest as usernameOther } from '../functions/api/me/username.js';
import { onRequestPut as putPins } from '../functions/api/me/pins.js';
import { onRequestGet as getMe, onRequestDelete as deleteMe } from '../functions/api/me.js';
import { sessionSetCookie } from '../functions/_lib/session.js';
import { memoryBucket } from '../test-support/memory-r2.mjs';

const origin = 'https://example.test';
const secret = 'test-only-session-secret-0123456789abcdef';
const alice = { userKey: 'a'.repeat(64), provider: 'github', label: '@VeigaPunk' };
const bob = { userKey: 'b'.repeat(64), provider: 'github', label: '@bob' };
const env = bucket => ({ SNAPSHOTS: bucket, SESSION_SECRET: secret, GITHUB_CLIENT_ID: 'fake-id', GITHUB_CLIENT_SECRET: 'fake-secret' });
const id = number => number.toString(16).padStart(32, '0');
const entry = (number, extra = {}) => ({
  id: id(number), published_at: new Date(Date.UTC(2026, 10, number)).toISOString(),
  expires_at: '2099-01-01T00:00:00.000Z', snapshot_id: '2026-11-10', host: `host-${number}`, ...extra,
});

async function request(bucket, identity, path, { method = 'GET', body, headers = {} } = {}) {
  const cookie = identity ? (await sessionSetCookie(new Request(origin), env(bucket), identity)).split(';')[0] : '';
  const init = { method, headers: { cookie, origin, ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers } };
  if (body !== undefined) init.body = typeof body === 'string' ? body : JSON.stringify(body);
  return { env: env(bucket), request: new Request(`${origin}${path}`, init) };
}

// --- name rules --------------------------------------------------------------

test('a username is 2-30 lower-case letters, digits and single inner hyphens; input is compared lower-case', () => {
  for (const good of ['ab', 'veigapunk', 'a-b', 'a1-b2-c3', '9z', 'x'.repeat(30), '2026-11-10']) assert.deepEqual(checkUsername(good), { name: good }, good);
  assert.deepEqual(checkUsername('  VeigaPunk '), { name: 'veigapunk' });
  for (const bad of ['', 'a', 'x'.repeat(31), '-ab', 'ab-', 'a--b', 'a_b', 'a.b', 'a b', 'é1', 'ab/', '@ab', null, 7, undefined]) {
    assert.deepEqual(checkUsername(bad), { error: 'invalid_username' }, String(bad));
  }
  for (const word of ['latest', 'lkg', 'admin', 'account', 'api', 'me', 'privacy', 'Assets']) assert.deepEqual(checkUsername(word), { error: 'reserved_username' }, word);
  assert.equal(USERNAME_SHAPE.test('Ab'), false);
});

test('the provider label prefills only a valid, unreserved name', () => {
  assert.equal(suggestUsername('@VeigaPunk'), 'veigapunk');
  assert.equal(suggestUsername('Fake Kimi User'), '');
  assert.equal(suggestUsername('@admin'), '');
  assert.equal(suggestUsername('someone@example.com'), '');
  assert.equal(suggestUsername(undefined), '');
});

test('capture day is snapshot_id when it is a real date, else the date part of captured_at', () => {
  assert.equal(calendarDay('2026-02-29'), '');
  assert.equal(calendarDay('2028-02-29'), '2028-02-29');
  assert.equal(captureDay({ snapshot_id: '2026-11-10', captured_at: '2026-11-11T01:00:00Z' }), '2026-11-10');
  assert.equal(captureDay({ snapshot_id: 'manual', captured_at: '2026-11-09T23:30:00-03:00' }), '2026-11-09');
  assert.equal(captureDay({ snapshot_id: '2026-13-01', captured_at: 'yesterday' }), '');
});

// The reserved list is checked against the tree, so a new route cannot be forgotten.
function topLevelNames() {
  const names = new Set();
  for (const directory of ['public', 'functions']) {
    for (const item of readdirSync(new URL(`../${directory}/`, import.meta.url))) {
      if (item.startsWith('[')) continue; // dynamic segments are the username routes themselves
      const bare = item.replace(/^_+/, '').toLowerCase();
      for (const candidate of [item.toLowerCase(), bare, bare.replace(/\.[^.]+$/, ''), bare.split('.')[0]]) names.add(candidate);
    }
  }
  return [...names];
}

test('every top-level path and file in public/ and functions/ is reserved when it could be a name', () => {
  const candidates = topLevelNames().filter(name => USERNAME_SHAPE.test(name));
  assert.ok(candidates.includes('account') && candidates.includes('api') && candidates.includes('assets'));
  for (const name of candidates) assert.equal(RESERVED_USERNAMES.has(name), true, `${name} must be reserved`);
  for (const word of ['latest', 'lkg', 'tools', 'cdn-cgi', 'well-known', 'functions', 'public', 'admin', 'root', 'support', 'help', 'about', 'login', 'signin', 'signup', 'settings', 'www', 'mail', 'security', 'abuse', 'xsnapshot', 'xsnap', 'null', 'undefined', 'me', 'you', 'new', 'u', 'user', 'users', 'snapshot', 'snapshots', 'static', 'docs', 'blog', 'status', 'terms', 'privacy', 'legal']) {
    assert.equal(RESERVED_USERNAMES.has(word), true, word);
  }
});

test('_routes.json keeps every static top-level entry out of Functions and stays within Pages limits', () => {
  const routes = JSON.parse(readFileSync(new URL('../public/_routes.json', import.meta.url), 'utf8'));
  assert.equal(routes.version, 1);
  assert.deepEqual(routes.include, ['/*']);
  assert.ok(routes.include.length + routes.exclude.length <= 100);
  for (const rule of [...routes.include, ...routes.exclude]) assert.ok(rule.startsWith('/') && rule.length <= 100, rule);
  for (const rule of routes.exclude.filter(rule => rule.endsWith('/*'))) {
    assert.equal(routes.exclude.some(other => other !== rule && other.startsWith(rule.slice(0, -1))), false, `${rule} overlaps`);
  }
  for (const directory of ['/assets/*', '/fixtures/*', '/tools/*']) assert.ok(routes.exclude.includes(directory), directory);
  assert.ok(routes.exclude.includes('/'));
  for (const item of readdirSync(new URL('../public/', import.meta.url), { withFileTypes: true })) {
    if (['_headers', '_routes.json'].includes(item.name)) continue;
    if (item.isDirectory()) { assert.ok(routes.exclude.includes(`/${item.name}/*`), item.name); continue; }
    assert.ok(routes.exclude.includes(`/${item.name}`), item.name);
    if (item.name.endsWith('.html') && item.name !== 'index.html') assert.ok(routes.exclude.includes(`/${item.name.slice(0, -5)}`), item.name);
  }
});

// --- claim, change, remove ---------------------------------------------------

test('claiming creates the claim object and names it in the record; the same name for another account is taken', async () => {
  const bucket = memoryBucket();
  assert.deepEqual(await claimUsername(bucket, alice, 'VeigaPunk'), { username: 'veigapunk' });
  assert.equal(await claimHolder(bucket, 'veigapunk'), alice.userKey);
  const record = (await readUserRecord(bucket, alice.userKey)).record;
  assert.equal(record.username, 'veigapunk');
  assert.equal(record.provider, 'github');
  assert.equal(JSON.parse(bucket.objects.get(userRecordKey(alice.userKey)).text).username, 'veigapunk');
  assert.deepEqual(await claimUsername(bucket, bob, 'veigapunk'), { error: 'username_taken' });
  assert.equal((await readUserRecord(bucket, bob.userKey)), null);
  assert.deepEqual(await claimUsername(bucket, alice, 'veigapunk'), { username: 'veigapunk' }, 'claiming your own name again is a no-op');
  assert.deepEqual(await claimUsername(bucket, bob, 'lkg'), { error: 'reserved_username' });
  assert.deepEqual(await claimUsername(bucket, bob, 'no way'), { error: 'invalid_username' });
  assert.equal([...bucket.objects.keys()].filter(key => key.startsWith('usernames/')).length, 1);
});

test('two accounts racing for one name: exactly one holds it', async () => {
  for (let round = 0; round < 20; round += 1) {
    const bucket = memoryBucket();
    const results = await Promise.all([claimUsername(bucket, alice, 'same'), claimUsername(bucket, bob, 'same')]);
    assert.equal(results.filter(result => result.username === 'same').length, 1);
    assert.equal(results.filter(result => result.error === 'username_taken').length, 1);
    const holder = await claimHolder(bucket, 'same');
    const named = [];
    for (const who of [alice, bob]) if ((await readUserRecord(bucket, who.userKey))?.record.username === 'same') named.push(who.userKey);
    assert.deepEqual(named, [holder]);
  }
});

const tombstone = bucket => name => JSON.parse(bucket.objects.get(`usernames/${name}.json`).text).user === null;

test('changing claims the new name first, then releases the old one with a tombstone', async () => {
  const bucket = memoryBucket();
  await claimUsername(bucket, alice, 'first');
  assert.deepEqual(await claimUsername(bucket, alice, 'second'), { username: 'second' });
  assert.equal(await claimHolder(bucket, 'first'), null);
  assert.equal(tombstone(bucket)('first'), true, 'released by a tombstone, never an unconditional delete');
  assert.equal(await claimHolder(bucket, 'second'), alice.userKey);
  assert.equal((await readUserRecord(bucket, alice.userKey)).record.username, 'second');
  assert.deepEqual(await claimUsername(bucket, bob, 'first'), { username: 'first' }, 'the old name is free again, over its tombstone');
  assert.deepEqual([...bucket.objects.keys()].filter(key => key.startsWith('username-claims/')).sort(),
    [`username-claims/${alice.userKey}/second`, `username-claims/${bob.userKey}/first`]);
});

test('a failed record write undoes its claim: the name is free for everyone', async () => {
  const bucket = memoryBucket();
  const put = bucket.put;
  bucket.put = async (key, ...rest) => (key.startsWith('users/') ? null : put.call(bucket, key, ...rest));
  await assert.rejects(claimUsername(bucket, alice, 'stuck'));
  bucket.put = put;
  assert.equal(await claimHolder(bucket, 'stuck'), null);
  assert.equal(await readUserRecord(bucket, alice.userKey), null, 'no record names it');
  assert.deepEqual(await claimUsername(bucket, bob, 'stuck'), { username: 'stuck' });
});

test('forty concurrent claims by one account leave at most one name held, and every other name claimable', async () => {
  const bucket = memoryBucket();
  const names = Array.from({ length: 40 }, (_, index) => `squat-${index}`);
  const results = await Promise.allSettled(names.map(name => claimUsername(bucket, alice, name)));
  assert.ok(results.some(result => result.status === 'rejected'), 'record contention made some claims fail');
  const held = [];
  for (const name of names) if (await claimHolder(bucket, name) === alice.userKey) held.push(name);
  assert.ok(held.length <= 1, `held: ${held.join(', ')}`);
  const named = (await readUserRecord(bucket, alice.userKey))?.record.username ?? null;
  assert.deepEqual(held, named ? [named] : []);
  for (const name of names.filter(name => name !== named)) assert.deepEqual(await claimUsername(bucket, bob, name), { username: name }, name);
});

test('a stale release cannot take a name another account claimed since (reviewer F2, steps 1-5)', async () => {
  const bucket = memoryBucket();
  const carol = { userKey: 'c'.repeat(64), provider: 'github' };
  await claimUsername(bucket, alice, 'xx');
  const put = bucket.put;
  let paused, resume;
  const reached = new Promise(done => { paused = done; });
  bucket.put = async (key, text, options) => {
    if (key === 'usernames/xx.json' && JSON.parse(text).user === null && !resume) {
      await new Promise(done => { resume = done; paused(); });
    }
    return put.call(bucket, key, text, options);
  };
  const stale = claimUsername(bucket, alice, 'yy'); // 1. its release of xx stalls before the write
  await reached;
  const paused1 = bucket.put; bucket.put = put;
  await claimUsername(bucket, alice, 'xx'); // 2. A takes xx back,
  await claimUsername(bucket, alice, 'zz'); //    then moves on, freeing xx for real
  assert.deepEqual(await claimUsername(bucket, bob, 'xx'), { username: 'xx' }); // 3.
  bucket.put = paused1;
  resume(); // 4. the stale release lands
  await stale;
  bucket.put = put;
  assert.equal(await claimHolder(bucket, 'xx'), bob.userKey, 'B still holds xx');
  assert.equal(await heldUsername(bucket, bob.userKey, (await readUserRecord(bucket, bob.userKey)).record), 'xx');
  assert.deepEqual(await claimUsername(bucket, carol, 'xx'), { error: 'username_taken' }); // 5.
});

test('a stale release cannot take back a name its own account claimed again meanwhile', async () => {
  const bucket = memoryBucket();
  await claimUsername(bucket, alice, 'xx');
  const put = bucket.put;
  let paused, resume;
  const reached = new Promise(done => { paused = done; });
  bucket.put = async (key, text, options) => {
    if (key === 'usernames/xx.json' && JSON.parse(text).user === null && !resume) await new Promise(done => { resume = done; paused(); });
    return put.call(bucket, key, text, options);
  };
  const stale = claimUsername(bucket, alice, 'yy'); // its release of xx stalls after its checks
  await reached;
  const pausing = bucket.put; bucket.put = put;
  assert.deepEqual(await claimUsername(bucket, alice, 'xx'), { username: 'xx' }); // another tab takes xx back
  bucket.put = pausing;
  resume();
  await stale;
  bucket.put = put;
  assert.equal(await claimHolder(bucket, 'xx'), alice.userKey);
  assert.equal(await heldUsername(bucket, alice.userKey, (await readUserRecord(bucket, alice.userKey)).record), 'xx');
});

test('a release that fails keeps the old claim for the same account only', async () => {
  const bucket = memoryBucket();
  await claimUsername(bucket, alice, 'old');
  const put = bucket.put;
  bucket.put = async (key, text, options) => (key === 'usernames/old.json' ? Promise.reject(new Error('storage down')) : put.call(bucket, key, text, options));
  assert.deepEqual(await claimUsername(bucket, alice, 'fresh'), { username: 'fresh' });
  bucket.put = put;
  assert.equal(await claimHolder(bucket, 'old'), alice.userKey);
  assert.equal(await heldUsername(bucket, alice.userKey, (await readUserRecord(bucket, alice.userKey)).record), 'fresh');
  assert.deepEqual(await claimUsername(bucket, bob, 'old'), { error: 'username_taken' });
  assert.deepEqual(await claimUsername(bucket, alice, 'old'), { username: 'old' });
});

test('release never deletes a claim held by another account or still named by the record', async () => {
  const bucket = memoryBucket();
  await claimUsername(bucket, bob, 'bobs');
  assert.equal(await releaseUsername(bucket, alice.userKey, 'bobs'), false);
  assert.equal(await claimHolder(bucket, 'bobs'), bob.userKey);
  assert.equal(await releaseUsername(bucket, bob.userKey, 'bobs'), false, 'still named by the record');
  assert.equal(await claimHolder(bucket, 'bobs'), bob.userKey);
});

test('a record naming a claim it does not hold reports no username', async () => {
  const bucket = memoryBucket();
  await claimUsername(bucket, alice, 'shared');
  await bucket.put('usernames/shared.json', JSON.stringify({ v: 1, user: bob.userKey }));
  assert.equal(await heldUsername(bucket, alice.userKey, (await readUserRecord(bucket, alice.userKey)).record), null);
});

test('a removal whose record write fails keeps the name held, so nobody else can take it', async () => {
  const bucket = memoryBucket();
  await claimUsername(bucket, alice, 'kept');
  const put = bucket.put;
  bucket.put = async (key, ...rest) => (key.startsWith('users/') ? null : put.call(bucket, key, ...rest));
  await assert.rejects(removeUsername(bucket, alice));
  bucket.put = put;
  assert.equal(await claimHolder(bucket, 'kept'), alice.userKey);
  assert.equal((await readUserRecord(bucket, alice.userKey)).record.username, 'kept');
  assert.deepEqual(await claimUsername(bucket, bob, 'kept'), { error: 'username_taken' });
});

test('removing clears the record first, then frees the name', async () => {
  const bucket = memoryBucket();
  await addUserSnapshot(bucket, alice, entry(1));
  await claimUsername(bucket, alice, 'gone');
  assert.deepEqual(await removeUsername(bucket, alice), { removed: 'gone' });
  assert.equal((await readUserRecord(bucket, alice.userKey)).record.username, null);
  assert.equal((await readUserRecord(bucket, alice.userKey)).record.snapshots.length, 1);
  assert.equal(tombstone(bucket)('gone'), true);
  assert.deepEqual(await removeUsername(bucket, alice), { removed: null });
});

// --- pointers ----------------------------------------------------------------

test('pointers name listed snapshots only, survive rotation and are cleared by deletion', async () => {
  const bucket = memoryBucket();
  for (let number = 1; number <= 10; number += 1) await addUserSnapshot(bucket, alice, entry(number));
  assert.deepEqual(await setUserPins(bucket, alice, { lkg: id(99) }).then(result => result.error), 'snapshot_not_listed');
  await setUserPins(bucket, alice, { lkg: id(1), front: id(2) });
  assert.deepEqual((await readUserRecord(bucket, alice.userKey)).record.pins, { lkg: id(1), front: id(2) });
  const eleventh = await addUserSnapshot(bucket, alice, entry(11));
  assert.deepEqual(eleventh.rotated.map(item => item.id), [id(3)], 'the oldest without a pointer goes');
  const twelfth = await addUserSnapshot(bucket, alice, entry(12));
  assert.deepEqual(twelfth.rotated.map(item => item.id), [id(4)]);
  await removeUserSnapshot(bucket, alice.userKey, id(1));
  assert.equal(JSON.parse(bucket.objects.get(userRecordKey(alice.userKey)).text).pins.lkg, null, 'the stored record drops the pointer too');
  assert.deepEqual((await readUserRecord(bucket, alice.userKey)).record.pins, { lkg: null, front: id(2) });
  await setUserPins(bucket, alice, { front: null });
  assert.deepEqual((await readUserRecord(bucket, alice.userKey)).record.pins, { lkg: null, front: null });
  assert.equal('pins' in JSON.parse(bucket.objects.get(userRecordKey(alice.userKey)).text), false);
});

test('an expired pointed snapshot is dropped with its pointer', async () => {
  const bucket = memoryBucket();
  await addUserSnapshot(bucket, alice, entry(1, { expires_at: '2026-12-01T00:00:00.000Z' }), { now: new Date('2026-11-20T00:00:00Z') });
  await addUserSnapshot(bucket, alice, entry(2), { now: new Date('2026-11-20T00:00:00Z') });
  await setUserPins(bucket, alice, { lkg: id(1) }, { now: new Date('2026-11-20T00:00:00Z') });
  const later = (await readUserRecord(bucket, alice.userKey, { now: new Date('2026-12-02T00:00:00Z') })).record;
  assert.deepEqual(later.pins, { lkg: null, front: null });
});

// --- API ---------------------------------------------------------------------

test('PUT /api/me/username needs this exact origin, a session and JSON; refusals have stable codes', async () => {
  const bucket = memoryBucket();
  const refused = async (ctx, status, error) => { const response = await putUsername(ctx); assert.equal(response.status, status); assert.equal((await response.json()).error, error); };
  await refused(await request(bucket, alice, '/api/me/username', { method: 'PUT', body: { username: 'x1' }, headers: { origin: 'https://attacker.invalid' } }), 403, 'origin_not_allowed');
  const noOrigin = await request(bucket, alice, '/api/me/username', { method: 'PUT', body: { username: 'x1' } });
  noOrigin.request.headers.delete('origin');
  await refused(noOrigin, 403, 'origin_not_allowed');
  await refused(await request(bucket, null, '/api/me/username', { method: 'PUT', body: { username: 'x1' } }), 401, 'unauthorized');
  await refused(await request(bucket, alice, '/api/me/username', { method: 'PUT', body: 'not json' }), 400, 'invalid_json');
  await refused(await request(bucket, alice, '/api/me/username', { method: 'PUT', body: { username: 'x'.repeat(2000) } }), 413, 'too_large');
  await refused(await request(bucket, alice, '/api/me/username', { method: 'PUT', body: { username: 'x1' }, headers: { 'content-type': 'text/plain' } }), 415, 'unsupported_media_type');
  await refused(await request(bucket, alice, '/api/me/username', { method: 'PUT', body: { username: 'A B' } }), 400, 'invalid_username');
  await refused(await request(bucket, alice, '/api/me/username', { method: 'PUT', body: { username: 'latest' } }), 400, 'reserved_username');
  assert.equal(bucket.objects.size, 0, 'no refusal writes anything');
  const ok = await putUsername(await request(bucket, alice, '/api/me/username', { method: 'PUT', body: { username: 'VeigaPunk' } }));
  assert.equal(ok.status, 200); assert.deepEqual(await ok.json(), { username: 'veigapunk' });
  assert.equal(ok.headers.get('cache-control'), 'no-store');
  await refused(await request(bucket, bob, '/api/me/username', { method: 'PUT', body: { username: 'veigapunk' } }), 409, 'username_taken');
  assert.equal((await usernameOther()).status, 405);
});

test('an oversized body is refused from its Content-Length before reading, and an unsized one is never read whole', async () => {
  const bucket = memoryBucket();
  const declared = await request(bucket, alice, '/api/me/username', { method: 'PUT', body: { username: 'x1' }, headers: { 'content-length': '5000' } });
  if (declared.request.headers.get('content-length') === '5000') {
    const response = await putUsername(declared);
    assert.equal(response.status, 413);
    assert.equal(declared.request.bodyUsed, false, 'nothing was read');
  }
  let pulls = 0;
  const endless = new ReadableStream({ pull(controller) { pulls += 1; controller.enqueue(new Uint8Array(256).fill(32)); } });
  const ctx = await request(bucket, alice, '/api/me/username', { method: 'PUT' });
  const unsized = { env: ctx.env, request: new Request(ctx.request.url, { method: 'PUT', duplex: 'half', body: endless, headers: { cookie: ctx.request.headers.get('cookie'), origin, 'content-type': 'application/json' } }) };
  assert.equal(unsized.request.headers.get('content-length'), null);
  const response = await putUsername(unsized);
  assert.equal(response.status, 413);
  assert.ok(pulls < 16, `read ${pulls} chunks of an endless body`);
});

test('GET /api/me reports the held username, pointers and each capture date', async () => {
  const bucket = memoryBucket();
  await addUserSnapshot(bucket, alice, entry(1, { snapshot_id: 'manual', captured_at: '2026-11-09T22:00:00-03:00' }));
  await addUserSnapshot(bucket, alice, entry(2));
  let body = await (await getMe(await request(bucket, alice, '/api/me'))).json();
  assert.equal(body.username, null);
  assert.deepEqual(body.pins, { lkg: null, front: null });
  assert.deepEqual(body.snapshots.map(item => item.capture_date), ['2026-11-10', '2026-11-09']);
  await claimUsername(bucket, alice, 'veigapunk');
  await setUserPins(bucket, alice, { lkg: id(1) });
  body = await (await getMe(await request(bucket, alice, '/api/me'))).json();
  assert.equal(body.username, 'veigapunk');
  assert.deepEqual(body.pins, { lkg: id(1), front: null });
});

test('DELETE /api/me/username frees the name; PUT /api/me/pins checks the list', async () => {
  const bucket = memoryBucket();
  await addUserSnapshot(bucket, alice, entry(1));
  await claimUsername(bucket, alice, 'veigapunk');
  const pinned = await putPins(await request(bucket, alice, '/api/me/pins', { method: 'PUT', body: { lkg: id(1) } }));
  assert.equal(pinned.status, 200); assert.deepEqual(await pinned.json(), { pins: { lkg: id(1), front: null } });
  for (const [body, status, error] of [[{ lkg: id(5) }, 409, 'snapshot_not_listed'], [{ other: id(1) }, 400, 'invalid_pins'], [{}, 400, 'invalid_pins'], [{ front: 'nope' }, 400, 'invalid_pins']]) {
    const response = await putPins(await request(bucket, alice, '/api/me/pins', { method: 'PUT', body }));
    assert.equal(response.status, status); assert.equal((await response.json()).error, error);
  }
  const foreign = await putPins(await request(bucket, alice, '/api/me/pins', { method: 'PUT', body: { lkg: null }, headers: { origin: 'https://attacker.invalid' } }));
  assert.equal(foreign.status, 403);
  const removed = await deleteUsername(await request(bucket, alice, '/api/me/username', { method: 'DELETE' }));
  assert.equal(removed.status, 200); assert.deepEqual(await removed.json(), { username: null, removed: 'veigapunk' });
  assert.equal(await claimHolder(bucket, 'veigapunk'), null);
});

test('deleting the account releases its username', async () => {
  const bucket = memoryBucket();
  await addUserSnapshot(bucket, alice, entry(1));
  await claimUsername(bucket, alice, 'veigapunk');
  const response = await deleteMe(await request(bucket, alice, '/api/me', { method: 'DELETE' }));
  assert.equal(response.status, 200);
  assert.equal(await claimHolder(bucket, 'veigapunk'), null);
  assert.deepEqual(await claimUsername(bucket, bob, 'veigapunk'), { username: 'veigapunk' });
});

test('deleting the account frees every claim it holds, also when no record names them or none exists', async () => {
  const bucket = memoryBucket();
  // Claims whose undo also failed: held by alice, named by no record, and no record at all.
  const put = bucket.put;
  bucket.put = async (key, text, options) => (key.startsWith('users/') || (key.startsWith('usernames/') && JSON.parse(text).user === null) ? null : put.call(bucket, key, text, options));
  for (const name of ['orphan-1', 'orphan-2', 'orphan-3']) await assert.rejects(claimUsername(bucket, alice, name));
  bucket.put = put;
  for (const name of ['orphan-1', 'orphan-2', 'orphan-3']) assert.equal(await claimHolder(bucket, name), alice.userKey);
  assert.equal(await readUserRecord(bucket, alice.userKey), null);
  const response = await deleteMe(await request(bucket, alice, '/api/me', { method: 'DELETE' }));
  assert.equal(response.status, 200);
  for (const name of ['orphan-1', 'orphan-2', 'orphan-3']) assert.deepEqual(await claimUsername(bucket, bob, name), { username: name }, name);
  assert.equal([...bucket.objects.keys()].some(key => key.startsWith(`username-claims/${alice.userKey}/`)), false);
});

test('deleting an account with a record frees its current name and any orphan beside it', async () => {
  const bucket = memoryBucket();
  await addUserSnapshot(bucket, alice, entry(1));
  await claimUsername(bucket, alice, 'current');
  await bucket.put('usernames/orphan.json', JSON.stringify({ v: 1, user: alice.userKey }));
  await bucket.put(`username-claims/${alice.userKey}/orphan`, '');
  assert.equal((await deleteMe(await request(bucket, alice, '/api/me', { method: 'DELETE' }))).status, 200);
  assert.equal(await claimHolder(bucket, 'current'), null);
  assert.equal(await claimHolder(bucket, 'orphan'), null);
});

test('Origin: null is refused on every username and pointer mutation', async () => {
  const bucket = memoryBucket();
  await addUserSnapshot(bucket, alice, entry(1));
  for (const [handler, path, method, body] of [[putUsername, '/api/me/username', 'PUT', { username: 'x1' }], [deleteUsername, '/api/me/username', 'DELETE', undefined], [putPins, '/api/me/pins', 'PUT', { lkg: id(1) }]]) {
    const response = await handler(await request(bucket, alice, path, { method, body, headers: { origin: 'null' } }));
    assert.equal(response.status, 403, `${method} ${path}`);
    assert.equal((await response.json()).error, 'origin_not_allowed');
  }
  assert.equal(await claimHolder(bucket, 'x1'), null);
  assert.deepEqual((await readUserRecord(bucket, alice.userKey)).record.pins, { lkg: null, front: null });
});

test('account deletion that loses its conditional write keeps the username', async () => {
  const bucket = memoryBucket();
  await addUserSnapshot(bucket, alice, entry(1));
  await claimUsername(bucket, alice, 'veigapunk');
  const put = bucket.put;
  bucket.put = async (key, text, options) => (key.startsWith('users/') && options?.onlyIf?.etagMatches ? null : put.call(bucket, key, text, options));
  const response = await deleteMe(await request(bucket, alice, '/api/me', { method: 'DELETE' }));
  bucket.put = put;
  assert.equal(response.status, 503);
  assert.equal(await claimHolder(bucket, 'veigapunk'), alice.userKey);
  assert.equal((await readUserRecord(bucket, alice.userKey)).record.username, 'veigapunk');
});
