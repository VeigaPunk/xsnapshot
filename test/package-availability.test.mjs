import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { compareSnapshots } from '../public/assets/comparison.js';

const fixture = JSON.parse(readFileSync(new URL('../public/fixtures/sample-snapshot.json', import.meta.url)));
test('unavailable native package queries stay unknown in the viewer and comparison', async t => {
 const dom = new JSDOM('<main></main>'), saved = new Map();
 for (const [key, value] of Object.entries({ document:dom.window.document, Node:dom.window.Node, fetch:() => {throw Error('No network');} })) {
  saved.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
  Object.defineProperty(globalThis, key, {value, configurable:true, writable:true});
 }
 t.after(() => { dom.window.close(); for (const [key, descriptor] of saved) { if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key]; } });
 const { renderSnapshot } = await import('../public/assets/viewer.js');
 const data = structuredClone(fixture);
 data.packages = { manager:'<img src=x onerror=alert(1)>', all:null, all_count:null, explicit:null, explicit_count:null, foreign:[], foreign_count:0 };
 const before = JSON.stringify(data);
 renderSnapshot(document.querySelector('main'), data);
 const section = document.querySelector('#packages');
 assert.match(section.textContent, /Installed, Explicit: unavailable or not applicable, not confirmed empty/);
 assert.match(section.textContent, /Package manager/);
 assert.equal(section.querySelectorAll('img').length, 0);
 assert.equal(JSON.stringify(data), before);
 const comparison = compareSnapshots(fixture, data);
 assert.equal(comparison.packages.available, false);
 assert.deepEqual(comparison.packages.rows, []);
});

// No viewer-boot test file is on the VIEWER lane list; this file already
// renders through viewer.js in jsdom, so the boot regression lives here.
test('a malformed URL hash never replaces the rendered sample with the failure state', async t => {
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
 const root = document.querySelector('#app');
 await boot(root);
 assert.equal(root.querySelector('.viewer-state'), null);
 assert.equal(root.querySelectorAll('.block').length, 18);
 assert.ok(root.querySelector('.workbench'));
 assert.equal(document.querySelector('[data-viewer-mode]').textContent, 'Synthetic sample · read-only');
});
