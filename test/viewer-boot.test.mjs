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
