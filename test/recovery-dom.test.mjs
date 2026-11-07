import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { createPublication, recoveryText } from '../public/assets/publication.js';
import { mountRecovery } from '../public/assets/recovery-page.js';
// This module is mounted explicitly, so import it without a global document.
const page=readFileSync(new URL('../public/recover.html',import.meta.url),'utf8');
const response=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json'}});
async function until(predicate){for(let i=0;i<400;i++){if(predicate())return;await new Promise(resolve=>setTimeout(resolve,5));}assert.fail('Recovery state did not settle');}
async function browser(t,fetch=async()=>{throw Error('unexpected network');}){
  const dom=new JSDOM(page,{url:'https://example.test/recover.html'}),saved=new Map();
  for(const [key,value]of Object.entries({document:dom.window.document,location:dom.window.location,sessionStorage:dom.window.sessionStorage,fetch})){saved.set(key,Object.getOwnPropertyDescriptor(globalThis,key));Object.defineProperty(globalThis,key,{value,configurable:true,writable:true});}
  t.after(()=>{dom.window.close();for(const [key,value]of saved){if(value)Object.defineProperty(globalThis,key,value);else delete globalThis[key];}});
  mountRecovery(document.querySelector('[data-recovery-page]'));
  const receipt=await createPublication();const text=recoveryText(receipt,location.origin);
  const select=file=>{const input=document.querySelector('[data-recovery-file]');Object.defineProperty(input,'files',{value:[file],configurable:true});input.dispatchEvent(new dom.window.Event('change'));};
  const load=async()=>{select(new File([text],'private-recovery.json'));await until(()=>document.querySelector('.recovery-loaded'));};
  const consent=()=>{const c=document.querySelector('[data-recovery-consent]');c.checked=true;c.dispatchEvent(new dom.window.Event('change'));};
  const submit=()=>document.querySelector('form').dispatchEvent(new dom.window.Event('submit',{cancelable:true}));
  return {dom,receipt,text,select,load,consent,submit};
}
test('receipt import is local, hides the token and requires explicit consent for deletion',async t=>{
  const calls=[];let finish;const ui=await browser(t,(url,options)=>{calls.push({url,options});return new Promise(resolve=>{finish=resolve;});});await ui.load();
  assert.equal(calls.length,0);assert.equal(sessionStorage.length,0);assert.ok(!document.body.textContent.includes(ui.receipt.delete_token));assert.ok(!document.body.innerHTML.includes(ui.receipt.delete_token));
  ui.submit();assert.equal(calls.length,0);ui.consent();ui.submit();ui.submit();assert.equal(calls.length,1);
  assert.equal(calls[0].url,ui.receipt.delete_path);assert.equal(calls[0].options.headers.authorization,'Bearer '+ui.receipt.delete_token);assert.equal(calls[0].options.redirect,'error');assert.equal(calls[0].options.credentials,'omit');assert.equal(document.querySelector('[data-recovery-file]').disabled,true);
  finish(response({deleted:true,id:ui.receipt.id}));await until(()=>document.querySelector('[data-recovery-delete-status]').textContent.startsWith('Deleted.'));ui.submit();assert.equal(calls.length,1);assert.equal(document.querySelector('[data-recovery-file]').disabled,false);
});
test('availability is a deliberate bodyless HEAD without the token; 404 is not permanent cancellation',async t=>{
  const calls=[];const ui=await browser(t,async(url,options)=>{calls.push({url,options});return new Response(null,{status:404});});await ui.load();document.querySelector('.recovery-actions button').click();await until(()=>document.querySelector('[data-recovery-check-status]').textContent.startsWith('Not found'));
  assert.equal(calls.length,1);assert.equal(calls[0].options.method,'HEAD');assert.equal(calls[0].options.headers,undefined);assert.ok(!JSON.stringify(calls).includes(ui.receipt.delete_token));assert.match(document.querySelector('[data-recovery-check-status]').textContent,/not a permanent cancellation/);
});
test('failed, mismatched and missing deletions retain the receipt and require renewed consent',async t=>{
  const replies=[()=>{throw Error('lost response');},()=>response({deleted:true,id:'b'.repeat(32)}),()=>response({error:'not_found'},404),()=>response({error:'unauthorized'},401)];let calls=0;
  const ui=await browser(t,async()=>replies[calls++]());await ui.load();
  for(let i=0;i<replies.length;i++){ui.consent();ui.submit();await until(()=>!document.querySelector('[data-recovery-clear]').disabled);assert.ok(document.querySelector('.recovery-loaded'));assert.equal(document.querySelector('form button').disabled,true);assert.equal(document.querySelector('[data-recovery-consent]').checked,false);assert.ok(!document.querySelector('[data-recovery-delete-status]').textContent.startsWith('Deleted.'));}
  assert.equal(calls,4);
});
test('new or invalid selection clears old capability; clear cancels stale file completion',async t=>{
  const ui=await browser(t);await ui.load();ui.select(new File(['invalid'],'invalid.json'));await until(()=>document.querySelector('[data-recovery-status]').textContent.includes('Choose the private'));assert.equal(document.querySelector('.recovery-loaded'),null);
  let finish;ui.select({size:ui.text.length,text:()=>new Promise(resolve=>{finish=resolve;})});document.querySelector('[data-recovery-clear]').click();finish(ui.text);await new Promise(resolve=>setTimeout(resolve,20));assert.equal(document.querySelector('.recovery-loaded'),null);assert.match(document.querySelector('[data-recovery-status]').textContent,/cleared/);
});
test('foreign-site receipts cannot trigger requests or inject a destination',async t=>{
  let calls=0;const ui=await browser(t,async()=>{calls++;});const text=recoveryText(ui.receipt,'https://other.test');ui.select(new File([text],'foreign.json'));await until(()=>document.querySelector('[data-recovery-status]').textContent.includes('different site'));assert.equal(calls,0);assert.equal(document.querySelector('.recovery-loaded'),null);assert.ok(!document.body.innerHTML.includes('other.test'));
});
test('stale availability cannot replace a newer selection or deletion result',async t=>{
  let finishHead;const ui=await browser(t,async(url,options)=>options.method==='HEAD'?new Promise(resolve=>{finishHead=resolve;}):response({deleted:true,id:ui.receipt.id}));await ui.load();document.querySelector('.recovery-actions button').click();ui.consent();ui.submit();await until(()=>document.querySelector('[data-recovery-delete-status]').textContent.startsWith('Deleted.'));finishHead(new Response(null,{status:200}));await new Promise(resolve=>setTimeout(resolve,20));assert.equal(document.querySelector('[data-recovery-check-status]').textContent,'');
  document.querySelector('.recovery-actions button').click();document.querySelector('[data-recovery-clear]').click();finishHead(new Response(null,{status:200}));await new Promise(resolve=>setTimeout(resolve,20));assert.equal(document.querySelector('.recovery-loaded'),null);assert.match(document.querySelector('[data-recovery-status]').textContent,/cleared/);
});
test('pagehide clears a loaded secret and a pending delete cannot mutate a later receipt',async t=>{
  let finish;const ui=await browser(t,()=>new Promise(resolve=>{finish=resolve;}));await ui.load();ui.consent();ui.submit();ui.dom.window.dispatchEvent(new ui.dom.window.Event('pagehide'));
  assert.equal(document.querySelector('.recovery-loaded'),null);assert.equal(document.querySelector('[data-recovery-file]').disabled,false);assert.match(document.querySelector('[data-recovery-status]').textContent,/cleared when this page was left/);
  await ui.load();finish(response({deleted:true,id:ui.receipt.id}));await new Promise(resolve=>setTimeout(resolve,20));assert.equal(document.querySelector('[data-recovery-delete-status]').textContent,'');assert.equal(document.querySelector('[data-recovery-consent]').disabled,false);
});
