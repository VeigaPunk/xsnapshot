// Journey fixes: a publication survives a reload in this tab, a rejection comes
// into view, an empty folder is a rejection, a loaded record offers a jump to
// the review, and the private receipt stays open. jsdom is not a browser test.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { JSDOM } from 'jsdom';

const page = name => readFileSync(new URL(`../public/${name}`, import.meta.url), 'utf8');
const fixture = JSON.parse(page('fixtures/sample-snapshot.json'));
const hash = text => createHash('sha256').update(text).digest('hex');
let serial = 0;
const response = (body, status = 201) => new Response(JSON.stringify(body), {status, headers: {'content-type': 'application/json'}});
const day = offset => new Date(Date.UTC(2026, 10, 10) + offset * 86400000).toISOString();

function capture() {
 const bodies = new Map([['REPORT.md', '# Report\n## Privacy\nExcluded: credentials.'], ['etc/example.conf', 'local-only config']]);
 const data = structuredClone(fixture);
 data.artifacts = [...bodies].map(([path, text]) => ({path, bytes: Buffer.byteLength(text), sha256: hash(text)}));
 const config = data.artifacts[1];
 data.config_index = [{...config, source: '/etc/example.conf', snapshot_sha256: config.sha256, redactions: 0}];
 data.privacy.config_files_captured = 1;
 bodies.set('data/snapshot.json', JSON.stringify(data));
 bodies.set('ARTIFACTS.sha256', [...bodies].map(([path, text]) => `${hash(text)}  ${path}`).join('\n') + '\n');
 return [...bodies].map(([path, text]) => ({name: path.split('/').pop(), webkitRelativePath: `capture/${path}`, size: Buffer.byteLength(text), arrayBuffer: async () => new TextEncoder().encode(text).buffer}));
}
async function until(predicate) {
 for (let i = 0; i < 400; i++) { if (predicate()) return; await new Promise(resolve => setTimeout(resolve, 5)); }
 assert.fail('DOM state did not settle');
}
function storageOf(window) {
 const entries = new Map();
 for (let i = 0; i < window.sessionStorage.length; i++) {
  const key = window.sessionStorage.key(i);
  entries.set(key, window.sessionStorage.getItem(key));
 }
 return entries;
}
/** Globals are swapped per window and restored once, after the test. */
function harness(t) {
 const saved = new Map();
 const doms = [];
 t.after(() => {
  for (const dom of doms) dom.window.close();
  for (const [key, descriptor] of saved) {
   if (descriptor) Object.defineProperty(globalThis, key, descriptor);
   else delete globalThis[key];
  }
 });
 return {saved, doms};
}
/** A fresh page with the given storage contents, then home.js imported again. */
async function mount(t, h, {storage = new Map(), me = {signed_in: false, providers: []}, fetch = async () => { throw Error('unexpected network request'); }} = {}) {
 const dom = new JSDOM(page('index.html'), {url: 'https://example.test/'});
 for (const [key, value] of storage) dom.window.sessionStorage.setItem(key, value);
 h.doms.push(dom);
 const answer = (url, options) => url === '/api/me'
  ? Promise.resolve(new Response(JSON.stringify(me), {status: 200, headers: {'content-type': 'application/json'}}))
  : fetch(url, options);
 for (const [key, value] of Object.entries({document: dom.window.document, Node: dom.window.Node, location: dom.window.location, sessionStorage: dom.window.sessionStorage, navigator: {clipboard: {writeText: async () => {}}}, fetch: answer, crypto: globalThis.crypto})) {
  if (!h.saved.has(key)) h.saved.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
  Object.defineProperty(globalThis, key, {value, configurable: true, writable: true});
 }
 const ui = {
  dom,
  storage: () => storageOf(dom.window),
  select: (selector, files) => {
   const input = document.querySelector(selector);
   Object.defineProperty(input, 'files', {value: files, configurable: true});
   input.dispatchEvent(new dom.window.Event('change'));
  },
  review: () => {
   const check = document.querySelector('.publish > label input');
   check.checked = true;
   check.dispatchEvent(new dom.window.Event('change'));
  },
  load: async () => { ui.select('[data-folder]', capture()); await until(() => document.querySelector('.publish')); },
  publish: async () => { ui.review(); document.querySelector('.publish > button').click(); await until(() => document.querySelector('.result-card')); },
 };
 await import(`../public/assets/home.js?journey=${++serial}`);
 return ui;
}
/** A 201 whose receipt matches the prepared one, with the account fields. */
const publishAnswer = (expires_at, owner) => async (url, options) => {
 const id = options.headers['x-snapshot-id'], delete_token = options.headers['x-delete-token'];
 return response({id, delete_token, path: `/s/${id}`, delete_path: `/api/snapshots/${id}`, expires_at, owner});
};

test('a publication from this tab survives a reload with its link, expiry and recovery actions', async t => {
 const h = harness(t);
 const ui = await mount(t, h, {fetch: publishAnswer(day(30), false)});
 await ui.load();
 await ui.publish();
 const id = document.querySelector('.result-card a').getAttribute('href').split('/').pop();
 // The publishing tab keeps its result card and adds no notice.
 assert.equal(document.querySelector('[data-published-notice]'), null);
 const stored = JSON.parse(ui.dom.window.sessionStorage.getItem('xsnapshot:publications'));
 assert.equal(stored.length, 1);
 assert.deepEqual(Object.keys(stored[0]).sort(), ['expires_at', 'id', 'owner', 'path', 'published_at']);
 assert.equal(stored[0].id, id);
 assert.equal(stored[0].path, `/s/${id}`);
 assert.equal(stored[0].expires_at, day(30));
 assert.equal(stored[0].owner, false);
 assert.ok(!JSON.stringify(stored).includes(ui.dom.window.sessionStorage.getItem(`xsnapshot:delete:${id}`)));

 await mount(t, h, {storage: ui.storage()});
 const main = document.querySelector('main');
 const notice = main.firstElementChild;
 assert.ok(notice.matches('[data-published-notice]'));
 assert.equal(notice.getAttribute('aria-labelledby'), 'published-notice-title');
 assert.ok(notice.querySelector('#published-notice-title').textContent.trim());
 assert.equal(notice.querySelector(`a[href="/s/${id}"]`).textContent, `https://example.test/s/${id}`);
 assert.equal(notice.querySelectorAll('.recovery-actions button').length, 1, 'the token copy control is offered while the token is in this tab');
 assert.ok(notice.querySelector('a[href="/recover"]'));
 assert.equal(notice.querySelector('a[href="/account"]'), null);
 assert.ok(notice.textContent.includes('2026-12-10'), 'the stored expiry date is shown');
 assert.equal(sessionStorage.getItem('xsnapshot:publications'), ui.dom.window.sessionStorage.getItem('xsnapshot:publications'));
});

test('a publication kept in the account names the account page after a reload', async t => {
 const h = harness(t);
 const ui = await mount(t, h, {fetch: publishAnswer(day(180), true)});
 await ui.load();
 await ui.publish();
 const id = document.querySelector('.result-card a').getAttribute('href').split('/').pop();
 await mount(t, h, {storage: ui.storage()});
 const notice = document.querySelector('[data-published-notice]');
 assert.ok(notice);
 assert.ok(notice.querySelector('a[href="/account"]'));
 assert.equal(notice.querySelector(`a[href="/s/${id}"]`).getAttribute('href'), `/s/${id}`);
});

test('a reload after the delete token was removed drops the entry and the stored list', async t => {
 const h = harness(t);
 const ui = await mount(t, h, {fetch: publishAnswer(day(30), false)});
 await ui.load();
 await ui.publish();
 const storage = ui.storage();
 for (const key of [...storage.keys()]) if (key.startsWith('xsnapshot:delete:')) storage.delete(key);
 await mount(t, h, {storage});
 assert.equal(document.querySelector('[data-published-notice]'), null);
 assert.equal(sessionStorage.getItem('xsnapshot:publications'), null);
});

test('dismiss removes the notice and the stored list but keeps the delete token', async t => {
 const h = harness(t);
 const ui = await mount(t, h, {fetch: publishAnswer(day(30), false)});
 await ui.load();
 await ui.publish();
 const id = document.querySelector('.result-card a').getAttribute('href').split('/').pop();
 const token = ui.dom.window.sessionStorage.getItem(`xsnapshot:delete:${id}`);
 await mount(t, h, {storage: ui.storage()});
 const notice = document.querySelector('[data-published-notice]');
 assert.ok(notice);
 notice.querySelector('[data-published-dismiss]').click();
 assert.equal(document.querySelector('[data-published-notice]'), null);
 assert.equal(sessionStorage.getItem('xsnapshot:publications'), null);
 assert.equal(sessionStorage.getItem(`xsnapshot:delete:${id}`), token);
 assert.equal(document.activeElement, document.querySelector('#share'));
});

test('a malformed stored list renders nothing and creates no element from its text', async t => {
 const h = harness(t);
 const id = 'a'.repeat(32);
 const token = 'b'.repeat(43);
 const cases = [
  new Map([['xsnapshot:publications', 'not json']]),
  new Map([['xsnapshot:publications', JSON.stringify({id, path: `/s/${id}`})]]),
  new Map([['xsnapshot:publications', JSON.stringify([{id: 'nothex', path: '/s/nothex'}])]]),
  new Map([['xsnapshot:publications', JSON.stringify([{id, path: `/s/${'c'.repeat(32)}`}])], [`xsnapshot:delete:${id}`, token]]),
  new Map([['xsnapshot:publications', JSON.stringify([{id, path: `/s/<img src=x onerror="globalThis.pwned=1">`}])], [`xsnapshot:delete:${id}`, token]]),
 ];
 for (const storage of cases) {
  await mount(t, h, {storage});
  assert.equal(document.querySelector('[data-published-notice]'), null);
  assert.equal(document.querySelector('img'), null);
  assert.equal(globalThis.pwned, undefined);
 }
});

test('a rejected import scrolls its alert into view without moving focus', async t => {
 const h = harness(t);
 const ui = await mount(t, h);
 const calls = [];
 ui.dom.window.HTMLElement.prototype.scrollIntoView = function (options) { calls.push({node: this, options}); };
 const before = document.activeElement;
 ui.select('[data-file]', [new File(['not json'], 'snapshot.json')]);
 await until(() => document.querySelector('[data-stage] [role="alert"]'));
 const alert = document.querySelector('[data-stage] [role="alert"]');
 assert.ok(calls.some(call => call.node === alert && call.options?.block === 'nearest'));
 assert.equal(document.activeElement, before);
});

test('an empty folder is one fresh rejection; an empty file choice changes nothing', async t => {
 const h = harness(t);
 const ui = await mount(t, h);
 ui.select('[data-file]', [new File(['not json'], 'snapshot.json')]);
 await until(() => document.querySelector('[data-stage] [role="alert"]'));
 const first = document.querySelector('[data-stage] [role="alert"]');
 ui.select('[data-folder]', []);
 await until(() => { const alert = document.querySelector('[data-stage] [role="alert"]'); return alert && alert !== first; });
 const alerts = document.querySelectorAll('[data-stage] [role="alert"]');
 assert.equal(alerts.length, 1);
 assert.notEqual(alerts[0], first);
 ui.select('[data-file]', []);
 assert.equal(document.querySelectorAll('[data-stage] [role="alert"]').length, 1);
 assert.equal(document.querySelector('[data-stage] [role="alert"]'), alerts[0]);
});

test('a loaded record offers a jump to the publish review and keeps focus on the record', async t => {
 const h = harness(t);
 const ui = await mount(t, h);
 await ui.load();
 const status = document.querySelector('[data-drop-status]');
 const link = status.querySelector('[data-review-link]');
 assert.ok(link);
 assert.equal(link.getAttribute('href'), '#publish-review');
 assert.equal(status.firstChild.nodeType, ui.dom.window.Node.TEXT_NODE, 'the status sentence stands before the link');
 assert.ok(status.firstChild.textContent.trim());
 assert.equal(document.activeElement, document.querySelector('[data-stage] .block > h2'));
 const heading = document.querySelector('#publish-review');
 assert.equal(heading.getAttribute('tabindex'), '-1');
 link.click();
 assert.equal(document.activeElement, heading);
});

test('a successful publication keeps the private recovery receipt open', async t => {
 const h = harness(t);
 const ui = await mount(t, h, {fetch: publishAnswer(day(30), false)});
 await ui.load();
 await ui.publish();
 assert.equal(document.querySelector('.recovery-card').open, true);
});
