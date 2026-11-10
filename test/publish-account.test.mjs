// Publish-panel account states. jsdom is not a browser/layout test.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { JSDOM } from 'jsdom';
import { announceAccountChange } from '../public/assets/account-state.js';

const page = name => readFileSync(new URL(`../public/${name}`, import.meta.url), 'utf8');
const fixture = JSON.parse(page('fixtures/sample-snapshot.json'));
const hash = text => createHash('sha256').update(text).digest('hex');
let serial = 0;
const id = 'a'.repeat(32), token = 'b'.repeat(43);
const receipt = {id, delete_token:token, path:`/s/${id}`, delete_path:`/api/snapshots/${id}`};
const response = (body, status=201) => new Response(JSON.stringify(body), {status, headers:{'content-type':'application/json'}});
const isoDay = value => new Date(Date.parse(value)).toISOString().slice(0, 10);
const entryId = n => hash('entry-' + n).slice(0, 32);
const day = offset => new Date(Date.UTC(2026, 10, 10) + offset * 86400000).toISOString();
const entries = count => Array.from({length:count}, (_, i) => ({
  id: entryId(i), path: `/s/${entryId(i)}`, published_at: day(-i * 3), expires_at: day(180 - i * 3),
  snapshot_id: day(-i * 3 - 1).slice(0, 10), host: i === count - 1 ? 'oldest-workstation' : `machine-${String(i + 1).padStart(2, '0')}`,
}));
const signedIn = (count, extra = {}) => ({signed_in:true, provider:'github', label:'@octo', limit:10, retention_days:180, providers:['google','github','x','kimi'], snapshots:entries(count), ...extra});
const signedOut = (providers = ['google','github','x','kimi']) => ({signed_in:false, providers});

function capture() {
 const bodies = new Map([['REPORT.md','# Report\n## Privacy\nExcluded: credentials.'], ['etc/example.conf','local-only config']]);
 const data = structuredClone(fixture);
 data.artifacts = [...bodies].map(([path,text]) => ({path,bytes:Buffer.byteLength(text),sha256:hash(text)}));
 const config = data.artifacts[1];
 data.config_index = [{...config,source:'/etc/example.conf',snapshot_sha256:config.sha256,redactions:0}];
 data.privacy.config_files_captured = 1;
 bodies.set('data/snapshot.json', JSON.stringify(data));
 bodies.set('ARTIFACTS.sha256', [...bodies].map(([path,text]) => `${hash(text)}  ${path}`).join('\n')+'\n');
 return [...bodies].map(([path,text]) => ({name:path.split('/').pop(),webkitRelativePath:`capture/${path}`,size:Buffer.byteLength(text),arrayBuffer:async()=>new TextEncoder().encode(text).buffer}));
}
async function until(predicate) {
 for (let i=0;i<400;i++) { if (predicate()) return; await new Promise(resolve => setTimeout(resolve,5)); }
 assert.fail('DOM state did not settle');
}
/** `me` answers `/api/me`; `fetch` sees every other request. */
async function browser(t, {me={signed_in:false,providers:[]}, fetch=async()=>{throw Error('unexpected network request');}}={}) {
 const dom = new JSDOM(page('index.html'), {url:'https://example.test/'});
 const state = {me};
 const answer = (url, options) => url === '/api/me'
  ? (typeof state.me === 'function' ? state.me() : Promise.resolve(new Response(JSON.stringify(state.me), {status:200, headers:{'content-type':'application/json'}})))
  : fetch(url, options);
 const saved = new Map();
 for (const [key,value] of Object.entries({document:dom.window.document, Node:dom.window.Node, location:dom.window.location, sessionStorage:dom.window.sessionStorage, navigator:{clipboard:{writeText:async()=>{}}}, fetch:answer, crypto:globalThis.crypto})) {
  saved.set(key,Object.getOwnPropertyDescriptor(globalThis,key));
  Object.defineProperty(globalThis,key,{value,configurable:true,writable:true});
 }
 t.after(() => {for (const [key,descriptor] of saved) {if (descriptor) Object.defineProperty(globalThis,key,descriptor); else delete globalThis[key];} dom.window.close();});
 await import(`../public/assets/home.js?publish-account=${++serial}`);
 const select = (selector,files) => {
  const input = document.querySelector(selector);
  Object.defineProperty(input,'files',{value:files,configurable:true});
  input.dispatchEvent(new dom.window.Event('change'));
 };
 const review = () => {const check=document.querySelector('.publish > label input');check.checked=true;check.dispatchEvent(new dom.window.Event('change'));};
 return {
  dom, state, review,
  load: async()=>{select('[data-folder]',capture());await until(()=>document.querySelector('.publish'));},
  destination: () => document.querySelector('[data-publish-destination]'),
  focus: () => dom.window.dispatchEvent(new dom.window.Event('focus')),
 };
}

test('signed out with providers offers sign-in in a new tab and no destination choice', async t => {
 const ui = await browser(t, {me: signedOut()});
 await ui.load();
 const destination = ui.destination();
 assert.ok(destination);
 assert.equal(destination.nextElementSibling.tagName, 'BUTTON');
 const signin = destination.querySelector('[data-account-signin]');
 assert.equal(signin.getAttribute('href'), '/account');
 assert.equal(signin.getAttribute('target'), '_blank');
 assert.match(signin.getAttribute('rel'), /noopener/);
 assert.equal(destination.querySelectorAll('input[type=radio]').length, 0);
 assert.equal(document.querySelectorAll('.publish > label').length, 1);
});

for (const [name, me] of [
 ['a 500 answer', () => Promise.resolve(response({error:'unavailable'}, 500))],
 ['a thrown request', () => Promise.reject(Error('offline'))],
]) test(`${name} leaves the destination unknown: no sign-in, no radios, no cookie`, async t => {
 const calls = [];
 const ui = await browser(t, {me, fetch: async (url, options) => {
  calls.push({url, options});
  const sid = options.headers['x-snapshot-id'];
  return response({id:sid, path:'/s/'+sid, delete_token:options.headers['x-delete-token'], delete_path:'/api/snapshots/'+sid, owner:false, expires_at:day(30)});
 }});
 await ui.load();
 await until(() => ui.destination().textContent.length > 0);
 const destination = ui.destination();
 assert.equal(destination.querySelector('[data-account-signin]'), null);
 assert.equal(destination.querySelectorAll('input[type=radio]').length, 0);
 ui.review();
 document.querySelector('.publish > button').click();
 await until(() => document.querySelector('.result-card'));
 assert.equal(calls.length, 1);
 assert.equal(calls[0].url, '/api/snapshots');
 assert.equal(calls[0].options.credentials, 'omit');
});

test('signed in keeps the publication in the account and shows its expiry, account link and replaced snapshot', async t => {
 const list = signedIn(10);
 const oldest = list.snapshots.at(-1);
 const calls = [];
 const ui = await browser(t, {me: list, fetch: async (url, options) => {
  calls.push({url, options});
  const sid = options.headers['x-snapshot-id'];
  return response({id:sid, path:'/s/'+sid, delete_token:options.headers['x-delete-token'], delete_path:'/api/snapshots/'+sid, owner:true, rotated_id:oldest.id, expires_at:day(180)});
 }});
 await ui.load();
 await until(() => ui.destination().querySelectorAll('input[type=radio]').length === 2);
 const destination = ui.destination();
 assert.equal(destination.querySelector('[data-destination="account"]').checked, true);
 assert.equal(destination.querySelector('[data-destination="anonymous"]').checked, false);
 assert.equal(destination.querySelector('[role=radiogroup]').getAttribute('aria-labelledby'), destination.querySelector('.kicker').id);
 const accountLabel = destination.querySelector('[data-destination="account"]').closest('label').textContent;
 assert.ok(accountLabel.includes('signed in as @octo (GitHub)'), accountLabel);
 assert.ok(!accountLabel.includes(',@'), accountLabel);
 ui.review();
 document.querySelector('.publish > button').click();
 await until(() => document.querySelector('.result-card'));
 assert.equal(calls.length, 1);
 assert.equal(calls[0].url, '/api/snapshots');
 const options = calls[0].options;
 assert.equal(options.method, 'POST');
 assert.equal(options.credentials, 'same-origin');
 for (const [key, value] of Object.entries({redirect:'error', cache:'no-store', referrerPolicy:'no-referrer'})) assert.equal(options[key], value);
 assert.match(options.headers['x-snapshot-id'], /^[a-f0-9]{32}$/);
 assert.match(options.headers['x-delete-token'], /^[A-Za-z0-9_-]{43}$/);
 assert.equal(options.body, new TextDecoder().decode(await capture().find(file => file.name === 'snapshot.json').arrayBuffer()));
 const card = document.querySelector('.result-card');
 assert.match(card.querySelector('[data-result-expires]').textContent, new RegExp(isoDay(day(180))));
 assert.ok(card.querySelector('[data-result-account] a[href="/account"]'));
 assert.match(card.querySelector('[data-result-rotated]').textContent, new RegExp(oldest.host));
 assert.equal(card.querySelector('[data-result-not-kept]'), null);
});

test('a signed-in user can publish without the account: no cookie, no account row', async t => {
 const calls = [];
 const ui = await browser(t, {me: signedIn(2), fetch: async (url, options) => {
  calls.push({url, options});
  const sid = options.headers['x-snapshot-id'];
  return response({id:sid, path:'/s/'+sid, delete_token:options.headers['x-delete-token'], delete_path:'/api/snapshots/'+sid, owner:false, rotated_id:null, expires_at:day(30)});
 }});
 await ui.load();
 await until(() => ui.destination().querySelectorAll('input[type=radio]').length === 2);
 const anonymous = ui.destination().querySelector('[data-destination="anonymous"]');
 anonymous.checked = true;
 anonymous.dispatchEvent(new ui.dom.window.Event('change'));
 ui.review();
 document.querySelector('.publish > button').click();
 await until(() => document.querySelector('.result-card'));
 assert.equal(calls.length, 1);
 assert.equal(calls[0].options.credentials, 'omit');
 assert.equal(document.querySelector('.result-card [data-result-account]'), null);
 assert.equal(document.querySelector('.result-card [data-result-not-kept]'), null);
});

for (const [count, shown] of [[10, true], [9, false]]) test(`a list of ${count} ${shown ? 'names' : 'does not name'} the snapshot an eleventh publication deletes`, async t => {
 const list = signedIn(count);
 const oldest = list.snapshots.at(-1);
 const ui = await browser(t, {me: list});
 await ui.load();
 await until(() => ui.destination().querySelectorAll('input[type=radio]').length === 2);
 const text = ui.destination().textContent;
 assert.equal(text.includes(oldest.host), shown);
});

test('a signed-out publication sends no cookie and a forged receipt still shows no result', async t => {
 const calls = [];
 const ui = await browser(t, {me: signedOut(), fetch: async (url, options) => {
  calls.push({url, options});
  return response({...receipt, delete_token:'c'.repeat(43), owner:false, expires_at:day(30)});
 }});
 await ui.load();
 await until(() => ui.destination().querySelector('[data-account-signin]'));
 ui.review();
 document.querySelector('.publish > button').click();
 await until(() => document.querySelector('.publish > .status').textContent.includes('uncertain'));
 assert.equal(calls.length, 1);
 assert.equal(calls[0].options.credentials, 'omit');
 assert.equal(document.querySelector('.result-card'), null);
});

test('a re-check after signing in keeps the loaded record and the review checkbox', async t => {
 const ui = await browser(t, {me: signedOut(['github'])});
 await ui.load();
 await until(() => ui.destination().querySelector('[data-account-signin]'));
 const render = document.querySelector('.render');
 const record = document.querySelector('#specs').textContent;
 ui.review();
 ui.state.me = signedIn(1);
 ui.focus();
 await until(() => ui.destination().querySelectorAll('input[type=radio]').length === 2);
 assert.equal(document.querySelector('.render'), render);
 assert.equal(document.querySelector('#specs').textContent, record);
 assert.equal(document.querySelector('.publish > label input').checked, true);
 assert.equal(ui.destination().querySelector('[data-destination="account"]').checked, true);
});

test('another tab signing in shows the destination without a focus or visibility event', async t => {
 const ui = await browser(t, {me: signedOut(['github'])});
 await ui.load();
 await until(() => ui.destination().querySelector('[data-account-signin]'));
 ui.state.me = signedIn(1);
 announceAccountChange();
 await until(() => ui.destination().querySelectorAll('input[type=radio]').length === 2);
 assert.equal(ui.destination().querySelector('[data-destination="account"]').checked, true);
});

test('a label with markup stays inert text in the destination', async t => {
 const ui = await browser(t, {me: signedIn(1, {label:'<img src=x onerror=alert(1)>'})});
 await ui.load();
 await until(() => ui.destination().querySelectorAll('input[type=radio]').length === 2);
 const destination = ui.destination();
 assert.equal(destination.querySelector('img'), null);
 assert.match(destination.textContent, /<img src=x onerror=alert\(1\)>/);
});

test('a kept publication the site did not record says it was not kept', async t => {
 const ui = await browser(t, {me: signedIn(1), fetch: async (url, options) => {
  const sid = options.headers['x-snapshot-id'];
  return response({id:sid, path:'/s/'+sid, delete_token:options.headers['x-delete-token'], delete_path:'/api/snapshots/'+sid, owner:false, rotated_id:null, expires_at:day(30)});
 }});
 await ui.load();
 await until(() => ui.destination().querySelectorAll('input[type=radio]').length === 2);
 ui.review();
 document.querySelector('.publish > button').click();
 await until(() => document.querySelector('.result-card'));
 assert.ok(document.querySelector('.result-card [data-result-not-kept]'));
});
