import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createPublication,matchingPublication,publicationHeaders,recoveryText} from '../public/assets/publication.js';
import {inspectPublishText,sha256Hex} from '../public/assets/schema.js';
import {onRequestPost} from '../functions/api/snapshots.js';
const raw=readFileSync(new URL('../public/fixtures/sample-snapshot.json',import.meta.url),'utf8');
function bucket({failAfterWrite=false}={}){
 const objects=new Map();let writes=0,failed=false;
 return {objects,get writes(){return writes;},async get(key){const item=objects.get(key);return item?{customMetadata:item.options.customMetadata,text:async()=>item.text}:null;},async put(key,text,options){
  assert.equal(options.onlyIf.get('if-none-match'),'*');writes++;
  if(objects.has(key))return null;
  objects.set(key,{text,options});if(failAfterWrite&&!failed){failed=true;throw Error('response failed after write');}return {key};
 }};
}
const publish=(storage,receipt,body=raw,headers=publicationHeaders(receipt))=>onRequestPost({env:{SNAPSHOTS:storage},request:new Request('https://example.test/api/snapshots',{method:'POST',headers,body})});
test('private recovery credentials are random, valid and only match their own server receipt',async()=>{
 const a=await createPublication(),b=await createPublication();assert.match(a.id,/^[a-f0-9]{32}$/);assert.match(a.delete_token,/^[A-Za-z0-9_-]{43}$/);assert.notEqual(a.id,b.id);assert.notEqual(a.delete_token,b.delete_token);assert.ok(matchingPublication(a,a));assert.ok(!matchingPublication(b,a));assert.ok(!matchingPublication({...a,id:[a.id]},a));
 assert.equal(a.id,(await sha256Hex(a.delete_token)).slice(0,32));
});
test('private recovery file contains no snapshot bytes and is rejected as a public snapshot',async()=>{
 const a=await createPublication(),text=recoveryText(a,'https://example.test/path');const file=JSON.parse(text);assert.equal(file.origin,'https://example.test');assert.equal(file.delete_token,a.delete_token);assert.match(file.warning,/PRIVATE/);assert.equal(inspectPublishText(text).ok,false);assert.throws(()=>recoveryText(a,'javascript:alert(1)'));
});
test('same ID, token and exact bytes replay without replacing the existing object',async()=>{
 const b=bucket(),a=await createPublication();const first=await publish(b,a);assert.equal(first.status,201);assert.ok(matchingPublication(await first.json(),a));const stored=[...b.objects.values()][0];
 const again=await publish(b,a);assert.equal(again.status,200);assert.equal((await again.json()).replayed,true);assert.equal(b.objects.size,1);assert.equal([...b.objects.values()][0],stored);assert.equal(stored.text,raw);assert.ok(!JSON.stringify(stored).includes(a.delete_token));
});
test('token or exact-byte conflicts cannot overwrite snapshots or replace delete ownership',async()=>{
 const b=bucket(),a=await createPublication();await publish(b,a);const stored=[...b.objects.values()][0];
 assert.equal((await publish(b,{...a,delete_token:(await createPublication()).delete_token})).status,400);
 assert.equal((await publish(b,a,raw+'\n')).status,409);assert.equal(b.objects.size,1);assert.equal([...b.objects.values()][0],stored);
});
test('concurrent duplicate creates settle on one object with the same delete token',async()=>{
 const b=bucket(),a=await createPublication();const responses=await Promise.all([publish(b,a),publish(b,a)]);assert.deepEqual(responses.map(x=>x.status).sort(),[200,201]);assert.equal(b.objects.size,1);
});
test('a committed write followed by failure is recoverable using the prepared receipt',async()=>{
 const b=bucket({failAfterWrite:true}),a=await createPublication();assert.equal((await publish(b,a)).status,500);assert.equal(b.objects.size,1);const again=await publish(b,a);assert.equal(again.status,200);assert.ok(matchingPublication(await again.json(),a));
});
test('recovery headers are validated together before storage and privacy checks still run',async()=>{
 const b=bucket(),a=await createPublication();for(const headers of [{'x-snapshot-id':a.id},{'x-delete-token':a.delete_token},{'x-snapshot-id':'../bad','x-delete-token':a.delete_token},{'x-snapshot-id':a.id,'x-delete-token':'short'}])assert.equal((await publish(b,a,raw,headers)).status,400);
 const bad=JSON.parse(raw);bad.notes=['192.0.2.53'];assert.equal((await publish(b,a,JSON.stringify(bad))).status,400);assert.equal(b.writes,0);
});
test('an outsider cannot reclaim a deleted link with a different secret',async()=>{
 const b=bucket(),owner=await createPublication();await publish(b,owner);b.objects.clear();const other=await createPublication();
 assert.equal((await publish(b,{...owner,delete_token:other.delete_token})).status,400);assert.equal(b.objects.size,0);
});
