/** Full application contract flow. Simulated DOM/R2, not Cloudflare or browser QA. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { JSDOM } from 'jsdom';
import { onRequestPost as publish } from '../functions/api/snapshots.js';
import { onRequestGet as get, onRequestDelete as remove } from '../functions/api/snapshots/[id].js';
import { onRequestGet as view } from '../functions/s/[id].js';

const read=path=>readFileSync(new URL(`../public/${path}`,import.meta.url),'utf8');
const hash=text=>createHash('sha256').update(text).digest('hex');
async function until(check) {for(let i=0;i<400;i++){if(check())return;await new Promise(resolve=>setTimeout(resolve,5));}assert.fail('Application flow did not settle');}

test('folder → privacy review → publish → native workbench → shared viewer → delete',async t=>{
 const fixture=JSON.parse(read('fixtures/sample-snapshot.json'));
 const bodies=new Map([['REPORT.md','# Reviewed fixture\nExcluded: credentials.'],['etc/example.conf','local config stays local']]);
 fixture.artifacts=[...bodies].map(([path,text])=>({path,sha256:hash(text),bytes:Buffer.byteLength(text)}));
 fixture.config_index=[{...fixture.artifacts[1],source:'/etc/example.conf',snapshot_sha256:fixture.artifacts[1].sha256,redactions:0}];fixture.privacy.config_files_captured=1;
 const original=JSON.stringify(fixture,null,2)+'\n';bodies.set('data/snapshot.json',original);
 bodies.set('ARTIFACTS.sha256',[...bodies].map(([path,text])=>`${hash(text)}  ${path}`).join('\n')+'\n');
 const files=[...bodies].map(([path,text])=>({name:path.split('/').pop(),size:Buffer.byteLength(text),webkitRelativePath:`capture/${path}`,arrayBuffer:async()=>new TextEncoder().encode(text).buffer}));
 const objects=new Map();const calls=[];const copied=[];
 const env={SNAPSHOTS:{
  async put(key,text,options){objects.set(key,{text,options});},
  async get(key){const object=objects.get(key);return object?{text:async()=>object.text,arrayBuffer:async()=>new TextEncoder().encode(object.text).buffer,customMetadata:object.options.customMetadata}:null;},
  async head(key){return this.get(key);},async delete(key){objects.delete(key);},
 },ASSETS:{fetch:async()=>new Response(read('view.html'),{headers:{'content-type':'text/html'}})}};
 const route=async(path,options={})=>{
  const request=new Request(new URL(path,'https://example.test'),options);const url=new URL(request.url);
  // The account state is not part of this flow: answer it without recording a call.
  if(url.pathname==='/api/me')return new Response(JSON.stringify({signed_in:false,providers:[]}),{status:200,headers:{'content-type':'application/json'}});
  calls.push({path:url.pathname,method:request.method});
  const id=url.pathname.split('/').pop();const context={request,env,params:{id}};
  if(url.pathname==='/api/snapshots'&&request.method==='POST')return publish(context);
  if(url.pathname.startsWith('/api/snapshots/'))return request.method==='DELETE'?remove(context):get(context);
  if(url.pathname.startsWith('/s/'))return view(context);
  throw Error(`Unexpected request ${request.method} ${url.pathname}`);
 };
 const saved=new Map();const windows=[];
 const set=(key,value)=>{if(!saved.has(key))saved.set(key,Object.getOwnPropertyDescriptor(globalThis,key));Object.defineProperty(globalThis,key,{value,configurable:true,writable:true});};
 const load=(html,url)=>{const dom=new JSDOM(html,{url});windows.push(dom);for(const key of ['document','Node','location','sessionStorage'])set(key,dom.window[key]);return dom;};
 t.after(()=>{windows.forEach(dom=>dom.window.close());for(const [key,descriptor] of saved){if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];}});
 let dom=load(read('index.html'),'https://example.test/');set('fetch',route);set('navigator',{clipboard:{writeText:async text=>copied.push(text)}});
 await import('../public/assets/home.js?contract-flow');
 const folder=document.querySelector('[data-folder]');Object.defineProperty(folder,'files',{value:files});folder.dispatchEvent(new dom.window.Event('change'));
 await until(()=>document.querySelector('.publish'));
 assert.equal(calls.length,0);assert.equal(objects.size,0);assert.equal(document.querySelector('.publish button').disabled,true);
 const review=document.querySelector('.publish > label input');review.checked=true;review.dispatchEvent(new dom.window.Event('change'));
 document.querySelector('.publish > button').click();await until(()=>document.querySelector('.result-card'));
 assert.equal(objects.size,1);const [stored]=objects.values();assert.equal(stored.text,original);assert.ok(!stored.text.includes('local config stays local'));
 const link=document.querySelector('.result-card a').getAttribute('href');const id=link.split('/').pop();const token=sessionStorage.getItem(`xsnapshot:delete:${id}`);
 assert.ok(token);assert.ok(!JSON.stringify(stored).includes(token));
 const workbench=document.querySelector('.workbench');workbench.querySelector('[data-goal=models]').click();
 assert.match(workbench.querySelector('.calculation-result').textContent,/Within the chosen assumptions/);
 const rebuildTab=workbench.querySelector('[data-goal=rebuild]');rebuildTab.click();document.getElementById(rebuildTab.getAttribute('aria-controls')).querySelector('.workbench-actions button').click();await Promise.resolve();
 assert.match(copied[0],/REBUILD CHECKLIST/);assert.ok(copied[0].includes('/etc/example.conf'));assert.ok(!copied[0].includes(token));
 assert.equal(calls.length,1); // Local tools did not make another request.
 assert.equal(await (await route(`/api/snapshots/${id}`)).text(),original);
 const html=await (await route(link,{headers:{accept:'text/html'}})).text();assert.ok(!html.includes(token));
 dom=load(html,`https://example.test${link}`);sessionStorage.setItem(`xsnapshot:delete:${id}`,token);
 await (await import('../public/assets/viewer.js')).boot(document.querySelector('#xsnapshot-app'));
 assert.ok(document.querySelector('#specs').textContent.includes('Example Eight-Core Processor'));
 assert.ok(document.querySelector('.workbench a[download]').href.endsWith(`/api/snapshots/${id}`));
 assert.match(document.querySelector('.rebuild-plan').value,/REBUILD CHECKLIST/);
 const deleteConsent=document.querySelector('[data-delete-consent]');deleteConsent.checked=true;deleteConsent.dispatchEvent(new dom.window.Event('change'));
 document.querySelector('.delete').dispatchEvent(new dom.window.Event('submit',{cancelable:true}));await until(()=>document.querySelector('.delete .status').textContent.startsWith('Deleted.'));
 assert.equal(objects.size,0);assert.equal(sessionStorage.length,0);assert.equal((await route(`/api/snapshots/${id}`)).status,404);assert.equal((await route(link)).status,404);
 assert.deepEqual(calls.filter(call=>call.method==='POST').map(call=>call.path),['/api/snapshots']);
});

