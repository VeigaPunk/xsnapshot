import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { createGGUFInspector } from '../public/assets/gguf-view.js';
import { makeGGUF, asArrayBuffer } from '../test-support/gguf-fixture.mjs';

function setup(t) {
 const dom=new JSDOM('<main></main>',{url:'https://example.test'}),saved=new Map();
 for(const [key,value]of Object.entries({document:dom.window.document,Node:dom.window.Node,fetch:()=>{throw Error('GGUF must not fetch');}})){saved.set(key,Object.getOwnPropertyDescriptor(globalThis,key));Object.defineProperty(globalThis,key,{value,writable:true,configurable:true});}
 t.after(()=>{dom.window.close();for(const [key,value]of saved){if(value)Object.defineProperty(globalThis,key,value);else delete globalThis[key];}});
 const root=createGGUFInspector('test');document.querySelector('main').append(root);
 return {dom,root,input:root.querySelector('input'),status:root.querySelector('.status'),clear:root.querySelector('button'),download:root.querySelectorAll('button')[1]};
}
const flush=()=>new Promise(resolve=>setImmediate(resolve));
function select(c,file){Object.defineProperty(c.input,'files',{value:[file],configurable:true});c.input.dispatchEvent(new c.dom.window.Event('change'));}
function file(data=makeGGUF()){return {size:data.length,slice:()=>({arrayBuffer:async()=>asArrayBuffer(data)})};}
test('GGUF inspector renders selected metadata as inert text with honest limits',async t=>{
 const c=setup(t);select(c,file(makeGGUF([['general.architecture',8,'qwen3'],['general.name',8,'<img src=x>'],['split.count',2,2],['split.no',2,0]])));await flush();
 assert.match(c.status.textContent,/not run or verified/);assert.equal(c.root.querySelector('img'),null);assert.match(c.root.textContent,/<img src=x>/);assert.match(c.root.textContent,/one shard/);assert.match(c.root.textContent,/File size is not runtime memory/);assert.equal(c.download.disabled,false);
 assert.ok(c.input.getAttribute('aria-describedby').includes(c.status.id));
});
test('GGUF invalid replacement clears previous metadata and remains recoverable',async t=>{
 const c=setup(t);select(c,file());await flush();assert.match(c.root.textContent,/Synthetic local model/);
 select(c,file(Buffer.alloc(24)));await flush();assert.match(c.status.textContent,/not a GGUF/);assert.equal(c.root.querySelector('.gguf-result').textContent,'');assert.equal(c.download.disabled,true);assert.equal(c.input.getAttribute('aria-invalid'),'true');
 select(c,file());await flush();assert.equal(c.input.hasAttribute('aria-invalid'),false);assert.equal(c.download.disabled,false);
 c.clear.click();assert.equal(c.root.querySelector('.gguf-result > p').textContent,'Choose a GGUF file to show its declared metadata here.');assert.equal(c.root.querySelector('.gguf-result > p').hasAttribute('class'),false);assert.equal(c.clear.disabled,true);assert.equal(document.activeElement,c.input);
});
test('GGUF clear and a newer selection supersede pending reads',async t=>{
 const c=setup(t);let resolve;const pending={size:24,slice:()=>({arrayBuffer:()=>new Promise(r=>resolve=r)})};
 select(c,pending);assert.equal(c.clear.disabled,false);c.clear.click();resolve(new ArrayBuffer(24));await flush();assert.match(c.status.textContent,/cleared/);assert.equal(c.input.hasAttribute('aria-invalid'),false);
 select(c,pending);select(c,file());await flush();resolve(new ArrayBuffer(24));await flush();assert.match(c.status.textContent,/Metadata inspected/);assert.equal(c.download.disabled,false);
});
test('GGUF local report excludes file names and templates and handles download failures',async t=>{
 const c=setup(t),urls=[],clicks=[];const originalCreate=URL.createObjectURL,originalRevoke=URL.revokeObjectURL;
 URL.createObjectURL=blob=>{urls.push(blob);return 'blob:synthetic';};URL.revokeObjectURL=()=>{};
 c.dom.window.HTMLAnchorElement.prototype.click=function(){clicks.push(this.download);};
 t.after(()=>{URL.createObjectURL=originalCreate;URL.revokeObjectURL=originalRevoke;});
 const data=makeGGUF([['general.architecture',8,'qwen3'],['tokenizer.chat_template',8,'private-template']]);select(c,{...file(data),name:'private-name.gguf'});await flush();c.download.click();
 assert.deepEqual(clicks,['xsnapshot-model-inspection.json']);const report=await urls[0].text();assert.doesNotMatch(report,/private-template|private-name/);assert.match(report,/gguf-inspection\/v1/);
 URL.createObjectURL=()=>{throw Error('no downloads');};c.download.click();assert.match(c.status.textContent,/could not start/);
});
