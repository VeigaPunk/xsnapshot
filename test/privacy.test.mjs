import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inspectPublishText, MAX_BYTES } from '../public/assets/schema.js';
import { onRequestPost } from '../functions/api/snapshots.js';
const fixture = JSON.parse(readFileSync(new URL('../public/fixtures/sample-snapshot.json', import.meta.url)));
const raw = patch => JSON.stringify({ ...fixture, ...patch });
const bad = [
  {notes:['8f1c2d3e-4a5b-4c6d-8e9f-0a1b2c3d4e5f']},
  {notes:['00:00:5e:00:53:0a']}, {notes:['192.0.2.53']},
  {notes:['password=abcdefghijklmnop']}, {API_TOKEN:'abcdefghijklmnop'},
  {org_id:'org-abcdefghijklmnop'}, {'packages.all[0]':'192.0.2.53'},
  {packagesExtra:{all:['192.0.2.53']}}, {artifacts:[{sha256:'192.0.2.53'}]},
  {notes:['x'.repeat(500001)+' Bearer exampletokenvalue123']},
  {notes:['\u0074oken=abcdefghijklmnop']},
  {'192.0.2.53':'value'}, {os:{version:'192.0.2.53'}},
  {notes:['2001:db8:abcd:12::7']}, {notes:['2001:DB8:0:0:8:800:200C:417A']},
  {network:{address:'fe80::abcd%enp4s0'}}, {notes:['https://[2001:db8::1]:8443/']},
  {'2001:db8::1':'label'}, {artifacts:[{sha256:'2001:db8::1'}]},
  {notes:['fd00:1234:5678:9abc::1/64']}, {notes:['::ffff:192.0.2.1']},
  {notes:['-----BEGIN ENCRYPTED PRIVATE KEY-----']},
];
for (const [i, patch] of bad.entries()) test(`privacy bypass ${i + 1} is blocked`, () => assert.equal(inspectPublishText(raw(patch)).ok,false));
test('JSON duplicate and escaped duplicate keys fail closed', () => {
  for (const text of [raw({notes:[]}).replace('"notes":[]','"notes":["192.0.2.53"],"notes":[]'),raw({notes:[]}).replace('"notes":[]','"notes":[],"no\\u0074es":[]')]) assert.equal(inspectPublishText(text).code,'duplicate_key');
});
test('numeric lexemes cannot hide a machine ID', () => assert.equal(inspectPublishText(raw({notes:[]}).replace('"notes":[]','"notes":12345678901234567890123456789012')).ok,false));
test('over-deep input is rejected before recursive scan', () => assert.equal(inspectPublishText(raw({notes:[]}).replace('"notes":[]','"notes":'+'['.repeat(70)+'0'+']'.repeat(70))).code,'too_deep'));
test('sample package versions remain informational',()=>assert.equal(inspectPublishText(raw({})).ok,true));
test('size bound uses UTF-8 bytes',()=>assert.equal(inspectPublishText(raw({notes:['é'.repeat(MAX_BYTES/2)]})).code,'too_large'));
test('server privacy denial never touches R2 or echoes values',async()=>{
  let puts=0;
  const env={SNAPSHOTS:{get(){},put(){puts++;}}};
  for(const patch of bad) {
    const response=await onRequestPost({env,request:new Request('https://example.test/api/snapshots',{method:'POST',headers:{'content-type':'application/json'},body:raw(patch)})});
    assert.equal(response.status,400);
    const body=await response.text(); assert.ok(!body.includes('192.0.2.53')); assert.ok(!body.includes('abcdefghijklmnop'));
    assert.ok(!body.includes('2001:')); assert.ok(!body.includes('fe80:')); assert.ok(!body.includes('fd00:'));
  }
  assert.equal(puts,0);
});
test('server stores exactly reviewed original whitespace bytes',async()=>{
  let stored;
  const text=JSON.stringify(fixture,null,3)+'\n';
  const env={SNAPSHOTS:{get(){},put(key,body){stored=body;}}};
  const response=await onRequestPost({env,request:new Request('https://example.test/api/snapshots',{method:'POST',headers:{'content-type':'application/json'},body:text})});
  assert.equal(response.status,201); assert.equal(stored,text);
});
test('server rejects BOM instead of rewriting the published bytes',async()=>{
 const response=await onRequestPost({env:{SNAPSHOTS:{get(){},put(){throw Error('must not store')}}},request:new Request('https://example.test/api/snapshots',{method:'POST',headers:{'content-type':'application/json'},body:'\ufeff'+raw({})})}); assert.equal(response.status,400);
});
test('server cancels streaming oversized body',async()=>{
 let cancelled=false;
 const stream=new ReadableStream({pull(controller){controller.enqueue(new Uint8Array(1024*1024));},cancel(){cancelled=true;}});
 const request=new Request('https://example.test/api/snapshots',{method:'POST',headers:{'content-type':'application/json'},body:stream,duplex:'half'});
 const response=await onRequestPost({env:{SNAPSHOTS:{get(){},put(){throw Error('must not store')}}},request});
 assert.equal(response.status,413);assert.equal(cancelled,true);
});
test('server rejects a finite body one byte over the limit and cancels the stream',async()=>{
 let cancelled=false,sent=0;
 const head=new TextEncoder().encode(raw({}));
 const stream=new ReadableStream({
  pull(controller){
   if(sent>MAX_BYTES){controller.close();return;}
   const size=Math.min(1024*1024,MAX_BYTES+1-sent);
   const chunk=new Uint8Array(size).fill(0x20);
   if(sent===0)chunk.set(head.subarray(0,size));
   sent+=size;controller.enqueue(chunk);
  },
  cancel(){cancelled=true;},
 });
 const request=new Request('https://example.test/api/snapshots',{method:'POST',headers:{'content-type':'application/json'},body:stream,duplex:'half'});
 const response=await onRequestPost({env:{SNAPSHOTS:{get(){},put(){throw Error('must not store')}}},request});
 assert.equal(response.status,413);assert.equal(cancelled,true);
});
test('server rejects a body with an invalid UTF-8 byte inside a string',async()=>{
 let puts=0;
 const text=raw({}),bytes=new TextEncoder().encode(text),at=text.indexOf('Synthetic');
 assert.ok(at>0);
 bytes[at]=0xff;
 const response=await onRequestPost({env:{SNAPSHOTS:{get(){},put(){puts++;}}},request:new Request('https://example.test/api/snapshots',{method:'POST',headers:{'content-type':'application/json'},body:bytes})});
 assert.equal(response.status,400);assert.equal((await response.json()).error,'invalid_utf8');assert.equal(puts,0);
});
for (const patch of [{notes:['{"api_key":"abcdefghijklmnop"}']},{notes:['"password": "abcd"']},{'machine-id':'1234567890123456'},{API_TOKEN:123456789012},{token:'<actual-secret-here>'}]) test(`short/quoted/structured secret ${JSON.stringify(patch).slice(0,45)}`,()=>assert.equal(inspectPublishText(raw(patch)).ok,false));
test('numeric-heavy payload is bounded by token count',()=>assert.equal(inspectPublishText(raw({notes:Array(100000).fill(0)})).code,'too_complex'));

test('JSON-escaped IPv6 separators cannot bypass the privacy gate',()=>{
 const text=raw({notes:['2001:db8::1']}).replace('2001:db8::1','2001\\u003adb8\\u003a\\u003a1');
 assert.equal(inspectPublishText(text).code,'privacy_blocked');
});

