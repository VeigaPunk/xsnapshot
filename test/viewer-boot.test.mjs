import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const fixture = JSON.parse(readFileSync(new URL('../public/fixtures/sample-snapshot.json', import.meta.url)));

test('booting the sample with a section fragment focuses its heading', async t => {
 const dom = new JSDOM('<p data-viewer-mode></p><main id="app"></main>', { url: 'https://example.test/view.html?demo=1#storage' }), saved = new Map();
 const globals = { document:dom.window.document, Node:dom.window.Node, location:dom.window.location, window:dom.window,
  fetch:async url => { assert.equal(url, '/fixtures/sample-snapshot.json'); return new Response(JSON.stringify(fixture)); } };
 for (const [key, value] of Object.entries(globals)) {
  saved.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
  Object.defineProperty(globalThis, key, {value, configurable:true, writable:true});
 }
 t.after(() => { dom.window.close(); for (const [key, descriptor] of saved) { if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key]; } });
 const { boot } = await import('../public/assets/viewer.js');
 await boot(document.querySelector('#app'));
 assert.equal(document.activeElement, document.querySelector('#storage h2'));
});

test('booting the sample with a malformed fragment still renders every section', async t => {
 const dom = new JSDOM('<p data-viewer-mode></p><main id="app"></main>', { url: 'https://example.test/view.html?demo=1#%' }), saved = new Map();
 const globals = { document:dom.window.document, Node:dom.window.Node, location:dom.window.location, window:dom.window,
  fetch:async url => { assert.equal(url, '/fixtures/sample-snapshot.json'); return new Response(JSON.stringify(fixture)); } };
 for (const [key, value] of Object.entries(globals)) {
  saved.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
  Object.defineProperty(globalThis, key, {value, configurable:true, writable:true});
 }
 t.after(() => { dom.window.close(); for (const [key, descriptor] of saved) { if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key]; } });
 assert.equal(location.hash, '#%');
 const { boot } = await import('../public/assets/viewer.js');
 await boot(document.querySelector('#app'));
 assert.equal(document.querySelector('.viewer-state'), null);
 assert.equal(document.querySelectorAll('.block').length, 18);
 assert.ok(document.querySelector('.workbench'));
});

test('neutral shell and state links use clean URLs and restore the record heading', async t => {
 const html = readFileSync(new URL('../public/view.html',import.meta.url),'utf8');
 const dom = new JSDOM(html, { url: 'https://example.test/view' });
 const shell = dom.window.document.querySelector('[data-viewer-subject]');
 const lede = dom.window.document.querySelector('[data-viewer-lede]');
 assert.equal(shell.textContent,'A machine record');
 assert.match(lede.textContent,/Open a local snapshot/);
 const keys=['document','Node','location','window'],saved=new Map();
 for(const key of keys){saved.set(key,Object.getOwnPropertyDescriptor(globalThis,key));Object.defineProperty(globalThis,key,{value:dom.window[key],configurable:true,writable:true});}
 t.after(() => {
  dom.window.close();
  for(const [key,descriptor] of saved){if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];}
 });
 const { boot } = await import('../public/assets/viewer.js');
 const root = dom.window.document.getElementById('xsnapshot-app');
 root.replaceChildren(root.querySelector('.viewer-state') || []);
 await boot(root);
 assert.equal(root.querySelectorAll('.viewer-state').length,1);
 assert.equal(root.querySelector('.viewer-state-actions a').getAttribute('href'),'/#share');
 assert.equal(root.querySelector('.viewer-state-actions a[href$="demo=1"]').getAttribute('href'),'/view?demo=1');
 const { renderSnapshot } = await import('../public/assets/viewer.js');
 renderSnapshot(root,fixture,{mode:'sample'});
 assert.equal(shell.textContent,'This setup');
 assert.doesNotMatch(dom.window.document.querySelector('h1').textContent,/Your/);
});

test('viewer shell describes a record and retains noindex', () => {
 const html=readFileSync(new URL('../public/view.html',import.meta.url),'utf8');
 const dom = new JSDOM(html);
 assert.equal(dom.window.document.querySelector('meta[name="robots"]').content,'noindex');
 assert.ok(dom.window.document.querySelector('meta[name="description"]').content.length>0);
 assert.equal(dom.window.document.querySelector('.site-footer a[href="/view?demo=1"]').textContent,'Explore the sample');
 assert.equal(dom.window.document.querySelector('.site-footer a[href="/recover"]').textContent,'Recover a publication');
});
