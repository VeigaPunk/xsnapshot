import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {onRequestPost as publish} from '../functions/api/snapshots.js';
import {onRequestGet, onRequestHead, onRequestDelete} from '../functions/api/snapshots/[id].js';
import {onRequestGet as page, onRequestDelete as pageDelete} from '../functions/s/[id].js';
import {sha256Hex} from '../public/assets/schema.js';
import {CONTENT_SECURITY_POLICY} from '../functions/_lib/security.js';

const raw=readFileSync(new URL('../public/fixtures/sample-snapshot.json',import.meta.url),'utf8');
const id='a'.repeat(32), params={id};
const request=(method='POST',headers={'content-type':'application/json'})=>new Request('https://example.test/api/snapshots',{
 method,headers,...(method==='POST'?{body:raw}:{}),
});
function protectedError(response){
 assert.equal(response.status,503);
 assert.equal(response.headers.get('retry-after'),'30');
 assert.equal(response.headers.get('content-security-policy'),CONTENT_SECURITY_POLICY);
 assert.equal(response.headers.get('cache-control'),'no-store');
 assert.equal(response.headers.get('referrer-policy'),'no-referrer');
 assert.ok(!response.headers.has('access-control-allow-origin'));
}
const diagnostic='synthetic private storage diagnostic';
const failure=async()=>{throw Error(diagnostic);};

test('browser publication stays on the same origin; CLI JSON remains supported',async()=>{
 for(const [origin,status] of [['https://elsewhere.invalid',403],['null',403],['https://example.test',201],[undefined,201]]){
  let writes=0;
  const env={SNAPSHOTS:{get(){},put(){writes++;return {};}}};
  const response=await publish({env,request:request('POST',{'content-type':'application/json',...(origin?{origin}:{})})});
  assert.equal(response.status,status);assert.equal(writes,status===201?1:0);
 }
});
test('publication requires JSON, including ordinary charset parameters',async()=>{
 for(const [type,status] of [['text/plain',415],['application/jsonp',415],['',415],['application/json',201],['Application/JSON; Charset=UTF-8',201]]){
  let stored;
  const env={SNAPSHOTS:{get(){},put(key,body){stored=body;return {};}}};
  const response=await publish({env,request:request('POST',type?{'content-type':type}:{})});
  assert.equal(response.status,status);assert.equal(stored,status===201?raw:undefined);
 }
});
test('raw JSON and shared HTML failures return protected responses without diagnostics',async()=>{
 for(const [handler,bucket] of [
  [onRequestGet,{get:failure}],
  [onRequestGet,{get:async()=>({arrayBuffer:failure})}],
  [page,{get:failure}],
  [page,{get:async()=>({text:failure})}],
 ]){
  const response=await handler({env:{SNAPSHOTS:bucket},params,request:request('GET',{})});
  protectedError(response);assert.ok(!(await response.text()).includes(diagnostic));
 }
});
test('failed availability checks return a bodyless protected HEAD response',async()=>{
 const response=await onRequestHead({env:{SNAPSHOTS:{get(){},head:failure}},params,request:request('HEAD',{})});
 protectedError(response);assert.equal(await response.text(),'');
});
test('deletion failures preserve recovery and never claim success',async()=>{
 const token='B'.repeat(43), tokenHash=await sha256Hex(token);
 for(const handler of [onRequestDelete,pageDelete]){
  for(const bucket of [
   {get(){},head:failure,delete(){}},
   {get(){},head:async()=>({customMetadata:{token_sha256:tokenHash}}),delete:failure},
  ]){
   const response=await handler({env:{SNAPSHOTS:bucket},params,request:request('DELETE',{authorization:'Bearer '+token})});
   protectedError(response);
   const body=await response.text();
   assert.match(body,/Could not confirm deletion/);
   assert.ok(!body.includes(diagnostic));assert.ok(!body.includes(token));
   assert.ok(!JSON.parse(body).deleted);
  }
 }
});
test('foreign browser deletion is rejected before touching storage',async()=>{
 for(const handler of [onRequestDelete,pageDelete]){
  let reads=0;
  const response=await handler({env:{SNAPSHOTS:{get(){},head(){reads++;}}},params,request:request('DELETE',{origin:'https://elsewhere.invalid'})});
  assert.equal(response.status,403);assert.equal(reads,0);
 }
});
test('unparseable and null browser origins are rejected before touching storage',async()=>{
 for(const handler of [onRequestDelete,pageDelete]){
  for(const origin of ['null','not a url']){
   let reads=0;
   const response=await handler({env:{SNAPSHOTS:{get(){},head(){reads++;}}},params,request:request('DELETE',{origin})});
   assert.equal(response.status,403);assert.equal(reads,0);
  }
 }
});
test('publication failure tells the owner to retain and reuse the recovery receipt',async()=>{
 const token='B'.repeat(43), recoveryId=(await sha256Hex(token)).slice(0,32);
 const response=await publish({env:{SNAPSHOTS:{get(){},put:failure}},request:request('POST',{
  'content-type':'application/json','x-snapshot-id':recoveryId,'x-delete-token':token,
 })});
 protectedError(response);
 const body=await response.text();assert.match(body,/retry the same publication/);
 assert.ok(!body.includes(diagnostic));assert.ok(!body.includes(token));
});
