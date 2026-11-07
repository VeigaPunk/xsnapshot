import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { shareSummary } from '../functions/_lib/share-summary.js';
import { onRequestGet } from '../functions/s/[id].js';
const fixture=JSON.parse(readFileSync(new URL('../public/fixtures/sample-snapshot.json',import.meta.url),'utf8'));
const id='d'.repeat(32);

test('static machine-readable summary is available without JavaScript',()=>{
 const dom=new JSDOM(shareSummary(JSON.stringify(fixture),id));
 assert.ok(dom.window.document.body.textContent.includes('Example Eight-Core Processor'));
 assert.equal(dom.window.document.querySelector('a').getAttribute('href'),`/api/snapshots/${id}`);
 assert.ok(dom.window.document.body.textContent.includes('Actual config file bodies and REPORT.md stay local'));
 dom.window.close();
});
test('captured text cannot inject HTML into the server summary',()=>{
 const data=structuredClone(fixture);data.hardware.cpu.model='<img src=x onerror=alert(1)> & "quoted"';
 const dom=new JSDOM(shareSummary(JSON.stringify(data),id));
 assert.equal(dom.window.document.querySelector('img'),null);assert.ok(dom.window.document.body.textContent.includes(data.hardware.cpu.model));dom.window.close();
});
test('non-primitive or missing inventory fields are not invented',()=>{
 const data=structuredClone(fixture);data.hardware.gpu.vram={guess:'24 GB'};
 assert.ok(!shareSummary(JSON.stringify(data),id).includes('24 GB'));
 assert.ok(shareSummary('{}',id).includes('Not recorded'));
});
test('shared HTML and Link header expose the exact JSON route without script execution',async()=>{
 const raw=JSON.stringify(fixture);const response=await onRequestGet({params:{id},request:new Request(`https://example.test/s/${id}`),env:{SNAPSHOTS:{get:async()=>({text:async()=>raw})}}});
 assert.equal(response.status,200);assert.equal(response.headers.get('link'),`</api/snapshots/${id}>; rel="alternate"; type="application/json"`);
 const dom=new JSDOM(await response.text());assert.equal(dom.window.document.querySelector('.snapshot-access a').getAttribute('href'),`/api/snapshots/${id}`);assert.equal(dom.window.document.querySelectorAll('#xsnapshot-data').length,1);dom.window.close();
});

test('dollar replacement tokens in stored JSON stay literal and do not duplicate the shell',async()=>{
 const data={...fixture,notes:['$& $` $\' $$']};const raw=JSON.stringify(data);
 const response=await onRequestGet({params:{id},request:new Request(`https://example.test/s/${id}`),env:{SNAPSHOTS:{get:async()=>({text:async()=>raw})}}});
 const dom=new JSDOM(await response.text());assert.deepEqual(JSON.parse(dom.window.document.querySelector('#xsnapshot-data').textContent),data);assert.equal(dom.window.document.querySelectorAll('html').length,1);dom.window.close();
});
