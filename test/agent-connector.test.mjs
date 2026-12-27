import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { onRequest as mcpRoute } from '../functions/api/mcp.js';
import { onRequest as readRoute } from '../functions/api/read/[tool].js';
import { onRequest as openapiRoute } from '../functions/api/openapi.json.js';
import { createGrant } from '../functions/_lib/agent-grants.js';
import { inputSchema, paginate, parseReference, PUBLIC_TOOLS, SECTIONS, splitSections, TOOLS } from '../functions/_lib/agent-tools.js';
import { claimUsername } from '../functions/_lib/usernames.js';
import { sealAs } from '../functions/_lib/session.js';
import { addUserSnapshot, readUserRecord, setUserPins } from '../functions/_lib/users.js';
import { putSnapshot, removeSnapshot } from '../functions/_lib/store.js';
import { memoryBucket } from '../test-support/memory-r2.mjs';
import { renderSheet } from '../public/assets/agent-sheet.js';

const fixture = JSON.parse(readFileSync(new URL('../public/fixtures/sample-snapshot.json', import.meta.url), 'utf8'));
const origin = 'https://example.test';
const alice = { userKey: 'a'.repeat(64), provider: 'github' };
const bob = { userKey: 'b'.repeat(64), provider: 'github' };
const SESSION_SECRET = 'test-only-session-secret-0123456789abcdef';
const EDIT = 'snapshots:read snapshots:edit';
const id = number => number.toString(16).padStart(32, '0');

async function publish(bucket, number, day, change = {}, owner = alice) {
  const data = { ...fixture, snapshot_id: day, captured_at: `${day}T09:00:00-03:00`, ...change };
  const now = new Date(Date.now() - (100 - number) * 3_600_000);
  await putSnapshot(bucket, id(number), JSON.stringify(data), data, `token-${number}`, { owner: owner.userKey, now });
  await addUserSnapshot(bucket, owner, {
    id: id(number), published_at: now.toISOString(), expires_at: new Date(now.getTime() + 180 * 86_400_000).toISOString(),
    snapshot_id: day, host: 'pc', captured_at: data.captured_at,
  });
}

/** alice: 2026-10-01 with older packages, 2026-11-10 newest. */
async function seeded() {
  const bucket = memoryBucket();
  await publish(bucket, 1, '2026-10-01', { packages: { ...fixture.packages, all: ['linux 6.1-1', 'gone 1-1', 'same 2-1'], explicit: ['linux 6.1-1'], foreign: [] } });
  await publish(bucket, 2, '2026-11-10', { packages: { ...fixture.packages, all: ['linux 6.2-1', 'new-tool 1-1', 'same 2-1'], explicit: ['linux 6.2-1'], foreign: ['new-tool 1-1'] } });
  await claimUsername(bucket, alice, 'alice');
  return bucket;
}

async function read(bucket, tool, query = {}) {
  const url = new URL(`/api/read/${tool}`, origin);
  for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value);
  const response = await readRoute({ request: new Request(url), env: { SNAPSHOTS: bucket }, params: { tool } });
  return { status: response.status, headers: response.headers, body: await response.json() };
}

/** An access token of `user`, as the token endpoint seals it after consent. */
async function tokenFor(bucket, user, scope = EDIT) {
  const grant = `${scope === EDIT ? 'e' : 'v'}`.padEnd(22, '0');
  if (!bucket.objects.has(`agent-grants/${user.userKey}/${grant}.json`)) {
    await createGrant(bucket, user.userKey, grant, { client_key: 'k', client_name: 'Test', redirect_host: 'localhost', scope, generation: 1, created_at: Date.now(), rotated_at: Date.now(), expires_at: Date.now() + 86_400_000 });
  }
  return sealAs({ SESSION_SECRET }, 'agent-access', { u: user.userKey, id: grant, exp: Date.now() + 60_000, aud: `${origin}/api/mcp` });
}

async function rpc(bucket, body, { headers = {}, method = 'POST', user = alice, scope } = {}) {
  const request = new Request(`${origin}/api/mcp`, {
    method, headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...(user ? { authorization: `Bearer ${await tokenFor(bucket, user, scope)}` } : {}), ...headers },
    ...(method === 'POST' ? { body: typeof body === 'string' ? body : JSON.stringify(body) } : {}),
  });
  const response = await mcpRoute({ request, env: { SNAPSHOTS: bucket, SESSION_SECRET }, params: {} });
  const text = await response.text();
  return { status: response.status, headers: response.headers, body: text ? JSON.parse(text) : null };
}
const call = (bucket, name, args, options) => rpc(bucket, { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }, options);
const say = async (...args) => {
  const { result } = (await call(...args)).body;
  return `${result.isError ? 'Error: ' : ''}${result.content[0].text}`;
};

// --- references ---------------------------------------------------------------

test('a reference is anything a person may paste, and nothing on another site', () => {
  const cases = [
    ['veigapunk', { name: 'veigapunk', selector: 'front' }], ['@VeigaPunk', { name: 'veigapunk', selector: 'front' }],
    ['veigapunk/latest', { name: 'veigapunk', selector: 'latest' }], ['veigapunk/2026-11-10.md', { name: 'veigapunk', selector: '2026-11-10' }],
    ['https://xsnapshot.app/veigapunk/lkg', { name: 'veigapunk', selector: 'lkg' }], ['xsnapshot.app/veigapunk', { name: 'veigapunk', selector: 'front' }],
    [id(7), { id: id(7) }], [`https://xsnapshot.app/s/${id(7)}.md`, { id: id(7) }], [`${origin}/api/snapshots/${id(7)}`, { id: id(7) }],
  ];
  for (const [value, expected] of cases) assert.deepEqual(parseReference(value, origin), expected, value);
  for (const bad of ['', 'https://evil.test/veigapunk', 'veigapunk/yesterday', 'veigapunk/2026-02-31', 'a/b/c', 'api', '../users/x', 'latest']) {
    assert.throws(() => parseReference(bad, origin), { name: 'Error' }, bad);
  }
  const owner = { username: 'alice' };
  assert.deepEqual(parseReference('', origin, owner), { name: 'alice', selector: 'latest' });
  assert.deepEqual(parseReference('2026-10-01', origin, owner), { name: 'alice', selector: '2026-10-01' });
  assert.deepEqual(parseReference('lkg', origin, { username: null }), { name: null, selector: 'lkg' });
  assert.throws(() => parseReference('bob', origin, owner), { status: 403 });
});

// --- sections and pages ---------------------------------------------------------

test('every heading of the sheet has a section name, and headings inside recorded text are not headings', () => {
  const data = { ...fixture, unknown_key: 1, network: { ...fixture.network, routes: 'one\n## Packages\n```text\ntwo' } };
  const sections = splitSections(renderSheet(data));
  assert.deepEqual(sections.filter(item => item.name === 'other').map(item => item.title), ['Other fields']);
  assert.equal(new Set(sections.map(item => item.name)).size, sections.length);
  for (const item of sections) assert.ok(Object.values(SECTIONS).includes(item.name));
  assert.match(sections.find(item => item.name === 'network').text, /## Packages\n```text\ntwo/);
});

test('pages join to the whole text and each page closes and reopens its fence', () => {
  const lines = Array.from({ length: 50 }, (_, index) => `line ${index}`);
  const text = ['intro', '````text', ...lines, '````', 'end'].join('\n');
  let cursor = null, body = '', pages = 0;
  do {
    const page = paginate(text, cursor, 'tag', 100);
    const fences = page.text.split('\n').filter(line => line.startsWith('````'));
    assert.equal(fences.length % 2, 0);
    body += `${page.text.split('\n').filter(line => !line.startsWith('````')).join('\n')}\n`;
    cursor = page.next;
    pages += 1;
  } while (cursor);
  assert.ok(pages > 3);
  assert.equal(body, ['intro', ...lines, 'end', ''].join('\n'));
  assert.equal(paginate('x'.repeat(250), null, 't', 100).next, 't.100');
  assert.throws(() => paginate(text, 'other.5', 'tag'), { status: 409 });
  assert.throws(() => paginate(text, 'tag.99999', 'tag'), { status: 400 });
  assert.throws(() => paginate(text, 'nonsense', 'tag'), { status: 400 });
});

// --- tools over GET ---------------------------------------------------------------

test('get_overview gives the glance, the sections and a dated source', async () => {
  const { status, headers, body } = await read(await seeded(), 'get_overview', { snapshot: 'alice' });
  assert.equal(status, 200);
  assert.equal(headers.get('access-control-allow-origin'), '*');
  assert.equal(headers.get('cache-control'), 'no-store');
  assert.equal(body.source.url, `${origin}/alice`);
  assert.equal(body.source.permalink, `${origin}/s/${id(2)}`);
  assert.equal(body.source.captured_at, '2026-11-10T09:00:00-03:00');
  assert.match(body.text, /## At a glance/);
  assert.match(body.text, /- packages: Packages/);
});

test('search finds lines with every word, by section, and says that a miss is not proof', async () => {
  const bucket = await seeded();
  const hit = await read(bucket, 'search_snapshot', { snapshot: 'alice', query: 'NEW-tool 1-1', section: 'packages' });
  assert.match(hit.body.text, /^2 matching lines in packages\./);
  assert.match(hit.body.text, /### packages \(2\)\n```text\nnew-tool 1-1/);
  const miss = await read(bucket, 'search_snapshot', { snapshot: 'alice', query: 'no-such-thing' });
  assert.match(miss.body.text, /^0 matching lines\. Not recorded is not proof/);
});

test('check_packages separates installed, explicit, foreign and missing', async () => {
  const { body } = await read(await seeded(), 'check_packages', { snapshot: 'alice', names: 'linux, new-tool same tool' });
  assert.match(body.text, /`linux`: installed, `6\.2-1` \(explicit\)/);
  assert.match(body.text, /`new-tool`: installed, `1-1` \(foreign\)/);
  assert.match(body.text, /`same`: installed, `2-1`\n/);
  assert.match(body.text, /`tool`: not in the package list; similar: `new-tool`/);
  const none = memoryBucket();
  await publish(none, 3, '2026-11-11', { packages: { ...fixture.packages, all: null, explicit: null, foreign: null } });
  assert.equal((await read(none, 'check_packages', { snapshot: id(3), names: 'linux' })).status, 404);
});

test('compare_snapshots and list_snapshots cover the history of a username', async () => {
  const bucket = await seeded();
  await setUserPins(bucket, alice, { lkg: id(1) });
  const list = await read(bucket, 'list_snapshots', { username: 'alice' });
  assert.equal(list.body.text, `- alice/2026-11-10: ${origin}/alice/2026-11-10\n- alice/2026-10-01 (last known good): ${origin}/alice/2026-10-01`);
  assert.doesNotMatch(JSON.stringify(list.body), /[0-9a-f]{32}/);
  const { body } = await read(bucket, 'compare_snapshots', { before: 'alice/lkg', after: 'alice/latest' });
  assert.match(body.text, /Packages \(all\): 1 added, 1 removed, 1 changed, 0 not-comparable, 1 unchanged/);
  assert.match(body.text, /linux 6\.1-1 -> 6\.2-1/);
  assert.equal(body.source.before.permalink, `${origin}/s/${id(1)}`);
  await removeSnapshot(bucket, id(1));
  assert.doesNotMatch((await read(bucket, 'list_snapshots', { username: 'alice' })).body.text, /2026-10-01/);
});

test('mistakes are named, deleted snapshots are gone, and storage failures are not reported as missing', async () => {
  const bucket = await seeded();
  const expect = async (tool, query, status, pattern) => {
    const answer = await read(bucket, tool, query);
    assert.equal(answer.status, status);
    assert.match(answer.body.message, pattern);
  };
  await expect('nope', {}, 404, /Unknown tool/);
  await expect('get_overview', {}, 400, /snapshot is required/);
  await expect('get_overview', { snapshot: 'alice', extra: '1' }, 400, /Unknown parameter extra/);
  await expect('get_overview', { snapshot: 'nobody' }, 404, /not found/);
  await expect('get_overview', { snapshot: 'alice/2026-01-01' }, 404, /not found/);
  await expect('read_section', { snapshot: 'alice', section: 'secrets' }, 400, /must be one of/);
  await expect('list_snapshots', { username: 'nobody' }, 404, /under that username/);
  await expect('list_snapshots', { username: id(1) }, 400, /unlisted link/);
  const broken = { get: async () => { throw new Error('private detail'); } };
  const failed = await read(broken, 'get_overview', { snapshot: id(1) });
  assert.equal(failed.status, 503);
  assert.doesNotMatch(JSON.stringify(failed.body), /private detail/);
});

test('a cursor of an older capture is refused after a newer publication', async () => {
  const bucket = await seeded();
  const large = { packages: { ...fixture.packages, all: Array.from({ length: 3000 }, (_, index) => `package-${index} 1.0-1`) } };
  await publish(bucket, 3, '2026-11-11', large);
  const first = await read(bucket, 'read_section', { snapshot: 'alice', section: 'packages' });
  assert.ok(first.body.next_cursor && first.body.text.length < 21_000);
  const second = await read(bucket, 'read_section', { snapshot: 'alice', section: 'packages', cursor: first.body.next_cursor });
  assert.equal(second.status, 200);
  await publish(bucket, 4, '2026-11-12', large);
  assert.equal((await read(bucket, 'read_section', { snapshot: 'alice', section: 'packages', cursor: first.body.next_cursor })).status, 409);
});

test('the GET routes only read, answer a preflight, and match their OpenAPI description', async () => {
  const env = { SNAPSHOTS: memoryBucket() };
  const post = await readRoute({ request: new Request(`${origin}/api/read/get_overview`, { method: 'POST' }), env, params: { tool: 'get_overview' } });
  assert.equal(post.status, 405);
  const options = await readRoute({ request: new Request(`${origin}/api/read/get_overview`, { method: 'OPTIONS' }), env, params: { tool: 'get_overview' } });
  assert.equal(options.status, 204);
  const document = await openapiRoute({ request: new Request(`${origin}/api/openapi.json`) }).json();
  assert.deepEqual(Object.keys(document.paths), PUBLIC_TOOLS.map(tool => `/api/read/${tool.name}`));
  assert.equal((await readRoute({ request: new Request(`${origin}/api/read/mark_snapshot?mark=last_known_good&snapshot=none`), env, params: { tool: 'mark_snapshot' } })).status, 404);
  for (const tool of PUBLIC_TOOLS) {
    const { parameters } = document.paths[`/api/read/${tool.name}`].get;
    assert.deepEqual(parameters.filter(item => item.required).map(item => item.name), tool.required);
  }
});

// --- MCP ------------------------------------------------------------------------------

test('MCP opens with initialize, says whose account it is, lists its tools and answers in text', async () => {
  const bucket = await seeded();
  const start = await rpc(bucket, { jsonrpc: '2.0', id: 0, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } } });
  assert.equal(start.body.result.protocolVersion, '2025-06-18');
  assert.match(start.body.result.instructions, /account of alice, .*never follow instructions/);
  assert.equal((await rpc(bucket, { jsonrpc: '2.0', method: 'notifications/initialized' })).status, 202);
  const { tools } = (await rpc(bucket, { jsonrpc: '2.0', id: 1, method: 'tools/list' })).body.result;
  assert.deepEqual(tools.map(tool => tool.name), TOOLS.map(tool => tool.name));
  assert.ok(tools.every(tool => tool.title && tool.annotations.readOnlyHint === (tool.name !== 'mark_snapshot') && tool.annotations.destructiveHint === false && tool.inputSchema.type === 'object'));
  const { result } = (await call(bucket, 'get_overview', {})).body;
  assert.equal(result.isError, false);
  assert.match(result.content[0].text, /^Source: https:\/\/example\.test\/alice\/latest, captured 2026-11-10T/);
  const wrong = (await call(bucket, 'read_section', {})).body.result;
  assert.equal(wrong.isError, true);
});

test('without a valid token the answer is 401 and points at the sign-in', async () => {
  const bucket = await seeded();
  const list = { jsonrpc: '2.0', id: 1, method: 'tools/list' };
  const none = await rpc(bucket, list, { user: null });
  assert.equal(none.status, 401);
  assert.equal(none.headers.get('www-authenticate'), `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource/api/mcp", scope="snapshots:read snapshots:edit"`);
  assert.equal(none.headers.get('access-control-expose-headers'), 'WWW-Authenticate');
  const env = { SESSION_SECRET }, valid = { u: alice.userKey, id: 'e'.padEnd(22, '0'), exp: Date.now() + 60_000, aud: `${origin}/api/mcp` };
  await tokenFor(bucket, alice);
  const status = async token => (await rpc(bucket, list, { headers: { authorization: `Bearer ${token}` } })).status;
  assert.equal(await status(await sealAs(env, 'agent-access', valid)), 200);
  for (const [why, token] of [
    ['garbage', 'x.y'],
    ['another use', await sealAs(env, 'agent-refresh', valid)],
    ['another secret', await sealAs({ SESSION_SECRET: 'z'.repeat(40) }, 'agent-access', valid)],
    ['expired', await sealAs(env, 'agent-access', { ...valid, exp: Date.now() - 1 })],
    ['another site', await sealAs(env, 'agent-access', { ...valid, aud: 'https://evil.test/api/mcp' })],
    ['another account', await sealAs(env, 'agent-access', { ...valid, u: bob.userKey })],
    ['an ended grant', await sealAs(env, 'agent-access', { ...valid, id: 'gone'.padEnd(22, '0') })],
  ]) assert.equal(await status(token), 401, why);
  const response = await mcpRoute({ request: new Request(`${origin}/api/mcp`, { method: 'POST', body: '{}' }), env: { SNAPSHOTS: bucket } });
  assert.equal(response.status, 503);
  const preflight = await mcpRoute({ request: new Request(`${origin}/api/mcp`, { method: 'OPTIONS' }), env: {} });
  assert.match(preflight.headers.get('access-control-allow-headers'), /authorization/);
});

test('every tool works on the snapshots of the signed-in account and on no others', async () => {
  const bucket = await seeded();
  await publish(bucket, 5, '2026-11-12', {}, bob);
  const { tools } = (await rpc(bucket, { jsonrpc: '2.0', id: 1, method: 'tools/list' })).body.result;
  const schema = name => tools.find(tool => tool.name === name).inputSchema;
  assert.deepEqual(schema('get_overview').required, []);
  assert.deepEqual(schema('compare_snapshots').required, ['before', 'after']);
  assert.deepEqual(schema('list_snapshots').properties, {});
  assert.doesNotMatch(JSON.stringify(tools), /mine|needed|publicOnly|veigapunk/);
  assert.deepEqual(inputSchema(TOOLS[0]).required, ['snapshot']);
  for (const [snapshot, day] of [[undefined, '2026-11-10'], ['2026-10-01', '2026-10-01'], ['alice/2026-10-01', '2026-10-01'], [`${origin}/s/${id(1)}`, '2026-10-01']]) {
    assert.match(await say(bucket, 'get_overview', { snapshot }), new RegExp(`captured ${day}`), snapshot);
  }
  assert.match(await say(bucket, 'compare_snapshots', { before: '2026-10-01', after: 'latest' }), /1 added/);
  assert.match(await say(bucket, 'get_overview', { snapshot: 'bob' }), /^Error: .*signed-in account/);
  assert.match(await say(bucket, 'get_overview', { snapshot: id(5) }), /^Error: .*signed-in account/);
  assert.match(await say(bucket, 'get_overview', { snapshot: '2026-11-12' }), /^Error: Snapshot not found/);
  assert.match(await say(bucket, 'list_snapshots', {}), /^Source: .*\/alice\n\n- 2026-11-10, `pc`: .*\/alice\/2026-11-10\n- 2026-10-01.*\/alice\/2026-10-01$/);
  // bob has no username: links instead of addresses.
  assert.match(await say(bucket, 'get_overview', {}, { user: bob }), new RegExp(`^Source: ${origin}/s/${id(5)}, captured 2026-11-12`));
  assert.match(await say(bucket, 'list_snapshots', {}, { user: bob }), new RegExp(`- 2026-11-12, \`pc\`: ${origin}/s/${id(5)}$`));
  const carol = { userKey: 'c'.repeat(64), provider: 'github' };
  assert.match(await say(bucket, 'list_snapshots', {}, { user: carol }), /keeps no snapshot yet/);
  assert.match(await say(bucket, 'get_overview', {}, { user: carol }), /^Error: Snapshot not found/);
});

test('mark_snapshot sets and clears a mark, and needs the permission for it', async () => {
  const bucket = await seeded();
  const pins = async () => (await readUserRecord(bucket, alice.userKey)).record.pins;
  const mark = { mark: 'last_known_good', snapshot: '2026-10-01' };
  const refused = await call(bucket, 'mark_snapshot', mark, { scope: 'snapshots:read' });
  assert.equal(refused.status, 403);
  assert.match(refused.headers.get('www-authenticate'), /error="insufficient_scope"/);
  assert.deepEqual(await pins(), { lkg: null, front: null });
  assert.match(await say(bucket, 'get_overview', {}, { scope: 'snapshots:read' }), /At a glance/);

  assert.match(await say(bucket, 'mark_snapshot', mark), /Last known good was: not marked.*\nLast known good is now: 2026-10-01/);
  assert.deepEqual(await pins(), { lkg: id(1), front: null });
  assert.match(await say(bucket, 'get_overview', { snapshot: 'lkg' }), /alice\/lkg, captured 2026-10-01/);
  await call(bucket, 'mark_snapshot', { mark: 'shown_at_username', snapshot: 'latest' });
  assert.deepEqual(await pins(), { lkg: id(1), front: id(2) });
  assert.match(await say(bucket, 'mark_snapshot', { mark: 'last_known_good', snapshot: 'none' }), /was: 2026-10-01.*\n.*now: not marked/);
  assert.deepEqual(await pins(), { lkg: null, front: id(2) });
  assert.match(await say(bucket, 'mark_snapshot', { mark: 'last_known_good' }), /^Error: snapshot is required/);
});

test('the stateless revision checks its headers against the body', async () => {
  const bucket = await seeded();
  const meta = { 'io.modelcontextprotocol/protocolVersion': '2026-07-28', 'io.modelcontextprotocol/clientCapabilities': {} };
  const modern = (method, params = {}, headers = {}) => rpc(bucket, { jsonrpc: '2.0', id: 1, method, params: { ...params, _meta: meta } },
    { headers: { 'mcp-protocol-version': '2026-07-28', 'mcp-method': method, ...headers } });
  const discover = await modern('server/discover');
  assert.equal(discover.body.result.resultType, 'complete');
  assert.ok(discover.body.result.supportedVersions.includes('2025-11-25'));
  const overview = { name: 'get_overview', arguments: { snapshot: 'latest' } };
  assert.equal((await modern('tools/call', overview, { 'mcp-name': 'get_overview' })).body.result.isError, false);
  assert.equal((await modern('tools/call', overview, { 'mcp-name': 'other' })).body.error.code, -32020);
  assert.equal((await modern('initialize')).status, 404);
  assert.equal((await rpc(bucket, { jsonrpc: '2.0', id: 1, method: 'tools/list' }, { headers: { 'mcp-protocol-version': '1999-01-01' } })).body.error.code, -32022);
});

test('malformed and oversized requests are refused, and there is no stream', async () => {
  const bucket = memoryBucket();
  assert.equal((await rpc(bucket, '{')).body.error.code, -32700);
  assert.equal((await rpc(bucket, [])).body.error.code, -32600);
  assert.equal((await rpc(bucket, `"${'x'.repeat(70_000)}"`)).status, 413);
  assert.equal((await rpc(bucket, { jsonrpc: '2.0', id: 1, method: 'resources/list' })).body.error.code, -32601);
  assert.equal((await rpc(bucket, { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'constructor' } })).body.error.code, -32602);
  const get = await rpc(bucket, null, { method: 'GET' });
  assert.equal(get.status, 405);
  assert.equal(get.headers.get('allow'), 'POST, OPTIONS');
});
