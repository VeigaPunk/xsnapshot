// DOM-flow tests for local-only file findings. jsdom is not a browser/layout test.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { JSDOM } from 'jsdom';

const page = name => readFileSync(new URL(`../public/${name}`, import.meta.url), 'utf8');
const fixture = JSON.parse(page('fixtures/sample-snapshot.json'));
const hash = text => createHash('sha256').update(text).digest('hex');
const SECRET = 'abcdefghijklmnop';
const FLAGGED = `password=${SECRET}\naddress=192.0.2.53\n`;
let serial = 0;

/** Synthetic sealed folder; `configs` maps etc/ or applied/ paths to bodies. */
function capture({configs = {'etc/example.conf': 'local-only config'}, modify} = {}) {
 const bodies = new Map([['REPORT.md', '# Report\n## Privacy\nExcluded: credentials.'], ...Object.entries(configs)]);
 const data = structuredClone(fixture);
 data.artifacts = [...bodies].map(([path, text]) => ({path, bytes: Buffer.byteLength(text), sha256: hash(text)}));
 data.config_index = data.artifacts.filter(item => item.path !== 'REPORT.md').map(item => ({...item, source: '/' + item.path, snapshot_sha256: item.sha256, redactions: 0}));
 data.privacy.config_files_captured = data.config_index.length;
 modify?.(data);
 bodies.set('data/snapshot.json', JSON.stringify(data));
 bodies.set('ARTIFACTS.sha256', [...bodies].map(([path, text]) => `${hash(text)}  ${path}`).join('\n') + '\n');
 return [...bodies].map(([path, text]) => ({name: path.split('/').pop(), webkitRelativePath: `capture/${path}`, size: Buffer.byteLength(text), arrayBuffer: async () => new TextEncoder().encode(text).buffer}));
}
const snapshotText = async files => new TextDecoder().decode(await files.find(file => file.name === 'snapshot.json').arrayBuffer());
async function until(predicate) {
 for (let i = 0; i < 400; i++) { if (predicate()) return; await new Promise(resolve => setTimeout(resolve, 5)); }
 assert.fail('DOM state did not settle');
}
async function browser(t, {me = {signed_in: false, providers: []}, fetch = async () => { throw Error('unexpected network request'); }} = {}) {
 const dom = new JSDOM(page('index.html'), {url: 'https://example.test/'});
 // The account state is answered here, so a test's own fetch only sees its own requests.
 const answer = (url, options) => url === '/api/me'
  ? Promise.resolve(new Response(JSON.stringify(me), {status: 200, headers: {'content-type': 'application/json'}}))
  : fetch(url, options);
 const saved = new Map();
 for (const [key, value] of Object.entries({document: dom.window.document, Node: dom.window.Node, location: dom.window.location, sessionStorage: dom.window.sessionStorage, navigator: {clipboard: {writeText: async () => {}}}, fetch: answer})) {
  saved.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
  Object.defineProperty(globalThis, key, {value, configurable: true, writable: true});
 }
 t.after(() => { dom.window.close(); for (const [key, descriptor] of saved) { if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key]; } });
 await import(`../public/assets/home.js?local-findings=${++serial}`);
 const check = input => { input.checked = true; input.dispatchEvent(new dom.window.Event('change')); };
 const load = async files => {
  const input = document.querySelector('[data-folder]');
  Object.defineProperty(input, 'files', {value: files, configurable: true});
  input.dispatchEvent(new dom.window.Event('change'));
  await until(() => document.querySelector('.publish'));
 };
 return {
  load,
  review: () => check(document.querySelector('.publish > label.check:not(.local-ack) input')),
  acknowledge: () => check(document.querySelector('[data-local-ack]')),
 };
}

test('local findings are listed inertly and publish needs both review and acknowledgement', async t => {
 const calls = [];
 const ui = await browser(t, {fetch: async (url, options) => { calls.push({url, options}); return new Promise(() => {}); }});
 const files = capture({configs: {'etc/example.conf': FLAGGED, 'applied/clean.conf': 'clean'}});
 await ui.load(files);
 const block = document.querySelector('.publish .local-findings');
 assert.ok(block);
 assert.match(block.textContent, /Local files with identifier-shaped text/);
 assert.match(block.textContent, /not uploaded/);
 assert.match(block.querySelector('caption').textContent, /\(1\)/);
 const rows = block.querySelectorAll('tbody tr');
 assert.equal(rows.length, 1);
 assert.equal(rows[0].querySelector('th').textContent, 'etc/example.conf');
 assert.match(rows[0].textContent, /IPv4 shape \(1\)/);
 assert.match(rows[0].textContent, /secret-shaped assignment \(1\)/);
 for (const [index,cell]of [...rows[0].children].entries()){
  const heading=block.querySelector(`#local-findings-column-${index}`);
  assert.equal(heading.getAttribute('role'),'columnheader');assert.equal(heading.getAttribute('scope'),'col');
  assert.equal(cell.getAttribute('role'),index===0?'rowheader':'cell');
  assert.equal(rows[0].querySelector('th').getAttribute('scope'),'row');
  if(index===0)continue;
  assert.ok(cell.getAttribute('headers')?.split(/\s+/).includes(heading.id));
  assert.ok(cell.getAttribute('aria-labelledby')?.split(/\s+/).includes(heading.id));
  for(const attribute of ['headers','aria-labelledby'])assert.equal(cell.getAttribute(attribute),`${heading.id} ${rows[0].querySelector('th').id}`);
 }
 assert.equal(rows[0].getAttribute('role'),'row');
 assert.equal(block.querySelector('thead').getAttribute('role'),'rowgroup');
 assert.equal(block.querySelector('tbody').getAttribute('role'),'rowgroup');
 assert.equal(block.querySelector('.local-findings-more'), null);
 // Matched values never reach the page.
 for (const value of [SECRET, '192.0.2.53', 'password=']) assert.ok(!document.body.innerHTML.includes(value));
 const ack = document.querySelector('[data-local-ack]');
 assert.equal(ack.type, 'checkbox'); assert.equal(ack.closest('label').tagName, 'LABEL');
 assert.match(ack.closest('label').textContent, /I checked the 1 local file reported above\. They stay on this machine; only snapshot\.json is published\./);
 assert.equal(document.querySelectorAll('.publish > button').length, 1);
 const publish = document.querySelector('.publish button');
 assert.equal(publish.disabled, true);
 ui.review(); assert.equal(publish.disabled, true);
 publish.click(); await new Promise(resolve => setTimeout(resolve, 20)); assert.equal(calls.length, 0);
 ui.acknowledge(); assert.equal(publish.disabled, false);
 ack.checked = false; ack.dispatchEvent(new ack.ownerDocument.defaultView.Event('change')); assert.equal(publish.disabled, true);
 ui.acknowledge(); publish.click();
 await until(() => calls.length === 1);
 assert.equal(calls[0].url, '/api/snapshots');
 assert.equal(calls[0].options.body, await snapshotText(files));
 for (const value of [SECRET, '192.0.2.53', 'local-only config']) assert.ok(!calls[0].options.body.includes(value));
});

test('only the acknowledgement checked keeps publish disabled', async t => {
 const ui = await browser(t);
 await ui.load(capture({configs: {'etc/example.conf': FLAGGED}}));
 ui.acknowledge();
 assert.equal(document.querySelector('.publish button').disabled, true);
});

test('without local findings the panel is unchanged: one review checkbox enables publish', async t => {
 const ui = await browser(t);
 await ui.load(capture());
 assert.equal(document.querySelector('.local-findings'), null);
 assert.equal(document.querySelector('[data-local-ack]'), null);
 assert.equal(document.querySelectorAll('.publish > label').length, 1);
 assert.equal(document.querySelectorAll('.publish > label input[type="checkbox"]').length, 1);
 const publish = document.querySelector('.publish button');
 assert.equal(publish.disabled, true); ui.review(); assert.equal(publish.disabled, false);
});

test('a JSON publish-gate block cannot be acknowledged away', async t => {
 let calls = 0;
 const ui = await browser(t, {fetch: async () => { calls++; }});
 await ui.load(capture({configs: {'etc/example.conf': FLAGGED}, modify: data => { data.notes = 'contact person@example.com'; }}));
 assert.ok([...document.querySelectorAll('.publish .banner')].some(node => node.textContent.includes('There is no override.')));
 assert.ok(document.querySelector('[data-local-ack]'));
 ui.review(); ui.acknowledge();
 const publish = document.querySelector('.publish button');
 assert.equal(publish.disabled, true);
 publish.click(); await new Promise(resolve => setTimeout(resolve, 20));
 assert.equal(calls, 0);
});

test('integrity failures still block with local findings acknowledged', async t => {
 const ui = await browser(t);
 const files = capture({configs: {'etc/example.conf': FLAGGED}});
 const report = files.findIndex(file => file.name === 'REPORT.md');
 files[report] = {...files[report], size: 7, arrayBuffer: async () => new TextEncoder().encode('changed').buffer};
 await ui.load(files);
 assert.equal(document.querySelector('.publish h2').textContent, 'Preview only');
 ui.review(); ui.acknowledge();
 assert.equal(document.querySelector('.publish button').disabled, true);
});

test('more than 50 flagged files are capped with an explicit remainder and a total acknowledgement', async t => {
 const ui = await browser(t);
 const configs = {};
 for (let i = 0; i < 53; i++) configs[`etc/flagged-${String(i).padStart(2, '0')}.conf`] = FLAGGED;
 await ui.load(capture({configs}));
 const block = document.querySelector('.local-findings');
 assert.equal(block.querySelectorAll('tbody tr').length, 50);
 assert.equal(block.querySelector('tbody th').textContent, 'etc/flagged-00.conf');
 assert.equal(block.querySelector('.local-findings-more').textContent, 'and 3 more files');
 assert.match(block.querySelector('caption').textContent, /\(53\)/);
 assert.match(document.querySelector('[data-local-ack]').closest('label').textContent, /I checked the 53 local files reported above/);
 ui.review(); assert.equal(document.querySelector('.publish button').disabled, true);
 ui.acknowledge(); assert.equal(document.querySelector('.publish button').disabled, false);
});

test('a new selection rebuilds the panel and resets the acknowledgement', async t => {
 const ui = await browser(t);
 await ui.load(capture({configs: {'etc/example.conf': FLAGGED}}));
 ui.review(); ui.acknowledge();
 assert.equal(document.querySelector('.publish button').disabled, false);
 const previous = document.querySelector('.publish');
 await ui.load(capture({configs: {'etc/example.conf': FLAGGED}}));
 await until(() => document.querySelector('.publish') !== previous);
 assert.equal(document.querySelector('[data-local-ack]').checked, false);
 assert.equal(document.querySelector('.publish button').disabled, true);
});
