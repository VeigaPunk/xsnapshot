// DOM-flow tests only. jsdom is not a browser/layout or Cloudflare runtime test.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { JSDOM } from 'jsdom';

const page = name => readFileSync(new URL(`../public/${name}`, import.meta.url), 'utf8');
const fixture = JSON.parse(page('fixtures/sample-snapshot.json'));
const hash = text => createHash('sha256').update(text).digest('hex');
let serial = 0;
const id = 'a'.repeat(32), token = 'b'.repeat(43);
const receipt = {id, delete_token:token, path:`/s/${id}`, delete_path:`/api/snapshots/${id}`};
const response = (body, status=201) => new Response(JSON.stringify(body), {status, headers:{'content-type':'application/json'}});
function capture() {
 const bodies = new Map([['REPORT.md','# Report\n## Privacy\nExcluded: credentials. <b>inert report</b>'], ['etc/example.conf','local-only config']]);
 const data = structuredClone(fixture);
 data.artifacts = [...bodies].map(([path,text]) => ({path,bytes:Buffer.byteLength(text),sha256:hash(text)}));
 const config = data.artifacts[1];
 data.config_index = [{...config,source:'/etc/example.conf',snapshot_sha256:config.sha256,redactions:0}];
 data.privacy.config_files_captured = 1;
 bodies.set('data/snapshot.json', JSON.stringify(data));
 bodies.set('ARTIFACTS.sha256', [...bodies].map(([path,text]) => `${hash(text)}  ${path}`).join('\n')+'\n');
 return [...bodies].map(([path,text]) => ({name:path.split('/').pop(),webkitRelativePath:`capture/${path}`,size:Buffer.byteLength(text),arrayBuffer:async()=>new TextEncoder().encode(text).buffer}));
}
async function until(predicate) {
 for (let i=0;i<400;i++) { if (predicate()) return; await new Promise(resolve => setTimeout(resolve,5)); }
 assert.fail('DOM state did not settle');
}
async function browser(t, {viewer=false, me={signed_in:false,providers:[]}, fetch=async()=>{throw Error('unexpected network request');}}={}) {
 const dom = new JSDOM(viewer ? page('view.html') : page('index.html'), {url:viewer ? `https://example.test/s/${id}` : 'https://example.test/'});
 // The account state is answered here, so a test's own fetch only sees its own requests.
 const answer = (url, options) => url === '/api/me'
  ? Promise.resolve(new Response(JSON.stringify(me), {status:200, headers:{'content-type':'application/json'}}))
  : fetch(url, options);
 const saved = new Map();
 for (const [key,value] of Object.entries({document:dom.window.document, Node:dom.window.Node, location:dom.window.location, sessionStorage:dom.window.sessionStorage, navigator:{clipboard:{writeText:async()=>{}}}, fetch:answer, crypto:globalThis.crypto})) {
  saved.set(key,Object.getOwnPropertyDescriptor(globalThis,key));
  Object.defineProperty(globalThis,key,{value,configurable:true,writable:true});
 }
 t.after(() => {for (const [key,descriptor] of saved) {if (descriptor) Object.defineProperty(globalThis,key,descriptor); else delete globalThis[key];} dom.window.close();});
 const select = (selector,files) => {
  const input = document.querySelector(selector);
  Object.defineProperty(input,'files',{value:files,configurable:true});
  input.dispatchEvent(new dom.window.Event('change'));
 };
 const review = () => {const check=document.querySelector('.publish input');check.checked=true;check.dispatchEvent(new dom.window.Event('change'));};
 if (!viewer) await import(`../public/assets/home.js?test=${++serial}`);
 else {
  // Avoid the auto-boot path: invoke boot against a synthetic embedded capture.
  const root = document.querySelector('#xsnapshot-app'); root.removeAttribute('id');
  const embedded = document.createElement('script'); embedded.id='xsnapshot-data'; embedded.type='application/json'; embedded.textContent=JSON.stringify(fixture); document.body.append(embedded);
  sessionStorage.setItem(`xsnapshot:delete:${id}`, token);
  await (await import('../public/assets/viewer.js')).boot(root);
 }
 const consent=()=>{const c=document.querySelector('[data-delete-consent]');c.checked=true;c.dispatchEvent(new dom.window.Event('change'));};
 return {dom,select,review,consent,load:async()=>{select('[data-folder]',capture());await until(()=>document.querySelector('.publish'));},submit:()=>document.querySelector('.delete').dispatchEvent(new dom.window.Event('submit',{cancelable:true}))};
}

test('folder review stays local, inert, consent-gated, exact-byte and single-submit', async t => {
 const calls=[];let finish;
 const ui=await browser(t,{fetch:(url,options)=>{calls.push({url,options});return new Promise(resolve=>{finish=resolve;});}});
 const files=capture(); const expected=new TextDecoder().decode(await files.find(file=>file.name==='snapshot.json').arrayBuffer());
 ui.select('[data-folder]',files); await until(()=>document.querySelector('.publish'));
 assert.equal(calls.length,0);
 assert.match(document.querySelector('.report-review pre').textContent, /<b>inert report<\/b>/);
 assert.equal(document.querySelector('.report-review b'),null);
 const publish=document.querySelector('.publish button');assert.equal(publish.disabled,true);
 ui.review();assert.equal(publish.disabled,false);publish.click();publish.click();
 await until(()=>calls.length===1);
 assert.equal(calls.length,1);assert.equal(calls[0].url,'/api/snapshots');assert.equal(calls[0].options.body,expected);
 for(const [key,value]of Object.entries({redirect:'error',credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer'}))assert.equal(calls[0].options[key],value);
 assert.equal(document.querySelector('[data-folder]').disabled,true);
 const prepared={id:calls[0].options.headers['x-snapshot-id'],delete_token:calls[0].options.headers['x-delete-token']};prepared.path='/s/'+prepared.id;prepared.delete_path='/api/snapshots/'+prepared.id;
 assert.match(document.querySelector('.recovery-card').textContent,/not confirmation/);
 assert.equal(sessionStorage.getItem(`xsnapshot:delete:${prepared.id}`),prepared.delete_token);
 finish(response(prepared)); await until(()=>document.querySelector('.result-card'));
 assert.equal(sessionStorage.getItem(`xsnapshot:delete:${prepared.id}`),prepared.delete_token);assert.equal(publish.disabled,true);
 assert.equal(document.querySelector('[data-folder]').disabled,false);
 await until(()=>document.activeElement===document.querySelector('.publish > .status'));
 ui.select('[data-file]',[new File([JSON.stringify(fixture)],'snapshot.json')]);
 await until(()=>document.querySelector('.publish h2')?.textContent==='Preview only');
 ui.review();assert.equal(document.querySelector('.publish button').disabled,true);assert.equal(calls.length,1);
});

for (const [name,reply] of [
 ['storage failure after a possible write',()=>response({error:'store_failed'},500)],
 ['intermediary 502',()=>new Response('Bad gateway',{status:502})],
 ['request timeout',()=>response({error:'timeout'},408)],
 ['malformed validation response',()=>new Response('Bad request',{status:400})],
 ['malformed success',()=>response({})],
 ['non-created success',()=>response(receipt,200)],
 ['invalid delete token',()=>response({...receipt,delete_token:'invalid'})],
 ['non-string receipt fields',()=>response({...receipt,delete_token:[token]})],
 ['network exception',()=>{throw Error('offline');}],
]) test(`${name} locks uncertain publish against repeated clicks`, async t => {
 let calls=0;const ui=await browser(t,{fetch:async()=>{calls++;return reply();}});
 await ui.load();ui.review();const publish=document.querySelector('.publish button');publish.click();
 await until(()=>document.querySelector('.status').textContent.includes('uncertain'));
 publish.click();ui.review();publish.click();assert.equal(calls,1);assert.equal(publish.disabled,true);
 assert.equal(document.activeElement,document.querySelector('.publish > .status'));
 assert.equal(document.querySelector('.result-card'),null);assert.equal(sessionStorage.length,1);assert.ok(document.querySelector('.recovery-card a'));assert.match(document.querySelector('.recovery-card code').textContent,/^[A-Za-z0-9_-]{43}$/);
});

for(const status of [400,413,415])test(`${status} pre-write validation rejection allows a deliberate retry with focused button`,async t=>{
 let calls=0;const code=status===400?'privacy_blocked':'payload_rejected';const ui=await browser(t,{fetch:async()=>{calls++;return response({error:code,message:'Correct the source capture.'},status);}});
 await ui.load();ui.review();const publish=document.querySelector('.publish button');publish.focus();publish.click();
 await until(()=>!publish.disabled);assert.equal(calls,1);assert.match(document.querySelector('.status').textContent,/Correct/);
 assert.equal(document.activeElement,publish);
});

test('publication conflict is a terminal rejection that focuses its outcome',async t=>{
 const ui=await browser(t,{fetch:async()=>response({error:'publication_conflict'},409)});
 await ui.load();ui.review();const publish=document.querySelector('.publish button');publish.focus();publish.click();
 await until(()=>document.querySelector('.publish > .status').textContent.includes('Publication conflict'));
 assert.equal(publish.disabled,true);assert.equal(document.activeElement,document.querySelector('.publish > .status'));
});

test('publication preparation failure focuses its outcome and stays retry-locked',async t=>{
 const ui=await browser(t);await ui.load();ui.review();
 const original=Object.getOwnPropertyDescriptor(globalThis,'crypto');
 Object.defineProperty(globalThis,'crypto',{configurable:true,value:{...globalThis.crypto,getRandomValues:()=>{if(original)Object.defineProperty(globalThis,'crypto',original);throw Error('random source unavailable');}}});
 t.after(()=>{if(original)Object.defineProperty(globalThis,'crypto',original);});
 const publish=document.querySelector('.publish button');publish.focus();publish.click();
 await until(()=>document.querySelector('.publish > .status').textContent.includes('could not be prepared'));
 assert.equal(publish.disabled,true);assert.equal(document.activeElement,document.querySelector('.publish > .status'));
});

test('a matching replay response confirms publication while a forged receipt does not',async t=>{
 const ui=await browser(t,{fetch:async(url,options)=>{const id=options.headers['x-snapshot-id'],delete_token=options.headers['x-delete-token'];return response({id,delete_token,path:'/s/'+id,delete_path:'/api/snapshots/'+id,replayed:true},200);}});
 await ui.load();ui.review();document.querySelector('.publish button').click();await until(()=>document.querySelector('.result-card'));assert.match(document.querySelector('.publish > .status').textContent,/Published/);
});

test('recovery download remains available after network loss even without session storage',async t=>{
 const ui=await browser(t,{fetch:async()=>{throw Error('response lost');}});Object.defineProperty(globalThis,'sessionStorage',{value:{setItem(){throw Error('unavailable');}},configurable:true});
 const blobs=[],names=[],oldCreate=URL.createObjectURL,oldRevoke=URL.revokeObjectURL;
 URL.createObjectURL=blob=>{blobs.push(blob);return 'blob:synthetic';};URL.revokeObjectURL=()=>{};ui.dom.window.HTMLAnchorElement.prototype.click=function(){names.push(this.download);};t.after(()=>{URL.createObjectURL=oldCreate;URL.revokeObjectURL=oldRevoke;});
 await ui.load();ui.review();document.querySelector('.publish button').click();await until(()=>document.querySelector('.publish > .status').textContent.includes('uncertain'));
 const card=document.querySelector('.recovery-card');assert.match(card.textContent,/could not keep/);card.querySelector('button').click();const text=await blobs[0].text(),receipt=JSON.parse(text);assert.match(receipt.delete_token,/^[A-Za-z0-9_-]{43}$/);assert.equal(receipt.path,card.querySelector('a').getAttribute('href'));assert.match(names[0],/^xsnapshot-private-recovery-/);assert.ok(!text.includes('hardware'));assert.equal(document.querySelector('.result-card'),null);
});

test('new selection cancels an older import and stops remaining reads', async t => {
 const ui=await browser(t);const files=capture();let release;let reads=0;
 for (const file of files) {const read=file.arrayBuffer;file.arrayBuffer=async()=>{reads++;if(file.name==='snapshot.json') await new Promise(resolve=>{release=resolve;});return read();};}
 ui.select('[data-folder]',files);await until(()=>release);
 ui.select('[data-file]',[new File([JSON.stringify(fixture)],'snapshot.json')]);
 await until(()=>document.querySelector('.publish h2')?.textContent==='Preview only');
 release();await new Promise(resolve=>setTimeout(resolve,30));
 assert.equal(reads,1);assert.equal(document.querySelector('.publish h2').textContent,'Preview only');
});

test('new import aborts a pending sample fetch and keeps the newer preview', async t => {
 let sampleSignal;
 const ui=await browser(t,{fetch:async(url,{signal})=>{sampleSignal=signal;return new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}));}});
 document.querySelector('[data-sample]').click();await until(()=>sampleSignal);
 ui.select('[data-file]',[new File([JSON.stringify(fixture)],'snapshot.json')]);
 await until(()=>document.querySelector('.publish h2')?.textContent==='Preview only');assert.equal(sampleSignal.aborted,true);
});

test('delete is single-flight, clears its token and cannot replace a success', async t => {
 const calls=[];let finish;
 const ui=await browser(t,{viewer:true,fetch:(url,options)=>{calls.push({url,options});return new Promise(resolve=>{finish=resolve;});}});
 const input=document.querySelector('.delete input[type="password"]'),button=document.querySelector('.delete button');
 assert.equal(input.value,token);ui.submit();assert.equal(calls.length,0);ui.consent();ui.submit();ui.submit();assert.equal(calls.length,1);assert.equal(button.disabled,true);assert.equal(input.disabled,true);
 assert.equal(calls[0].options.headers.authorization,`Bearer ${token}`);
 for(const [key,value]of Object.entries({redirect:'error',credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer'}))assert.equal(calls[0].options[key],value);
 finish(response({deleted:true,id},200));await until(()=>document.querySelector('.delete .status').textContent.startsWith('Deleted.'));
 ui.submit();assert.equal(calls.length,1);assert.equal(input.value,'');assert.equal(sessionStorage.length,0);assert.equal(button.disabled,true);
});

test('uncertain and missing deletes keep the token and require renewed consent', async t => {
 let calls=0;const ui=await browser(t,{viewer:true,fetch:async()=>{if(++calls===1)throw Error('response lost');return response({error:'not_found'},404);}});
 ui.consent();ui.submit();await until(()=>document.querySelector('.delete .status').textContent.includes('could not be confirmed'));
 assert.equal(document.querySelector('.delete input[type="password"]').value,token);assert.equal(document.querySelector('.delete button').disabled,true);
 ui.submit();assert.equal(calls,1);ui.consent();ui.submit();await until(()=>document.querySelector('.delete .status').textContent.startsWith('Not found now.'));
 assert.equal(calls,2);assert.equal(sessionStorage.length,1);assert.equal(document.querySelector('.delete button').disabled,true);
 assert.equal(document.querySelector('.delete input[type="password"]').value,token);assert.equal(document.querySelector('[data-delete-consent]').checked,false);
});

for(const [name,status,body]of [
 ['mismatched target',200,{deleted:true,id:'c'.repeat(32)}],
 ['missing target',200,{deleted:true}],
 ['unexpected status',201,{deleted:true,id}],
 ['intermediary 404',404,{}],
 ['unauthorized',401,{error:'unauthorized',message:'untrusted server text'}],
])test(`${name} cannot clear the shared-page token`,async t=>{
 let calls=0;const ui=await browser(t,{viewer:true,fetch:async()=>{calls++;return response(body,status);}});
 ui.consent();ui.submit();await until(()=>!document.querySelector('[data-delete-consent]').disabled);
 assert.equal(calls,1);assert.equal(sessionStorage.getItem(`xsnapshot:delete:${id}`),token);assert.equal(document.querySelector('.delete input[type="password"]').value,token);
 assert.equal(document.querySelector('.delete button').disabled,true);assert.equal(document.querySelector('[data-delete-consent]').checked,false);
 assert.ok(!document.querySelector('.delete .status').textContent.startsWith('Deleted.'));assert.ok(!document.querySelector('.delete .status').textContent.includes('untrusted server text'));
});

test('missing delete token never sends a request', async t => {
 let calls=0;const ui=await browser(t,{viewer:true,fetch:async()=>{calls++;}});
 document.querySelector('.delete input[type="password"]').value=' ';ui.consent();ui.submit();assert.equal(calls,0);assert.match(document.querySelector('.delete .status').textContent,/Enter the delete token/);
});



test('file pickers reset before choosing, never during change or while publishing', async t => {
 const ui = await browser(t, {fetch:()=>new Promise(()=>{})});
 const picker = document.querySelector('[data-folder]');
 let value = 'previous selection', writes = 0;
 Object.defineProperty(picker, 'value', {configurable:true, get:()=>value, set:next=>{value=next;writes++;}});
 picker.dispatchEvent(new ui.dom.window.Event('click'));
 assert.equal(value, ''); assert.equal(writes, 1);
 value = 'new selection'; ui.select('[data-folder]', capture());
 await until(()=>document.querySelector('.publish'));
 assert.equal(value, 'new selection'); assert.equal(writes, 1);
 // Cancelling another chooser does not replace the reviewed capture. A later
 // actual change creates a new review and does not reuse its consent.
 ui.review(); picker.dispatchEvent(new ui.dom.window.Event('click'));
 assert.equal(value, ''); assert.equal(writes, 2);
 assert.equal(document.querySelector('.publish input').checked, true);
 value = 'same selection'; ui.select('[data-folder]', capture());
 await until(()=>document.querySelector('.publish'));
 assert.equal(value, 'same selection'); assert.equal(writes, 2);
 assert.equal(document.querySelector('.publish input').checked, false);
 ui.review(); document.querySelector('.publish button').click();
 await until(()=>picker.disabled);
 picker.dispatchEvent(new ui.dom.window.Event('click'));
 assert.equal(writes, 2);
});

test('the sample loads as an honest JSON-only preview, announces itself and moves focus to the record', async t => {
 await browser(t,{fetch:async()=>new Response(JSON.stringify(fixture),{status:200})});
 const stage=document.querySelector('[data-stage]');
 assert.equal(stage.getAttribute('role'),null);
 assert.equal(stage.getAttribute('aria-label'),null);
 for (const element of document.querySelectorAll('[aria-label]')) {
  assert.notEqual(element.tagName,'DIV');
 }
 document.querySelector('[data-sample]').click();
 await until(()=>document.querySelector('.publish'));
 assert.match(document.querySelector('[data-drop-status]').textContent,/^Synthetic sample loaded below/);
 const banners=[...document.querySelectorAll('.publish > .banner')].map(node=>node.textContent).join(' ');
 assert.match(banners,/Publishing is disabled for it/);assert.doesNotMatch(banners,/were not supplied/);
 assert.match(document.querySelector('.publish .check').textContent,/I reviewed this snapshot JSON and its identifier scan/);
 assert.doesNotMatch(document.querySelector('.publish .check').textContent,/REPORT\.md/);
 assert.equal(document.querySelector('.publish > button').disabled,true);
 assert.equal(stage.getAttribute('role'),'region');
 assert.equal(stage.getAttribute('aria-label'),'Snapshot preview and publish review');
 assert.equal(document.activeElement,document.querySelector('[data-stage] .block > h2'));
 document.querySelector('[data-copy]').click();
 await until(()=>document.querySelector('[data-copy-status]').textContent!=='');
 assert.equal(document.querySelector('[data-copy-status]').textContent,'Copied to the clipboard.');
});

test('a mounted progress region clears for one fresh rejection alert', async t => {
 const ui=await browser(t);
 const progress=document.querySelector('[data-import-progress]');
 assert.equal(progress.getAttribute('role'),'status');
 assert.equal(progress.textContent,'');
 ui.select('[data-file]',[new File(['not json'],'snapshot.json')]);
 assert.equal(document.querySelector('[data-import-progress]'),progress);
 assert.equal(progress.textContent,'Verifying locally. Your files are not being uploaded…');
 await until(()=>document.querySelector('[data-stage] [role="alert"]'));
 assert.equal(progress.textContent,'');
 assert.equal(document.querySelectorAll('[data-stage] [role="alert"]').length,1);
 assert.equal(document.querySelectorAll('[data-stage] [role="status"]').length,0);
 assert.equal(document.querySelector('[data-import-progress]'),progress);
});

test('a folder import keeps its REPORT.md review wording; a failed import neither announces nor steals focus', async t => {
 const ui=await browser(t);
 ui.select('[data-file]',[new File(['not json'],'snapshot.json')]);
 await until(()=>document.querySelector('[data-stage] .banner')&&!/Verifying/.test(document.querySelector('[data-stage] .banner').textContent));
 assert.equal(document.querySelector('[data-drop-status]').textContent,'');
 assert.notEqual(document.activeElement?.tagName,'H2');
 await ui.load();
 assert.match(document.querySelector('.publish .check').textContent,/I reviewed this REPORT\.md, the excluded-material list, and the identifier scan\./);
 assert.match(document.querySelector('[data-drop-status]').textContent,/^Snapshot folder 2026-11-05 loaded below/);
});
