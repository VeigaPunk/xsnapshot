import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { onRequestPost } from '../functions/api/snapshots.js';
import { onRequestDelete } from '../functions/api/snapshots/[id].js';
import { addUserSnapshot, readUserRecord, userRecordKey } from '../functions/_lib/users.js';
import { putSnapshot } from '../functions/_lib/store.js';
import { sessionSetCookie } from '../functions/_lib/session.js';
import { memoryBucket } from '../test-support/memory-r2.mjs';
import { createPublication, publicationHeaders } from '../public/assets/publication.js';

const origin='https://example.test';
const secret='test-only-session-secret-0123456789abcdef';
const raw=readFileSync(new URL('../public/fixtures/sample-snapshot.json',import.meta.url),'utf8');
const identity={userKey:'a'.repeat(64),provider:'kimi',label:'Fake User'};
const recordKey=userRecordKey(identity.userKey);

async function setup(){
  const bucket=memoryBucket(),env={SNAPSHOTS:bucket,SESSION_SECRET:secret};
  const cookie=(await sessionSetCookie(new Request(origin),env,identity)).split(';')[0];
  const publish=(body=raw,receipt=null)=>onRequestPost({env,request:new Request(origin+'/api/snapshots',{method:'POST',headers:{'content-type':'application/json',cookie,...(receipt?publicationHeaders(receipt):{})},body})});
  const remove=id=>onRequestDelete({env,params:{id},request:new Request(`${origin}/api/snapshots/${id}`,{method:'DELETE',headers:{cookie,origin}})});
  return {bucket,env,cookie,publish,remove};
}

test('owned publishing accepts non-string hostname and caps snapshot id',async()=>{
  const {bucket,publish}=await setup();
  const changed={...JSON.parse(raw),snapshot_id:'s'.repeat(128),host:{...JSON.parse(raw).host,hostname:42}};
  const response=await publish(JSON.stringify(changed)),body=await response.json();
  assert.equal(response.status,201);
  const entry=(await readUserRecord(bucket,identity.userKey)).record.snapshots[0];
  assert.equal(entry.id,body.id); assert.equal(entry.host,''); assert.equal(entry.snapshot_id,'s'.repeat(128));
});

test('new publish and replay normalize gate-allowed string metadata',async()=>{
  const {bucket,publish}=await setup(),receipt=await createPublication();
  const changed={...JSON.parse(raw),snapshot_id:'s'.repeat(128),host:{...JSON.parse(raw).host,hostname:'h'.repeat(128)}};
  assert.equal((await publish(JSON.stringify(changed),receipt)).status,201);
  assert.equal((await publish(JSON.stringify(changed),receipt)).status,200);
  const entry=(await readUserRecord(bucket,identity.userKey)).record.snapshots[0];
  assert.equal(entry.host,'h'.repeat(128));assert.equal(entry.snapshot_id,'s'.repeat(128));
});

test('new publish and replay remain successful when rotated object deletion fails',async()=>{
  for(const replay of [false,true]){
    const {bucket,publish}=await setup(),receipt=await createPublication();
    for(let number=1;number<=10;number++){
      const id=number.toString(16).padStart(32,'0');
      await putSnapshot(bucket,id,raw,JSON.parse(raw),'T'.repeat(43),{owner:identity.userKey,now:new Date(Date.UTC(2001,0,number))});
      bucket.objects.get(`owned/${id}.json`).options.customMetadata.expires_at='2400-01-01T00:00:00.000Z';
      await addUserSnapshot(bucket,identity,{id,published_at:new Date(Date.UTC(2001,0,number)).toISOString(),expires_at:'2400-01-01T00:00:00.000Z',snapshot_id:'s',host:'h'});
    }
    if(replay){
      await putSnapshot(bucket,receipt.id,raw,JSON.parse(raw),receipt.delete_token,{owner:identity.userKey});
      bucket.objects.get(`owned/${receipt.id}.json`).options.customMetadata.expires_at='2400-01-01T00:00:00.000Z';
    }
    const originalDelete=bucket.delete.bind(bucket);
    bucket.delete=async path=>{if(path.startsWith('owned/'))throw Error('R2 delete failure');return originalDelete(path)};
    const response=await publish(raw,receipt),body=await response.json();
    assert.equal(response.status,replay?200:201);
    assert.equal(body.rotated_id,'1'.padStart(32,'0'));
    const entries=(await rec()).record.snapshots;
    assert.equal(entries.length,10);assert.ok(entries.some(entry=>entry.id===body.id));
    async function rec(){return readUserRecord(bucket,identity.userKey)}
  }
});

test('same-origin owner session cleans a missing object from its own list; all other cases stay 404',async()=>{
  const {bucket,env,cookie,publish,remove}=await setup(),body=await (await publish()).json();
  await bucket.delete(`owned/${body.id}.json`);
  const otherCookie=(await sessionSetCookie(new Request(origin),env,{...identity,userKey:'b'.repeat(64)})).split(';')[0];
  for(const headers of [{origin,cookie:otherCookie},{cookie}]){
    const response=await onRequestDelete({env,params:{id:body.id},request:new Request(`${origin}/api/snapshots/${body.id}`,{method:'DELETE',headers})});
    assert.equal(response.status,404);assert.equal((await readUserRecord(bucket,identity.userKey)).record.snapshots.length,1);
  }
  const response=await remove(body.id);
  assert.equal(response.status,200);assert.deepEqual(await response.json(),{deleted:true,id:body.id});
  assert.equal((await readUserRecord(bucket,identity.userKey)).record.snapshots.length,0);
});

test('new and repaired user records inherit provider and creation time from the writer',async()=>{
  const {bucket}=await setup(),now=new Date('2027-02-03T04:05:06.000Z');
  const entry={id:'1'.padStart(32,'0'),published_at:now.toISOString(),expires_at:now.toISOString(),snapshot_id:'s',host:'h'};
  for(const repair of [false,true]){
    if(repair)await bucket.put(recordKey,'{bad');
    await addUserSnapshot(bucket,identity,entry,{now:new Date('2027-02-01T03:00:00.000Z')});
    const stored=JSON.parse(bucket.objects.get(recordKey).text);
    assert.equal(stored.provider,'kimi');assert.equal(stored.created_at,'2027-02-01T03:00:00.000Z');
  }
});
