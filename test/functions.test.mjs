import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { onRequestPost } from '../functions/api/snapshots.js';
import { onRequestGet, onRequestDelete } from '../functions/api/snapshots/[id].js';
import { onRequestGet as page } from '../functions/s/[id].js';
const raw=readFileSync(new URL('../public/fixtures/sample-snapshot.json',import.meta.url),'utf8');
test('publish/get/view/delete integration with in-memory R2 contract double',async()=>{
 const objects=new Map(); const env={SNAPSHOTS:{
  async put(key,text,options){objects.set(key,{text,options});},
  async get(key){const item=objects.get(key);return item?{text:async()=>item.text,arrayBuffer:async()=>new TextEncoder().encode(item.text).buffer,customMetadata:item.options.customMetadata}:null;},
  async head(key){return this.get(key);},
  async delete(key){objects.delete(key);}
 }};
 const request=(method='GET',token)=>new Request('https://example.test/api/snapshots',{method,headers:{'content-type':'application/json',...(token?{authorization:`Bearer ${token}`}:{})},...(method==='POST'?{body:raw}:{})});
 const post=await onRequestPost({env,request:request('POST')});assert.equal(post.status,201);
 const body=await post.json();const params={id:body.id};
 assert.ok(!JSON.stringify([...objects.values()]).includes(body.delete_token));
 const get=await onRequestGet({env,params,request:request()});assert.equal(await get.text(),raw);
 const view=await page({env,params,request:new Request(`https://example.test/s/${body.id}`,{headers:{accept:'text/html'}})});assert.equal(view.status,200);assert.ok((await view.text()).includes('xsnapshot-data'));
 const denied=await onRequestDelete({env,params,request:request('DELETE','wrong')});assert.equal(denied.status,401);assert.equal(objects.size,1);
 const deleted=await onRequestDelete({env,params,request:request('DELETE',body.delete_token)});assert.equal(deleted.status,200);assert.equal(objects.size,0);
 const gone=await onRequestGet({env,params,request:request()});assert.equal(gone.status,404);
});
