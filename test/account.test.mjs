// DOM-flow tests for /account. jsdom is not a browser, layout or runtime test.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { JSDOM } from 'jsdom';

const page = readFileSync(new URL('../public/account.html', import.meta.url), 'utf8');
const hash = value => createHash('sha256').update(value).digest('hex');
const id = n => hash('account-entry-' + n).slice(0, 32);
const day = offset => new Date(Date.UTC(2026, 10, 10) + offset * 86400000).toISOString();
let serial = 0;

function entries(count) {
  return Array.from({ length: count }, (_, i) => ({
    id: id(i), path: '/s/' + id(i), published_at: day(-i * 3), expires_at: day(180 - i * 3),
    snapshot_id: day(-i * 3 - 1).slice(0, 10), host: i === count - 1 ? 'oldest-workstation' : `machine-${String(i + 1).padStart(2, '0')}`,
  }));
}
const signedIn = (count, extra = {}) => ({
  signed_in: true, provider: 'github', label: '@octo-example', limit: 10, retention_days: 180,
  providers: ['google', 'github', 'x', 'kimi'], snapshots: entries(count), ...extra,
});
const signedOut = (providers = ['google', 'github', 'x', 'kimi']) => ({ signed_in: false, providers });
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

async function until(predicate) {
  for (let i = 0; i < 400; i++) { if (predicate()) return; await new Promise(resolve => setTimeout(resolve, 5)); }
  assert.fail('Account state did not settle');
}

/** Mounts the real page and the real module; `handler` answers every request. */
async function browser(t, { url = 'https://example.test/account', handler = async () => { throw Error('unexpected network request'); } } = {}) {
  const dom = new JSDOM(page, { url });
  const calls = [];
  const fetch = async (target, options = {}) => { calls.push({ url: target, options }); return handler(target, options, calls.length); };
  const saved = new Map();
  const values = {
    document: dom.window.document, Node: dom.window.Node, location: dom.window.location,
    history: dom.window.history, window: dom.window, sessionStorage: dom.window.sessionStorage,
    navigator: { clipboard: { writeText: async () => {} } }, fetch,
  };
  for (const [key, value] of Object.entries(values)) {
    saved.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  }
  t.after(() => {
    for (const [key, descriptor] of saved) { if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key]; }
    dom.window.close();
  });
  await import('../public/assets/account.js?test=' + ++serial);
  return { dom, calls, document: dom.window.document };
}

const q = selector => document.querySelector(selector);
const qa = selector => [...document.querySelectorAll(selector)];

test('signed out lists the enabled providers in provider order and asks with the session', async t => {
  const ui = await browser(t, { handler: async () => json(signedOut(['kimi', 'github', 'google'])) });
  await until(() => qa('[data-provider]').length === 3);
  assert.deepEqual(qa('[data-provider]').map(a => a.getAttribute('data-provider')), ['google', 'github', 'kimi']);
  assert.deepEqual(qa('[data-provider]').map(a => a.getAttribute('href')), ['google', 'github', 'kimi'].map(p => `/auth/${p}?return=/account`));
  assert.equal(ui.calls.length, 1);
  assert.equal(ui.calls[0].url, '/api/me');
  assert.equal(ui.calls[0].options.credentials, 'same-origin');
  assert.equal(ui.calls[0].options.cache, 'no-store');
  assert.equal(ui.calls[0].options.redirect, 'error');
  assert.equal(ui.calls[0].options.referrerPolicy, 'no-referrer');
  assert.equal(ui.calls[0].options.headers.accept, 'application/json');
  assert.equal(ui.calls[0].options.headers.authorization, undefined);
  assert.ok(q('.account-rules'));
});

test('no provider offers no sign-in link and says so in a neutral banner', async t => {
  await browser(t, { handler: async () => json(signedOut([])) });
  await until(() => q('.account-rules'));
  assert.equal(qa('[data-provider]').length, 0);
  assert.equal(qa('a[href^="/auth/"]').length, 0);
  const banner = q('[data-account-view] .banner');
  assert.ok(banner);
  assert.equal(banner.getAttribute('role'), null);
  assert.ok(banner.textContent.trim().length > 0);
});

test('signed in lists every snapshot with its link and the places used', async t => {
  await browser(t, { handler: async () => json(signedIn(3)) });
  await until(() => qa('li.account-entry').length === 3);
  assert.deepEqual(qa('li.account-entry').map(li => li.getAttribute('data-account-entry')), entries(3).map(e => e.id));
  assert.deepEqual(qa('li.account-entry .command-line a').map(a => a.getAttribute('href')), entries(3).map(e => e.path));
  assert.ok(q('[data-account-usage]'));
  assert.match(q('[data-account-usage]').textContent, /^\D*3\D+10\D/);
  assert.equal(qa('li.account-entry .account-facts').length, 3);
});

test('a full list names the snapshot the next publication replaces', async t => {
  await browser(t, { handler: async () => json(signedIn(10)) });
  await until(() => qa('li.account-entry').length === 10);
  assert.ok(q('[data-account-usage]').textContent.includes('oldest-workstation'));
});

for (const [name, handler] of [
  ['a 500', async () => json({ error: 'unavailable' }, 500)],
  ['a thrown error', async () => { throw Error('offline'); }],
  ['a malformed body', async () => json({})],
]) test(`${name} from /api/me is an alert with a retry that re-requests`, async t => {
  let reply = handler;
  const ui = await browser(t, { handler: async (...args) => reply(...args) });
  await until(() => q('[data-account-alert] [role="alert"]'));
  assert.equal(q('[data-account-alert] [role="alert"]').getAttribute('tabindex'), '-1');
  assert.ok(q('[data-account-alert] [role="alert"]').textContent.trim().length > 0);
  reply = async () => json(signedIn(1));
  q('[data-account-retry]').click();
  await until(() => qa('li.account-entry').length === 1);
  assert.equal(ui.calls.length, 2);
  assert.equal(q('[data-account-alert] [role="alert"]'), null);
});

test('delete opens a focused confirm, cancel returns focus, and one DELETE removes the row', async t => {
  const target = entries(3)[1];
  const ui = await browser(t, {
    handler: async (url, options) => (options.method === 'DELETE' ? json({ deleted: true, id: target.id }) : json(signedIn(3))),
  });
  await until(() => qa('li.account-entry').length === 3);
  const row = q(`[data-account-entry="${target.id}"]`);
  const open = row.querySelector('[data-account-delete-open]');
  const box = row.querySelector('.account-confirm');
  assert.equal(box.hidden, true);
  assert.equal(open.getAttribute('aria-expanded'), 'false');
  assert.equal(open.getAttribute('aria-controls'), box.id);

  open.click();
  assert.equal(box.hidden, false);
  assert.equal(open.getAttribute('aria-expanded'), 'true');
  assert.equal(document.activeElement, row.querySelector('[data-account-delete-confirm]'));

  row.querySelector('[data-account-delete-cancel]').click();
  assert.equal(box.hidden, true);
  assert.equal(document.activeElement, open);

  sessionStorage.setItem('xsnapshot:delete:' + target.id, 'synthetic-token');
  open.click();
  const confirm = row.querySelector('[data-account-delete-confirm]');
  confirm.click();
  confirm.click();
  await until(() => !q(`[data-account-entry="${target.id}"]`));
  const deletes = ui.calls.filter(call => call.options.method === 'DELETE');
  assert.equal(deletes.length, 1);
  assert.equal(deletes[0].url, `/api/snapshots/${target.id}`);
  assert.equal(deletes[0].options.credentials, 'same-origin');
  assert.equal(deletes[0].options.headers.authorization, undefined);
  assert.equal(qa('li.account-entry').length, 2);
  assert.match(q('[data-account-usage]').textContent, /^\D*2\D+10\D/);
  assert.equal(document.activeElement, q('#account-list-title'));
  assert.ok(q('[data-account-notice]').textContent.trim().length > 0);
  assert.equal(sessionStorage.getItem('xsnapshot:delete:' + target.id), null);
});

for (const [name, handler] of [
  ['a 500', async () => json({ error: 'store_failed' }, 500)],
  ['a thrown error', async () => { throw Error('lost response'); }],
]) test(`a delete that fails with ${name} keeps the row and focuses its status`, async t => {
  const target = entries(3)[0];
  await browser(t, {
    handler: async (url, options) => (options.method === 'DELETE' ? handler() : json(signedIn(3))),
  });
  await until(() => qa('li.account-entry').length === 3);
  const row = q(`[data-account-entry="${target.id}"]`);
  row.querySelector('[data-account-delete-open]').click();
  row.querySelector('[data-account-delete-confirm]').click();
  await until(() => !row.querySelector('[data-account-delete-confirm]').disabled && row.querySelector('.account-confirm .status').textContent.trim().length > 0);
  assert.equal(qa('li.account-entry').length, 3);
  assert.equal(document.activeElement, row.querySelector('.account-confirm .status'));
  assert.equal(row.querySelector('[data-account-delete-confirm]').disabled, false);
});

test('a refused session says nothing was deleted', async t => {
  const target = entries(2)[0];
  await browser(t, {
    handler: async (url, options) => (options.method === 'DELETE' ? json({ error: 'forbidden' }, 403) : json(signedIn(2))),
  });
  await until(() => qa('li.account-entry').length === 2);
  const row = q(`[data-account-entry="${target.id}"]`);
  row.querySelector('[data-account-delete-open]').click();
  row.querySelector('[data-account-delete-confirm]').click();
  await until(() => !row.querySelector('[data-account-delete-confirm]').disabled && row.querySelector('.account-confirm .status').textContent.trim().length > 0);
  assert.equal(qa('li.account-entry').length, 2);
  assert.equal(document.activeElement, row.querySelector('.account-confirm .status'));
});

test('sign out posts to /auth/logout and lands on the notice', async t => {
  const ui = await browser(t, {
    handler: async (url, options) => (options.method === 'POST' ? new Response(null, { status: 204 }) : json(signedIn(2))),
  });
  await until(() => qa('li.account-entry').length === 2);
  q('[data-account-signout]').click();
  await until(() => qa('[data-provider]').length === 4);
  const posts = ui.calls.filter(call => call.options.method === 'POST');
  assert.equal(posts.length, 1);
  assert.equal(posts[0].url, '/auth/logout');
  assert.equal(posts[0].options.credentials, 'same-origin');
  assert.equal(posts[0].options.headers.authorization, undefined);
  assert.equal(document.activeElement, q('[data-account-notice]'));
  assert.ok(q('[data-account-notice]').textContent.trim().length > 0);
});

test('a failed sign-out keeps the signed-in view and raises an alert', async t => {
  await browser(t, {
    handler: async (url, options) => (options.method === 'POST' ? json({ error: 'failed' }, 500) : json(signedIn(2))),
  });
  await until(() => qa('li.account-entry').length === 2);
  q('[data-account-signout]').click();
  await until(() => q('[data-account-alert] [role="alert"]'));
  assert.equal(qa('li.account-entry').length, 2);
  assert.equal(document.activeElement, q('[data-account-alert] [role="alert"]'));
  assert.equal(q('[data-account-signout]').disabled, false);
});

test('deleting the account sends DELETE /api/me only after the confirmation', async t => {
  const ui = await browser(t, {
    handler: async (url, options) => (options.method === 'DELETE' ? json({ deleted: true, snapshots: 2 }) : json(signedIn(2))),
  });
  await until(() => qa('li.account-entry').length === 2);
  const open = q('[data-account-erase-open]');
  const box = q('.account-danger .account-confirm');
  assert.equal(box.hidden, true);
  open.click();
  assert.equal(box.hidden, false);
  assert.equal(open.getAttribute('aria-expanded'), 'true');
  assert.equal(document.activeElement, q('[data-account-erase-confirm]'));
  assert.equal(ui.calls.filter(call => call.options.method === 'DELETE').length, 0);

  q('[data-account-erase-confirm]').click();
  await until(() => qa('[data-provider]').length === 4);
  const deletes = ui.calls.filter(call => call.options.method === 'DELETE');
  assert.equal(deletes.length, 1);
  assert.equal(deletes[0].url, '/api/me');
  assert.equal(deletes[0].options.credentials, 'same-origin');
  assert.equal(deletes[0].options.headers.authorization, undefined);
  assert.equal(document.activeElement, q('[data-account-notice]'));
  assert.ok(q('[data-account-notice]').textContent.trim().length > 0);
});

test('Escape closes the account confirmation and returns focus to its opener', async t => {
  await browser(t, { handler: async () => json(signedIn(1)) });
  await until(() => qa('li.account-entry').length === 1);
  const open = q('[data-account-erase-open]');
  open.click();
  const box = q('.account-danger .account-confirm');
  box.dispatchEvent(new (q('body').ownerDocument.defaultView.KeyboardEvent)('keydown', { key: 'Escape', bubbles: true }));
  assert.equal(box.hidden, true);
  assert.equal(document.activeElement, open);
});

for (const outcome of ['unavailable', 'failed', 'denied']) test(`?auth=${outcome} shows a notice and leaves the address bar`, async t => {
  await browser(t, { url: `https://example.test/account?auth=${outcome}`, handler: async () => json(signedOut()) });
  await until(() => qa('[data-provider]').length === 4);
  assert.ok(q('[data-account-notice]').textContent.trim().length > 0);
  assert.equal(location.search, '');
  assert.equal(q('[data-account-notice]').classList.contains('account-notice-warn'), outcome !== 'unavailable');
});

test('an unknown auth value is removed while other parameters and the hash stay', async t => {
  await browser(t, { url: 'https://example.test/account?auth=x&keep=1#h', handler: async () => json(signedOut()) });
  await until(() => qa('[data-provider]').length === 4);
  assert.equal(location.search, '?keep=1');
  assert.equal(location.hash, '#h');
});

test('a label and a host from the server stay inert text', async t => {
  const label = '<img src=x onerror="alert(1)">@evil';
  const host = '<script>x</script>';
  await browser(t, {
    handler: async () => json(signedIn(1, { label, snapshots: [{ ...entries(1)[0], host }] })),
  });
  await until(() => qa('li.account-entry').length === 1);
  assert.equal(qa('main img').length, 0);
  assert.equal(qa('main script').length, 0);
  assert.ok(q('.account-label').textContent.includes(label));
  assert.ok(q('li.account-entry h3').textContent.includes(host));
});

test('a signed-in answer announces the change to other tabs, a signed-out one does not', async t => {
  const listen = () => {
    const channel = new BroadcastChannel('xsnapshot:account');
    const messages = [];
    channel.addEventListener('message', event => messages.push(event.data));
    t.after(() => channel.close());
    return { channel, messages };
  };

  const signed = listen();
  await browser(t, { handler: async () => json(signedIn(1)) });
  await until(() => signed.messages.length === 1);
  assert.deepEqual(signed.messages, [{ type: 'account-changed' }]);
  signed.channel.close();

  const out = listen();
  await browser(t, { handler: async () => json(signedOut()) });
  await until(() => qa('[data-provider]').length === 4);
  await new Promise(resolve => setTimeout(resolve, 50));
  assert.deepEqual(out.messages, []);
  out.channel.close();
});
