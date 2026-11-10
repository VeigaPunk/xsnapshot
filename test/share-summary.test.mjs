import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { shareSummary } from '../functions/_lib/share-summary.js';
import { onRequestGet } from '../functions/s/[id].js';
const fixture=JSON.parse(readFileSync(new URL('../public/fixtures/sample-snapshot.json',import.meta.url),'utf8'));
const id='d'.repeat(32);
const raw=JSON.stringify(fixture);
const htmlRequest=()=>new Request(`https://example.test/s/${id}`,{headers:{accept:'text/html'}});
const env=()=>({SNAPSHOTS:{get:async()=>({text:async()=>raw})}});

test('a missing sheet still links both machine-readable routes and renders no pre',()=>{
 const dom=new JSDOM(shareSummary(null,id));
 const access=dom.window.document.querySelector('.snapshot-access');
 assert.ok(access);
 assert.equal(access.querySelector('pre'),null);
 assert.equal(access.querySelector(`a[href="/s/${id}.md"]`).getAttribute('type'),'text/markdown');
 assert.equal(access.querySelector(`a[href="/api/snapshots/${id}"]`).getAttribute('rel'),'alternate');
 assert.ok(access.textContent.includes('could not be rendered as a sheet'));
 dom.window.close();
});

test('the brief sheet is escaped into the pre without injecting markup',()=>{
 const sheet='# xsnapshot of <host> & "quoted" \'single\' </pre><script>alert(1)</script>';
 const html=shareSummary(sheet,id);
 assert.ok(html.includes('&lt;host&gt;'));
 assert.ok(html.includes('&amp;'));
 assert.ok(html.includes('&quot;quoted&quot;'));
 assert.ok(html.includes('&#39;single&#39;'));
 assert.ok(!html.includes('<script>'));
 assert.ok(!html.includes('</pre><script>'));
 const dom=new JSDOM(html);
 const pre=dom.window.document.querySelector('.snapshot-access pre');
 assert.ok(pre.classList.contains('snapshot-sheet'));
 assert.equal(pre.textContent,sheet);
 assert.equal(dom.window.document.querySelector('script'),null);
 dom.window.close();
});

test('shared HTML and Link header expose the exact JSON route without script execution',async()=>{
 const response=await onRequestGet({params:{id},request:htmlRequest(),env:env()});
 assert.equal(response.status,200);assert.equal(response.headers.get('link'),`</api/snapshots/${id}>; rel="alternate"; type="application/json"`);
 const dom=new JSDOM(await response.text());assert.equal(dom.window.document.querySelector('.snapshot-access a[href="/api/snapshots/'+id+'"]').getAttribute('href'),`/api/snapshots/${id}`);assert.equal(dom.window.document.querySelectorAll('#xsnapshot-data').length,1);dom.window.close();
});

test('dollar replacement tokens in stored JSON stay literal and do not duplicate the shell',async()=>{
 const data={...fixture,notes:['$& $` $\' $$']};const stored=JSON.stringify(data);
 const response=await onRequestGet({params:{id},request:htmlRequest(),env:{SNAPSHOTS:{get:async()=>({text:async()=>stored})}}});
 const dom=new JSDOM(await response.text());assert.deepEqual(JSON.parse(dom.window.document.querySelector('#xsnapshot-data').textContent),data);assert.equal(dom.window.document.querySelectorAll('html').length,1);dom.window.close();
});
