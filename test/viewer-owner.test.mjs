// Owner delete and link expiry on a shared page. jsdom only: not a browser or runtime test.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const page = name => readFileSync(new URL(`../public/${name}`, import.meta.url), 'utf8');
const fixture = JSON.parse(page('fixtures/sample-snapshot.json'));
const id = 'a'.repeat(32), other = 'c'.repeat(32), token = 'b'.repeat(43);
const response = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
let serial = 0;

const entry = snapshotId => ({ id: snapshotId, path: `/s/${snapshotId}`, published_at: '2026-11-10T09:00:00Z', expires_at: '2027-05-09T09:00:00Z', snapshot_id: '2026-11-10', host: 'checkpoint' });
const meBody = overrides => ({ signed_in: true, provider: 'github', label: '@octo', limit: 10, retention_days: 180, providers: ['google', 'github', 'x', 'kimi'], snapshots: [entry(id)], ...overrides });

async function until(predicate) {
  for (let i = 0; i < 400; i++) { if (predicate()) return; await new Promise(resolve => setTimeout(resolve, 5)); }
  assert.fail('DOM state did not settle');
}
const settle = async () => { for (let i = 0; i < 10; i++) await new Promise(resolve => setTimeout(resolve, 0)); };

// `me: null` means the page must not ask for the account at all.
async function viewer(t, { me = { status: 200, body: meBody() }, expires = null, savedToken = null, deleteReply = () => response({ deleted: true, id }), path = `/s/${id}` } = {}) {
  const calls = [];
  let meCalls = 0;
  const fetch = async (url, options = {}) => {
    calls.push({ url, options });
    if (url === '/api/me') {
      meCalls++;
      if (!me) throw Error('unexpected account request');
      return me.status === 200 ? response(me.body) : response({ error: 'server_error' }, me.status);
    }
    return deleteReply(url, options);
  };
  const dom = new JSDOM(page('view.html'), { url: `https://example.test${path}` });
  const saved = new Map();
  for (const [key, value] of Object.entries({ document: dom.window.document, Node: dom.window.Node, location: dom.window.location, sessionStorage: dom.window.sessionStorage, navigator: { clipboard: { writeText: async () => {} } }, fetch, crypto: globalThis.crypto })) {
    saved.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  }
  t.after(() => { for (const [key, descriptor] of saved) { if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key]; } dom.window.close(); });
  const root = document.querySelector('#xsnapshot-app');
  root.removeAttribute('id');
  if (expires) root.setAttribute('data-expires', expires);
  const embedded = document.createElement('script');
  embedded.id = 'xsnapshot-data'; embedded.type = 'application/json'; embedded.textContent = JSON.stringify(fixture);
  document.body.append(embedded);
  if (savedToken) sessionStorage.setItem(`xsnapshot:delete:${id}`, savedToken);
  await (await import(`../public/assets/viewer.js?test=${++serial}`)).boot(root);
  if (me) { await until(() => meCalls > 0); await settle(); }
  const consent = () => { const box = document.querySelector('[data-delete-consent]'); box.checked = true; box.dispatchEvent(new dom.window.Event('change')); };
  const submit = () => document.querySelector('.delete').dispatchEvent(new dom.window.Event('submit', { cancelable: true }));
  const deletes = () => calls.filter(call => call.url !== '/api/me');
  return { dom, calls, deletes, consent, submit, root };
}

test('data-expires states the expiry day in the eyebrow and right after the delete heading', async t => {
  await viewer(t, { expires: '2027-05-09T00:00:00Z' });
  assert.ok(document.querySelector('[data-viewer-mode]').textContent.endsWith('2027-05-09'));
  const line = document.querySelector('.delete [data-share-expires]');
  assert.ok(line);
  assert.equal(line.previousElementSibling.tagName, 'H2');
  assert.match(line.textContent, /2027-05-09/);
});

test('without data-expires the eyebrow is unchanged and no expiry line is added', async t => {
  await viewer(t);
  assert.equal(document.querySelector('[data-viewer-mode]').textContent, 'Shared snapshot · unlisted · captured ' + fixture.captured_at.slice(0, 10));
  assert.equal(document.querySelector('[data-share-expires]'), null);
});

test('a listed owner deletes without the token and the account label stays inert text', async t => {
  const ui = await viewer(t, { me: { status: 200, body: meBody({ label: '<b>x</b>' }) } });
  const input = document.querySelector('.delete input[type="password"]');
  assert.equal(input.hidden, true);
  assert.ok(document.querySelector('.delete').hasAttribute('data-owner'));
  const note = document.querySelector('.delete [data-owner-note]');
  assert.equal(note.querySelector('b'), null);
  assert.ok(note.textContent.includes('<b>x</b>'));
  assert.ok(note.textContent.includes('GitHub'));
  ui.consent(); ui.submit();
  await until(() => ui.deletes().length === 1);
  const [call] = ui.deletes();
  assert.equal(call.url, `/api/snapshots/${id}`);
  assert.equal(call.options.method, 'DELETE');
  assert.equal(call.options.credentials, 'same-origin');
  assert.equal(call.options.headers.accept, 'application/json');
  assert.equal(call.options.headers.authorization, undefined);
  await until(() => document.querySelector('.delete .status').classList.contains('done'));
  assert.equal(ui.deletes().length, 1);
});

test('the owner note follows the expiry line when the link has one', async t => {
  await viewer(t, { expires: '2027-05-09T00:00:00Z' });
  const note = document.querySelector('.delete [data-owner-note]');
  assert.ok(note);
  assert.equal(note.previousElementSibling, document.querySelector('[data-share-expires]'));
});

test('a refused owner delete returns to the token form and the next submit uses the bearer token', async t => {
  const ui = await viewer(t, { savedToken: token, deleteReply: () => response({ error: 'unauthorized', message: 'untrusted server text' }, 401) });
  const input = document.querySelector('.delete input[type="password"]');
  assert.equal(input.hidden, true);
  ui.consent(); ui.submit();
  await until(() => document.querySelector('.delete .status').textContent.startsWith('Your session did not allow this.'));
  assert.equal(input.hidden, false);
  assert.equal(document.querySelector('[data-owner-note]'), null);
  assert.equal(document.querySelector('.delete').hasAttribute('data-owner'), false);
  assert.equal(document.activeElement, input);
  assert.ok(!document.querySelector('.delete .status').textContent.includes('untrusted server text'));
  ui.consent(); ui.submit();
  await until(() => ui.deletes().length === 2);
  const second = ui.deletes()[1];
  assert.equal(second.options.headers.authorization, `Bearer ${token}`);
  assert.equal(second.options.credentials, 'omit');
});

for (const [name, me] of [
  ['signed in but not listed', { status: 200, body: meBody({ snapshots: [entry(other)] }) }],
  ['signed out', { status: 200, body: { signed_in: false, providers: ['github'] } }],
  ['/api/me failing', { status: 500, body: { error: 'server_error' } }],
]) test(`${name} keeps the token form and the bearer request`, async t => {
  const ui = await viewer(t, { me, savedToken: token });
  assert.equal(document.querySelector('[data-owner-note]'), null);
  assert.equal(document.querySelector('.delete').hasAttribute('data-owner'), false);
  assert.equal(document.querySelector('.delete input[type="password"]').hidden, false);
  ui.consent(); ui.submit();
  await until(() => ui.deletes().length === 1);
  const [call] = ui.deletes();
  assert.equal(call.options.headers.authorization, `Bearer ${token}`);
  assert.equal(call.options.credentials, 'omit');
});

test('a local preview never asks for the account', async t => {
  const ui = await viewer(t, { me: null, path: '/view' });
  assert.equal(ui.calls.length, 0);
  assert.equal(document.querySelector('.delete'), null);
});
