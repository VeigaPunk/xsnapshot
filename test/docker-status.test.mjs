import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const fixture = JSON.parse(readFileSync(new URL('../public/fixtures/sample-snapshot.json', import.meta.url)));
async function setup(t) {
  const dom = new JSDOM('<main></main>'), saved = new Map();
  for (const [key, value] of Object.entries({ document: dom.window.document, Node: dom.window.Node, fetch: () => { throw Error('Unexpected network'); } })) {
    saved.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  }
  t.after(() => { dom.window.close(); for (const [key, descriptor] of saved) { if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key]; } });
  const { renderSnapshot } = await import('../public/assets/viewer.js');
  return docker => {
    const data = structuredClone(fixture); data.docker = docker;
    const before = JSON.stringify(data); renderSnapshot(document.querySelector('main'), data);
    assert.equal(JSON.stringify(data), before);
    return document.querySelector('#containers');
  };
}
const captured = () => ({ capture_status: 'captured', transport: 'local-unix-socket-only', daemon_identity_verified: false,
  info: { ServerVersion: 'fixture' }, containers: [], images: [], volumes: [], networks: [],
  section_status: { info: 'captured', containers: 'captured', images: 'captured', volumes: 'captured', networks: 'captured' } });

test('successful empty sections are explicit, without claiming daemon identity', async t => {
  const section = (await setup(t))(captured());
  assert.match(section.querySelector('.docker-status').textContent, /Capture reported complete/);
  assert.match(section.textContent, /not independently verified/);
  assert.match(section.textContent, /does not verify the daemon/);
  assert.equal([...section.querySelectorAll('.docker-section')].filter(n => n.textContent.includes('No entries returned by this query.')).length, 4);
  assert.match(section.textContent, /Remote, custom and Docker Desktop contexts are omitted/);
});
test('unavailable capture never labels an empty array as a successful empty inventory', async t => {
  const data = captured(); data.capture_status = 'unavailable'; data.info = {};
  for (const key in data.section_status) data.section_status[key] = 'not_attempted';
  const section = (await setup(t))(data);
  assert.match(section.textContent, /Docker inventory unavailable/);
  assert.match(section.textContent, /Not queried/);
  assert.doesNotMatch(section.textContent, /No entries returned/);
  assert.match(section.textContent, /does not mean none exist/);
});
test('mixed statuses remain distinct and stale recorded data is visibly unconfirmed', async t => {
  const data = captured(); data.capture_status = 'partial'; data.containers = ['fixture | image | exited'];
  data.section_status.containers = 'command_failed'; data.section_status.images = 'timeout';
  data.section_status.volumes = 'command_unavailable'; data.section_status.networks = 'invalid_response';
  const section = (await setup(t))(data);
  for (const expected of ['Partial Docker inventory', 'Query failed', 'Query timed out', 'Command unavailable', 'Invalid response', 'successful capture is not confirmed', 'fixture | image | exited']) assert.ok(section.textContent.includes(expected));
  assert.doesNotMatch(section.textContent, /No entries returned/);
});
test('legacy snapshots retain their inventory and disclose unknown endpoint and capture status', async t => {
  const section = (await setup(t))({ info: { ServerVersion: 'legacy' }, containers: ['legacy fixture'], images: [], volumes: [], networks: [] });
  assert.match(section.textContent, /Docker capture status not recorded/);
  assert.match(section.textContent, /does not record a local-only Docker transport/);
  assert.match(section.textContent, /legacy fixture/);
  assert.match(section.textContent, /Capture status unknown/);
  assert.doesNotMatch(section.textContent, /No entries returned/);
});
test('missing or malformed lists are not treated as confirmed empty', async t => {
  const render = await setup(t);
  for (const value of [undefined, null, {}, 'not an array', [17]]) {
    const data = captured(); data.containers = value;
    assert.match(render(data).querySelector('[data-docker-section=containers]').textContent, /unsupported format/);
  }
});
test('untrusted status labels and inventory HTML are inert and cannot assert verification', async t => {
  const data = captured(); data.capture_status = '<img src=x onerror=alert(1)>'; data.section_status.containers = data.capture_status;
  data.daemon_identity_verified = true; data.containers = ['<img src=x onerror=alert(1)>'];
  const section = (await setup(t))(data);
  assert.equal(section.querySelector('img'), null);
  assert.match(section.textContent, /Docker capture status not recorded/);
  assert.match(section.textContent, /Capture status unknown/);
  assert.match(section.textContent, /does not verify the daemon/);
  assert.match(section.textContent, /<img src=x/);
});
test('no Docker data does not invent a Docker section', async t => {
  const render = await setup(t); assert.equal(render({}), null); assert.equal(render(undefined), null);
});

test('unknown and prototype-shaped status values do not become labels', async t => {
  const render = await setup(t);
  for (const value of ['__proto__', 'constructor', 'toString', [], {}, null, 1]) {
    const data = captured(); data.capture_status = value; data.section_status.containers = value;
    const section = render(data);
    assert.equal(section.querySelector('.docker-status strong').textContent, 'Docker capture status not recorded');
    assert.match(section.querySelector('[data-docker-section=containers]').textContent, /Capture status unknown/);
  }
});
