// DOM-flow tests only. jsdom is not a browser/layout or Cloudflare runtime test.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { JSDOM } from 'jsdom';

const page = name => readFileSync(new URL(`../public/${name}`, import.meta.url), 'utf8');
const fixture = JSON.parse(page('fixtures/sample-snapshot.json'));
const hash = text => createHash('sha256').update(text).digest('hex');
let serial = 0;
const id = 'a'.repeat(32), token = 'b'.repeat(43);
const receipt = {id, delete_token:token, path:`/s/${id}`, delete_path:`/api/snapshots/${id}`};
const response = (body, status=201) => new Response(JSON.stringify(body), {status, headers:{'content-type':'application/json'}});
function capture() {
 const bodies = new Map([['REPORT.md','# Report\n## Privacy\nExcluded: credentials. <b>inert report</b>'], ['etc/example.conf','local-only config']]);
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
async function browser(t, {viewer=false, fetch=async()=>{throw Error('unexpected network request');}}={}) {
 const dom = new JSDOM(viewer ? page('view.html') : page('index.html'), {url:viewer ? `https://example.test/s/${id}` : 'https://example.test/'});
 const saved = new Map();
 for (const [key,value] of Object.entries({document:dom.window.document, Node:dom.window.Node, location:dom.window.location, sessionStorage:dom.window.sessionStorage, navigator:{clipboard:{writeText:async()=>{}}}, fetch})) {
  saved.set(key,Object.getOwnPropertyDescriptor(globalThis,key));
  Object.defineProperty(globalThis,key,{value,configurable:true,writable:true});
 }
 t.after(() => {dom.window.close(); for (const [key,descriptor] of saved) {if (descriptor) Object.defineProperty(globalThis,key,descriptor); else delete globalThis[key];}});
 const select = (selector,files) => {
  const input = document.querySelector(selector);
  Object.defineProperty(input,'files',{value:files,configurable:true});
  input.dispatchEvent(new dom.window.Event('change'));
 };
 const review = () => {const check=document.querySelector('.publish input');check.checked=true;check.dispatchEvent(new dom.window.Event('change'));};
 if (!viewer) await import(`../public/assets/home.js?test=${++serial}`);
 else {
  // Avoid the auto-boot path: invoke boot against a synthetic embedded capture.
  const root = document.querySelector('#xsnapshot-app'); root.removeAttribute('id');
  const embedded = document.createElement('script'); embedded.id='xsnapshot-data'; embedded.type='application/json'; embedded.textContent=JSON.stringify(fixture); document.body.append(embedded);
  sessionStorage.setItem(`xsnapshot:delete:${id}`, token);
  await (await import('../public/assets/viewer.js')).boot(root);
 }
 return {dom,select,review,load:async()=>{select('[data-folder]',capture());await until(()=>document.querySelector('.publish'));},submit:()=>document.querySelector('.delete').dispatchEvent(new dom.window.Event('submit',{cancelable:true}))};
}

test('folder review stays local, inert, consent-gated, exact-byte and single-submit', async t => {
 const calls=[];let finish;
 const ui=await browser(t,{fetch:(url,options)=>{calls.push({url,options});return new Promise(resolve=>{finish=resolve;});}});
 const files=capture(); const expected=new TextDecoder().decode(await files.find(file=>file.name==='snapshot.json').arrayBuffer());
 ui.select('[data-folder]',files); await until(()=>document.querySelector('.publish'));
 assert.equal(calls.length,0);
 assert.match(document.querySelector('.report-review pre').textContent, /<b>inert report<\/b>/);
 assert.equal(document.querySelector('.report-review b'),null);
 const publish=document.querySelector('.publish button');assert.equal(publish.disabled,true);
 ui.review();assert.equal(publish.disabled,false);publish.click();publish.click();
 assert.equal(calls.length,1);assert.equal(calls[0].url,'/api/snapshots');assert.equal(calls[0].options.body,expected);
 assert.equal(document.querySelector('[data-folder]').disabled,true);
 finish(response(receipt)); await until(()=>document.querySelector('.result-card'));
 assert.equal(sessionStorage.getItem(`xsnapshot:delete:${id}`),token);assert.equal(publish.disabled,true);
 assert.equal(document.querySelector('[data-folder]').disabled,false);
 ui.select('[data-file]',[new File([JSON.stringify(fixture)],'snapshot.json')]);
 await until(()=>document.querySelector('.publish h2')?.textContent==='Preview only');
 ui.review();assert.equal(document.querySelector('.publish button').disabled,true);assert.equal(calls.length,1);
});

for (const [name,reply] of [
 ['storage failure after a possible write',()=>response({error:'store_failed'},500)],
 ['intermediary 502',()=>new Response('Bad gateway',{status:502})],
 ['request timeout',()=>response({error:'timeout'},408)],
 ['malformed validation response',()=>new Response('Bad request',{status:400})],
 ['malformed success',()=>response({})],
 ['non-created success',()=>response(receipt,200)],
 ['invalid delete token',()=>response({...receipt,delete_token:'invalid'})],
 ['non-string receipt fields',()=>response({...receipt,delete_token:[token]})],
 ['network exception',()=>{throw Error('offline');}],
]) test(`${name} locks uncertain publish against repeated clicks`, async t => {
 let calls=0;const ui=await browser(t,{fetch:async()=>{calls++;return reply();}});
 await ui.load();ui.review();const publish=document.querySelector('.publish button');publish.click();
 await until(()=>document.querySelector('.status').textContent.includes('uncertain'));
 publish.click();ui.review();publish.click();assert.equal(calls,1);assert.equal(publish.disabled,true);
 assert.equal(document.querySelector('.result-card'),null);assert.equal(sessionStorage.length,0);
});

test('explicit pre-write validation rejection allows a deliberate retry', async t => {
 let calls=0;const ui=await browser(t,{fetch:async()=>{calls++;return response({error:'privacy_blocked',message:'Correct the source capture.'},400);}});
 await ui.load();ui.review();const publish=document.querySelector('.publish button');publish.click();
 await until(()=>!publish.disabled);assert.equal(calls,1);assert.match(document.querySelector('.status').textContent,/Correct/);
});

test('new selection cancels an older import and stops remaining reads', async t => {
 const ui=await browser(t);const files=capture();let release;let reads=0;
 for (const file of files) {const read=file.arrayBuffer;file.arrayBuffer=async()=>{reads++;if(file.name==='snapshot.json') await new Promise(resolve=>{release=resolve;});return read();};}
 ui.select('[data-folder]',files);await until(()=>release);
 ui.select('[data-file]',[new File([JSON.stringify(fixture)],'snapshot.json')]);
 await until(()=>document.querySelector('.publish h2')?.textContent==='Preview only');
 release();await new Promise(resolve=>setTimeout(resolve,30));
 assert.equal(reads,1);assert.equal(document.querySelector('.publish h2').textContent,'Preview only');
});

test('new import aborts a pending sample fetch and keeps the newer preview', async t => {
 let sampleSignal;
 const ui=await browser(t,{fetch:async(url,{signal})=>{sampleSignal=signal;return new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}));}});
 document.querySelector('[data-sample]').click();await until(()=>sampleSignal);
 ui.select('[data-file]',[new File([JSON.stringify(fixture)],'snapshot.json')]);
 await until(()=>document.querySelector('.publish h2')?.textContent==='Preview only');assert.equal(sampleSignal.aborted,true);
});

test('delete is single-flight, clears its token and cannot replace a success', async t => {
 const calls=[];let finish;
 const ui=await browser(t,{viewer:true,fetch:(url,options)=>{calls.push({url,options});return new Promise(resolve=>{finish=resolve;});}});
 const input=document.querySelector('.delete input'),button=document.querySelector('.delete button');
 assert.equal(input.value,token);ui.submit();ui.submit();assert.equal(calls.length,1);assert.equal(button.disabled,true);assert.equal(input.disabled,true);
 assert.equal(calls[0].options.headers.authorization,`Bearer ${token}`);
 finish(response({deleted:true},200));await until(()=>document.querySelector('.delete .status').textContent.startsWith('Deleted.'));
 ui.submit();assert.equal(calls.length,1);assert.equal(input.value,'');assert.equal(sessionStorage.length,0);assert.equal(button.disabled,true);
});

test('uncertain delete retains token for a safe retry; 404 confirms it is gone', async t => {
 let calls=0;const ui=await browser(t,{viewer:true,fetch:async()=>{if(++calls===1)throw Error('response lost');return response({error:'not_found'},404);}});
 ui.submit();await until(()=>document.querySelector('.delete .status').textContent.includes('could not be confirmed'));
 assert.equal(document.querySelector('.delete input').value,token);assert.equal(document.querySelector('.delete button').disabled,false);
 ui.submit();await until(()=>document.querySelector('.delete .status').textContent.includes('already unavailable'));
 assert.equal(calls,2);assert.equal(sessionStorage.length,0);assert.equal(document.querySelector('.delete button').disabled,true);
});

test('missing delete token never sends a request', async t => {
 let calls=0;const ui=await browser(t,{viewer:true,fetch:async()=>{calls++;}});
 document.querySelector('.delete input').value=' ';ui.submit();assert.equal(calls,0);assert.match(document.querySelector('.delete .status').textContent,/Enter the delete token/);
});
