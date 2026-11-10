import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { importSnapshot, safePath } from '../public/assets/import.js';
const fixture = JSON.parse(readFileSync(new URL('../public/fixtures/sample-snapshot.json', import.meta.url)));
const hash = text => createHash('sha256').update(text).digest('hex');
const file = (path, text) => ({ name:path.split('/').pop(), webkitRelativePath:`capture/${path}`, size:Buffer.byteLength(text), arrayBuffer:async()=>new TextEncoder().encode(text).buffer });
function capture(options={}) {
 const report='# Snapshot\n\n## Coverage and limits\n**Not captured:** credentials.\n';
 const config=options.config || 'safe config\n';
 const bodies=new Map([['REPORT.md',report],['etc/example.conf',config], ...(options.extraBodies || [])]);
 const data=structuredClone(fixture);
 data.artifacts=[...bodies].map(([path,text])=>({path,bytes:Buffer.byteLength(text),sha256:hash(text)}));
 data.config_index=[{source:'/etc/example.conf',path:'etc/example.conf',bytes:Buffer.byteLength(config),snapshot_sha256:hash(config),redactions:0}];
 data.privacy.config_files_captured=1;
 options.modify?.(data);
 bodies.set('data/snapshot.json',JSON.stringify(data));
 bodies.set('ARTIFACTS.sha256',[...bodies].map(([path,text])=>`${hash(text)}  ${path}`).join('\n')+'\n');
 return [...bodies].map(([path,text])=>file(path,text));
}
// Matched local text may only appear in the snapshot text, gate and report, never elsewhere in the result.
function assertNoMatchedText(result, values) {
 const {text, gate, report, ...rest} = result; const serialized = JSON.stringify(rest);
 for (const value of values) assert.ok(!serialized.includes(value), 'matched local text leaked into the import result');
}
test('complete folder verifies without uploading artifact bodies',async()=>{
 const result=await importSnapshot(capture()); assert.equal(result.verified,true,JSON.stringify(result.reasons)); assert.ok(result.report.includes('Coverage')); assert.ok(!result.text.includes('safe config')); assert.equal(result.gate.ok,true); assert.deepEqual(result.localFindings,[]);
});
test('explicitly unavailable package inventories verify without claiming zero packages', async () => {
 const result = await importSnapshot(capture({modify(data) {
  for (const key of ['all', 'explicit', 'foreign']) { data.packages[key] = null; data.packages[`${key}_count`] = null; }
 }}));
 assert.equal(result.verified, true, JSON.stringify(result.reasons));
});
test('unknown package data must pair an explicit null list with a null count', async () => {
 for (const [list, count] of [[null, 0], [[], null], [undefined, null], [null, undefined]]) {
  const result = await importSnapshot(capture({modify(data) { data.packages.all = list; data.packages.all_count = count; }}));
  assert.equal(result.verified, false);
  assert.ok(result.reasons.some(reason => reason.includes('Package all count mismatch')));
 }
});
test('JSON-only remains preview-only',async()=>{
 const f=file('snapshot.json',JSON.stringify(fixture)); f.webkitRelativePath=''; const result=await importSnapshot([f]); assert.equal(result.verified,false); assert.equal(result.directory,false); assert.deepEqual(result.localFindings,[]);
});
test('tampered report blocked by index and seal',async()=>{
 const files=capture(); files[0]=file('REPORT.md','changed report'); const result=await importSnapshot(files); assert.equal(result.verified,false); assert.ok(result.reasons.some(x=>x.includes('REPORT.md')));
});
test('missing artifact blocks directory publish',async()=>{
 const files=capture().filter(f=>!f.name.endsWith('.conf')); assert.equal((await importSnapshot(files)).verified,false);
});
test('unsealed extra file blocks directory publish',async()=>{
 const files=capture(); files.push(file('etc/extra','anything')); assert.equal((await importSnapshot(files)).verified,false);
});
test('raw config identifiers are local findings with ids and counts, not integrity failures',async()=>{
 const result=await importSnapshot(capture({config:'password=abcdefghijklmnop\naddress=192.0.2.53\n'}));
 assert.equal(result.verified,true,JSON.stringify(result.reasons)); assert.equal(result.gate.ok,true);
 assert.ok(!result.reasons.some(x=>x.includes('Identifier')));
 assert.deepEqual(result.localFindings,[{path:'etc/example.conf',rules:[{id:'ipv4',review:1,info:0},{id:'secret-assign',review:1,info:0}],truncated:false}]);
 assertNoMatchedText(result,['abcdefghijklmnop','192.0.2.53','password=']);
});
test('raw IPv6 in a sealed local config is reported locally and never enters the publish text',async()=>{
 const result=await importSnapshot(capture({config:'listen=[fe80::abcd%enp4s0]:443\n'}));
 assert.equal(result.verified,true,JSON.stringify(result.reasons));
 assert.deepEqual(result.localFindings.map(f=>f.path),['etc/example.conf']);assert.ok(result.localFindings[0].rules.some(r=>r.id==='ipv6'&&r.review>0));
 // The local config body is scanned but remains absent from snapshot.json.
 assert.ok(!result.text.includes('fe80::abcd'));
 assertNoMatchedText(result,['fe80::abcd','enp4s0']);
});
test('local findings are sorted by path and integrity failures still block alongside them',async()=>{
 const extra='uuid=123e4567-e89b-12d3-a456-426614174000\n';
 const result=await importSnapshot(capture({config:'mail=person@example.com\n',extraBodies:[['applied/a.conf',extra]],modify(data){
  const a=data.artifacts.find(x=>x.path==='applied/a.conf');data.config_index.push({source:'/a.conf',path:'applied/a.conf',bytes:a.bytes,snapshot_sha256:a.sha256,redactions:0});data.privacy.config_files_captured=2;
 }}));
 assert.equal(result.verified,true,JSON.stringify(result.reasons));
 assert.deepEqual(result.localFindings.map(f=>[f.path,f.rules.map(r=>r.id)]),[['applied/a.conf',['uuid']],['etc/example.conf',['email']]]);
 assertNoMatchedText(result,['123e4567','person@example.com']);
 const tampered=capture({config:'mail=person@example.com\n'});tampered[0]=file('REPORT.md','changed report');
 const blocked=await importSnapshot(tampered);
 assert.equal(blocked.verified,false);assert.ok(blocked.reasons.some(x=>x.includes('REPORT.md')));assert.equal(blocked.localFindings.length,1);
});
test('a JSON publish-gate hit stays a blocking reason regardless of local findings',async()=>{
 const result=await importSnapshot(capture({modify(data){data.notes='contact person@example.com';}}));
 assert.equal(result.gate.ok,false);assert.equal(result.verified,false);
 assert.ok(result.reasons.includes('The exact snapshot JSON did not pass the publish gate.'));
 assert.deepEqual(result.localFindings,[]);
});
test('bad config metadata blocks',async()=>{
 const result=await importSnapshot(capture({modify:data=>{data.config_index[0].bytes=9;}})); assert.equal(result.verified,false);
});
test('duplicate and unsafe paths rejected',async()=>{
 for(const path of ['../evil','/absolute','a//b','a/./b','a/../b','a\\b','a:b','a\n']) assert.equal(safePath(path),false,path);
 const files=capture(); files.push(files[0]); await assert.rejects(importSnapshot(files),/duplicate/);
});
test('duplicate seal entries rejected',async()=>{
 const files=capture(); const seal=files.pop(); const text=new TextDecoder().decode(await seal.arrayBuffer()); files.push(file('ARTIFACTS.sha256',text+text.split('\n')[0]+'\n')); await assert.rejects(importSnapshot(files),/duplicate/);
});
test('mixed roots rejected',async()=>{
 const files=capture(); files[0].webkitRelativePath='other/REPORT.md'; await assert.rejects(importSnapshot(files),error=>error.reason==='multiple_roots');
});
test('each import rejection carries its own reason and a plain replacement sentence',async()=>{
 const single=text=>({name:'snapshot.json',size:Buffer.byteLength(text),webkitRelativePath:'',arrayBuffer:async()=>new TextEncoder().encode(text).buffer});
 const oversized=single(JSON.stringify(fixture));oversized.size=8*1024*1024+1;oversized.arrayBuffer=()=>{throw Error('must not read');};
 const unreadableJson=single(JSON.stringify(fixture));unreadableJson.arrayBuffer=async()=>{throw Error('permission denied');};
 const invalidUtf8=single('');invalidUtf8.arrayBuffer=async()=>new Uint8Array([255]).buffer;
 const invalidReport=capture();const report=invalidReport.find(f=>f.webkitRelativePath==='capture/REPORT.md');report.arrayBuffer=async()=>new Uint8Array([255]).buffer;
 const unreadableReport=capture();unreadableReport.find(f=>f.webkitRelativePath==='capture/REPORT.md').arrayBuffer=async()=>{throw Error('permission denied');};
 const unsafe=capture();unsafe.push(file('../evil','not safe'));
 const duplicate=capture();duplicate.push(duplicate[0]);
 const mixedRoots=capture();mixedRoots[0].webkitRelativePath='other/REPORT.md';
 const mixedBare=capture();mixedBare.push(single(JSON.stringify(fixture)));
 const tooDeep=single(JSON.stringify({...fixture,notes:JSON.parse('['.repeat(70)+'0'+']'.repeat(70))}));
 const duplicateKey=single(JSON.stringify(fixture).replace('{','{"schema":"xsnapshot/v1",'));
 const tooComplex=single(JSON.stringify({...fixture,notes:Array(100001).fill(0)}));
 const duplicateSeal=capture();const seal=duplicateSeal.pop();const sealText=new TextDecoder().decode(await seal.arrayBuffer());duplicateSeal.push(file('ARTIFACTS.sha256',sealText+sealText.split('\n')[0]+'\n'));
 const cases=[
  [[],'empty_selection'],
  [Array.from({length:4097},()=>({size:1})),'too_many_files'],
  [[{...single('x'),size:65*1024*1024,arrayBuffer:()=>{throw Error('must not read');}}],'too_large'],
  [mixedBare,'missing_root'],
  [mixedRoots,'multiple_roots'],
  [unsafe,'invalid_path'],
  [duplicate,'invalid_path'],
  [[single(JSON.stringify(fixture)),{...single(JSON.stringify({...fixture,notes:'other'})),name:'other.json'}],'multiple_bare_files'],
  [[file('ordinary.txt','not a snapshot')],'missing_json'],
  [[oversized],'json_too_large'],
  [[unreadableJson],'file_read_failed'],
  [[invalidUtf8],'invalid_utf8'],
  [[single('{ broken')],'invalid_json'],
  [[single(JSON.stringify({...fixture,snapshot_id:'not valid id'}))],'invalid_snapshot'],
  [[single(JSON.stringify({...fixture,schema:'xsnapshot/v2'}))],'schema_mismatch'],
  [[tooDeep],'too_deep'],
  [[duplicateKey],'duplicate_key'],
  [[tooComplex],'too_complex'],
  [[file('data/snapshot.json',JSON.stringify(fixture))],'missing_files'],
  [unreadableReport,'file_read_failed'],
  [invalidReport,'invalid_utf8'],
  [duplicateSeal,'invalid_seal'],
 ];
 for(const [input,reason] of cases)await assert.rejects(importSnapshot(input),error=>{
   assert.equal(error.reason,reason);
   assert.match(error.message,/^[A-Z][\s\S]*[.!?]$/);
   assert.equal(error.message.split(/(?<=[.!?])\s+/).length,1);
   for(const raw of ['permission denied','The encoded data was not valid','The artifact seal contains','too_deep'])assert.ok(!error.message.includes(raw));
   return true;
  });
});
test('file reading preserves AbortError instead of turning cancellation into a rejection',async()=>{
 const abort=new DOMException('cancelled','AbortError');
 const f=file('snapshot.json','x');f.webkitRelativePath='';f.arrayBuffer=async()=>{throw abort;};
 await assert.rejects(importSnapshot([f]),error=>error===abort&&error.reason===undefined);
});
test('oversized folder rejected before reading files',async()=>{
 const f=file('snapshot.json','x'); f.size=65*1024*1024; f.arrayBuffer=()=>{throw Error('must not read')};await assert.rejects(importSnapshot([f]),error=>error.reason==='too_large');
});
test('JSON config secret in a local file is a local finding, not a publish-gate failure',async()=>{
 const result=await importSnapshot(capture({config:'{"api_key":"abcdefghijklmnop"}'}));assert.equal(result.verified,true,JSON.stringify(result.reasons));
 assert.ok(result.localFindings[0].rules.some(r=>r.id==='json-secret'&&r.review===1));assertNoMatchedText(result,['abcdefghijklmnop']);
});
test('snapshot bytes are read once, reused for the seal and publish body',async()=>{
 const files=capture();const json=files.find(f=>f.name==='snapshot.json');const original=json.arrayBuffer;let reads=0;json.arrayBuffer=async()=>{reads++;return original();};assert.equal((await importSnapshot(files)).verified,true);assert.equal(reads,1);
});
test('excessively deep JSON is rejected before preview rendering',async()=>{
 const data={...fixture,notes:JSON.parse('['.repeat(70)+'0'+']'.repeat(70))};const f=file('snapshot.json',JSON.stringify(data));f.webkitRelativePath='';await assert.rejects(importSnapshot([f]),error=>error.reason==='too_deep');
});

test('sealed configs cannot be omitted from the config index', async () => {
 const result = await importSnapshot(capture({modify(data) {
  data.config_index = []; data.privacy.config_files_captured = 0;
 }}));
 assert.equal(result.verified, false);
 assert.ok(result.reasons.some(reason => reason.includes('config index does not cover exactly')));
});
test('non-config artifacts cannot masquerade as config entries', async () => {
 const result = await importSnapshot(capture({modify(data) {
  const report = data.artifacts.find(item => item.path === 'REPORT.md');
  data.config_index = [{...report, source:'/etc/example.conf', snapshot_sha256:report.sha256, redactions:0}];
 }}));
 assert.equal(result.verified, false);
 assert.ok(result.reasons.some(reason => reason.includes('config index does not cover exactly')));
});
test('cancelled imports stop before any file read', async () => {
 const controller = new AbortController(); controller.abort();
 const files = capture();
 for (const file of files) file.arrayBuffer = () => { throw Error('must not read'); };
 await assert.rejects(importSnapshot(files, {signal:controller.signal}), {name:'AbortError'});
});
test('cancellation during a read stops remaining file reads and hashing', async () => {
 const controller = new AbortController(); const files = capture();
 let reads = 0;
 for (const file of files) {
  const read = file.arrayBuffer;
  file.arrayBuffer = async () => { reads++; const bytes = await read(); controller.abort(); return bytes; };
 }
 await assert.rejects(importSnapshot(files, {signal:controller.signal}), {name:'AbortError'});
 assert.equal(reads, 1);
});


test('collector generated locale artifact need not appear in config_index', async () => {
 const result = await importSnapshot(capture({extraBodies:[['etc/locale.gen.active','en_US.UTF-8 UTF-8\n']]}));
 assert.equal(result.verified, true, JSON.stringify(result.reasons));
});
test('generated locale artifact is still scanned, hashed and sealed', async () => {
 const leaked = await importSnapshot(capture({extraBodies:[['etc/locale.gen.active','password=abcdefghijklmnop\n']]}));
 assert.equal(leaked.verified, true, JSON.stringify(leaked.reasons));
 assert.deepEqual(leaked.localFindings.map(f=>f.path), ['etc/locale.gen.active']);
 const files = capture({extraBodies:[['etc/locale.gen.active','en_US.UTF-8 UTF-8\n']]});
 files[2] = file('etc/locale.gen.active','changed');
 const changed = await importSnapshot(files);
 assert.equal(changed.verified, false);
 assert.ok(changed.reasons.some(reason => reason.includes('Seal mismatch')));
});

