import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CONTENT_SECURITY_POLICY, PERMISSIONS_POLICY, securityHeaders } from '../functions/_lib/security.js';
import { json } from '../functions/_lib/http.js';
import { onRequestGet, onRequestHead, onRequestPost, onRequestDelete } from '../functions/api/snapshots/[id].js';
import { onRequestGet as page } from '../functions/s/[id].js';
import { onRequestPost as publish, onRequestGet as index } from '../functions/api/snapshots.js';
const raw=readFileSync(new URL('../public/fixtures/sample-snapshot.json',import.meta.url),'utf8');
const id='a'.repeat(32), request=new Request('https://example.test/s/'+id), params={id};
function protectedResponse(response){
 assert.equal(response.headers.get('content-security-policy'),CONTENT_SECURITY_POLICY);
 assert.equal(response.headers.get('permissions-policy'),PERMISSIONS_POLICY);
 assert.equal(response.headers.get('x-frame-options'),'DENY');
 assert.equal(response.headers.get('x-content-type-options'),'nosniff');
 assert.equal(response.headers.get('referrer-policy'),'no-referrer');
 assert.ok(!response.headers.has('access-control-allow-origin'));
}
test('static and Function security policies stay identical and contain no unsafe exceptions',()=>{
 const file=readFileSync(new URL('../public/_headers',import.meta.url),'utf8');
 assert.ok(file.includes('  ! Access-Control-Allow-Origin\n'));
 assert.ok(file.includes('  Content-Security-Policy: '+CONTENT_SECURITY_POLICY+'\n'));
 assert.ok(file.includes('  Permissions-Policy: '+PERMISSIONS_POLICY+'\n'));
 assert.ok(!CONTENT_SECURITY_POLICY.includes('unsafe-'));assert.ok(!CONTENT_SECURITY_POLICY.includes('*'));
 const headers=securityHeaders({'content-security-policy':'unsafe','content-type':'text/plain'});assert.equal(headers.get('content-security-policy'),CONTENT_SECURITY_POLICY);assert.equal(headers.get('content-type'),'text/plain');
 protectedResponse(json({error:'test'},500));
});
test('only the home page policy names the site helper, for scripts and connections',()=>{
 const HELPER='https://muse-helper.vgpnk1337.workers.dev',file=readFileSync(new URL('../public/_headers',import.meta.url),'utf8');
 const home=CONTENT_SECURITY_POLICY.replace("script-src 'self'","script-src 'self' "+HELPER).replace("connect-src 'self'","connect-src 'self' "+HELPER);
 assert.ok(file.includes('\n/\n  ! Content-Security-Policy\n  Content-Security-Policy: '+home+'\n'));
 assert.equal(file.split(HELPER).length,3);
 for(const name of ['404','account','recover','view'])assert.ok(!readFileSync(new URL('../public/'+name+'.html',import.meta.url),'utf8').includes(HELPER));
});
test('shared HTML, raw JSON and bodyless HEAD have explicit protections without changing content',async()=>{
 const env={SNAPSHOTS:{get:async()=>({text:async()=>raw,arrayBuffer:async()=>new TextEncoder().encode(raw).buffer}),head:async()=>({})}};
 const html=await page({env,params,request:new Request(request.url,{headers:{accept:'text/html'}})});protectedResponse(html);assert.match(await html.text(),/xsnapshot-data/);
 const sheet=await page({env,params,request});protectedResponse(sheet);assert.match(sheet.headers.get('content-type'),/^text\/markdown/);
 const data=await onRequestGet({env,params,request});protectedResponse(data);assert.equal(await data.text(),raw);
 const head=await onRequestHead({env,params,request});protectedResponse(head);assert.equal(await head.text(),'');
});
test('missing, invalid, method and pre-write errors keep protections too',async()=>{
 const empty={SNAPSHOTS:{get:async()=>null,head:async()=>null}};
 for(const response of [
  await page({env:empty,params,request}),await page({env:empty,params:{id:'invalid'},request}),
  await onRequestGet({env:empty,params,request}),await onRequestHead({env:empty,params,request}),
  await page({env:{},params,request}),await onRequestHead({env:{},params,request}),
  onRequestPost(),index(),await onRequestDelete({env:empty,params,request}),
  await publish({env:empty,request:new Request('https://example.test/api/snapshots',{method:'POST',headers:{'content-type':'application/json'},body:'invalid'})}),
 ]){assert.ok(response.status>=400);protectedResponse(response);}
});
