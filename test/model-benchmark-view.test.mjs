import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import {createModelBenchmarkInspector} from '../public/assets/model-benchmark-view.js';
import {benchmarkFixture} from '../test-support/model-benchmark-fixture.mjs';
function setup(t){
 const dom=new JSDOM('<main></main>',{url:'https://example.test'}),saved=new Map();
 for(const [key,value]of Object.entries({document:dom.window.document,Node:dom.window.Node,fetch:()=>{throw Error('Model benchmark must not fetch');}})){saved.set(key,Object.getOwnPropertyDescriptor(globalThis,key));Object.defineProperty(globalThis,key,{value,writable:true,configurable:true});}
 t.after(()=>{dom.window.close();for(const [key,value]of saved){if(value)Object.defineProperty(globalThis,key,value);else delete globalThis[key];}});
 const root=createModelBenchmarkInspector('test');document.querySelector('main').append(root);return {dom,root,input:root.querySelector('input'),phase:root.querySelector('select'),run:root.querySelectorAll('select')[1],status:root.querySelector('.status'),clear:root.querySelector('button'),download:root.querySelectorAll('button')[1],result:root.querySelector('.model-benchmark-result')};
}
const flush=()=>new Promise(resolve=>setImmediate(resolve));
function select(c,text=JSON.stringify(benchmarkFixture())){Object.defineProperty(c.input,'files',{value:[{size:typeof text==='string'?text.length:100,text:typeof text==='function'?text:async()=>text}],configurable:true});c.input.dispatchEvent(new c.dom.window.Event('change'));}
function filter(c,value){c.phase.value=value;c.phase.dispatchEvent(new c.dom.window.Event('change'));}
test('model benchmark filter distinguishes phases and keeps labels inert',async t=>{
 const c=setup(t),data=benchmarkFixture();data[0].model_type='<img src=x>';select(c,JSON.stringify(data));await flush();assert.equal(c.run.options.length,3);assert.match(c.result.textContent,/Prompt processing/);assert.equal(c.root.querySelector('img'),null);
 filter(c,'generation');assert.equal(c.run.options.length,1);assert.match(c.result.textContent,/Text generation/);assert.match(c.result.textContent,/75 tokens\/s/);assert.match(c.result.textContent,/not a prediction/);
 filter(c,'combined');assert.match(c.result.textContent,/not a standalone generation speed/);assert.equal(c.download.disabled,false);
});
test('model benchmark missing filter results recover and invalid replacement clears stale output',async t=>{
 const c=setup(t);select(c,JSON.stringify([benchmarkFixture()[0]]));await flush();filter(c,'generation');assert.equal(c.run.disabled,true);assert.match(c.result.textContent,/No recorded tests/);
 filter(c,'all');assert.equal(c.run.disabled,false);select(c,'broken');await flush();assert.equal(c.result.textContent,'');assert.equal(c.download.disabled,true);assert.equal(c.input.getAttribute('aria-invalid'),'true');
 select(c);await flush();assert.equal(c.input.hasAttribute('aria-invalid'),false);c.clear.click();assert.equal(c.phase.disabled,true);assert.equal(c.clear.disabled,true);assert.equal(document.activeElement,c.input);
});
test('model benchmark reading and clear restore live status and placeholder',async t=>{
 const c=setup(t);let resolve;
 assert.match(c.result.textContent,/Choose a llama-bench JSON file/);
 select(c,()=>new Promise(r=>resolve=r));
 assert.equal(c.status.textContent,'Reading model benchmark locally…');assert.equal(c.status.getAttribute('aria-live'),'polite');assert.equal(c.result.textContent,'','the existing result clears while reading');
 c.clear.click();assert.match(c.result.textContent,/Choose a llama-bench JSON file/);
 resolve(JSON.stringify(benchmarkFixture()));await flush();assert.match(c.status.textContent,/cleared/);assert.match(c.result.textContent,/Choose a llama-bench JSON file/);assert.equal(c.download.disabled,true);
});
test('model benchmark clear and replacement invalidate pending reads',async t=>{
 const c=setup(t);let resolve;select(c,()=>new Promise(r=>resolve=r));c.clear.click();resolve(JSON.stringify(benchmarkFixture()));await flush();assert.match(c.status.textContent,/cleared/);assert.equal(c.download.disabled,true);
 select(c,()=>new Promise(r=>resolve=r));select(c);await flush();resolve('broken');await flush();assert.match(c.status.textContent,/Imported 3/);assert.equal(c.download.disabled,false);
});
test('model benchmark report is a local aggregate download with graceful failure',async t=>{
 const c=setup(t),blobs=[],names=[],originalCreate=URL.createObjectURL,originalRevoke=URL.revokeObjectURL;
 URL.createObjectURL=blob=>{blobs.push(blob);return 'blob:test';};URL.revokeObjectURL=()=>{};c.dom.window.HTMLAnchorElement.prototype.click=function(){names.push(this.download);};
 t.after(()=>{URL.createObjectURL=originalCreate;URL.revokeObjectURL=originalRevoke;});select(c);await flush();c.download.click();assert.deepEqual(names,['xsnapshot-model-benchmark.json']);const text=await blobs[0].text();assert.doesNotMatch(text,/\/private|samples_ns/);assert.equal(JSON.parse(text).results.length,3);
 URL.createObjectURL=()=>{throw Error('no download');};c.download.click();assert.match(c.status.textContent,/could not start/);
});
