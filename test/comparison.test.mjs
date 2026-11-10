import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compareSnapshots, parseComparisonText, MAX_COMPARISON_BYTES } from '../public/assets/comparison.js';
const fixture=JSON.parse(readFileSync(new URL('../public/fixtures/sample-snapshot.json',import.meta.url)));
test('comparison reports real recorded system differences and preserves source objects',()=>{
 const before=structuredClone(fixture),after=structuredClone(fixture),saved=JSON.stringify(before);
 after.hardware.memory.total_bytes=32*2**30;after.host.kernel='new-kernel';
 const result=compareSnapshots(before,after);
 assert.equal(result.system.filter(x=>x.status==='changed').length,2);
 assert.equal(result.system.find(x=>x.name==='RAM').before,'16.00 GiB');
 assert.equal(result.system.find(x=>x.name==='RAM').after,'32.00 GiB');
 assert.equal(JSON.stringify(before),saved);assert.equal(result.packages.rows.length,0);
});
test('missing fields are unknown, not invented hardware changes',()=>{
 const after=structuredClone(fixture);delete after.hardware.gpu;after.host.kernel={unexpected:true};
 const result=compareSnapshots(fixture,after);
 assert.equal(result.system.find(x=>x.name==='GPU').status,'not-comparable');
 assert.equal(result.system.find(x=>x.name==='Kernel').status,'not-comparable');
 assert.equal(result.rows.length,0);
});
test('exact memory comparison is not hidden by rounded display',()=>{
 const after=structuredClone(fixture);after.hardware.memory.total_bytes+=4096;
 assert.equal(compareSnapshots(fixture,after).system.find(x=>x.name==='RAM').status,'changed');
});
test('package changes distinguish version updates from new and missing index entries',()=>{
 const before=structuredClone(fixture),after=structuredClone(fixture);
 before.packages.all=['alpha 1','beta 2','stable 3'];after.packages.all=['alpha 2','gamma 4','stable 3'];
 const result=compareSnapshots(before,after);
 assert.deepEqual(result.packages.rows.map(x=>[x.name,x.status]),[['alpha','changed'],['beta','removed'],['gamma','added']]);
 assert.equal(result.packages.unchanged,1);
 assert.equal(compareSnapshots(after,before).packages.rows.find(x=>x.name==='beta').status,'added');
});
test('missing, malformed, duplicate or oversized package inventory is not treated as empty',()=>{
 for(const all of [undefined,[null],['dup 1','dup 2'],['a\nb'],Array(20001).fill('same')]){
  const after=structuredClone(fixture);after.packages.all=all;
  const result=compareSnapshots(fixture,after);assert.equal(result.packages.available,false);assert.equal(result.packages.rows.length,0);
 }
 assert.throws(()=>compareSnapshots(fixture,fixture,{packageKind:'anything'}));
});
test('missing package version is uncertainty, not a verified update',()=>{
 const before=structuredClone(fixture),after=structuredClone(fixture);
 before.packages.all=['alpha'];after.packages.all=['alpha 2'];
 assert.equal(compareSnapshots(before,after).packages.rows[0].status,'not-comparable');
 after.packages.all=['alpha'];assert.equal(compareSnapshots(before,after).packages.unknown,1);assert.equal(compareSnapshots(before,after).packages.unchanged,0);
});
test('config comparisons are redacted fingerprints and do not read or include file bodies',()=>{
 const before=structuredClone(fixture),after=structuredClone(fixture);
 before.config_index=[{path:'etc/first',snapshot_sha256:'a'.repeat(64)},{path:'etc/old',snapshot_sha256:'b'.repeat(64)}];
 after.config_index=[{path:'etc/first',snapshot_sha256:'c'.repeat(64)},{path:'etc/new',snapshot_sha256:'b'.repeat(64),body:'do not include'}];
 const result=compareSnapshots(before,after);assert.deepEqual(result.configs.rows.map(x=>[x.name,x.status]),[['etc/first','changed'],['etc/new','added'],['etc/old','removed']]);
 assert.ok(!JSON.stringify(result).includes('do not include'));assert.match(result.limits,/No file bodies/);
});
test('config ambiguity is surfaced without false deletions or hash claims',()=>{
 const before=structuredClone(fixture),after=structuredClone(fixture);
 before.config_index=[{path:'etc/a'}];after.config_index=[{path:'etc/a'}];
 let result=compareSnapshots(before,after);assert.equal(result.configs.unknown,1);assert.equal(result.configs.unchanged,0);
 for(const values of [[{path:'../unsafe'}],[{path:'etc/a'},{path:'etc/a'}],null]){
  after.config_index=values;result=compareSnapshots(before,after);assert.equal(result.configs.available,false);assert.equal(result.configs.rows.length,0);
 }
});
test('comparison date direction is explicit and local parsing preserves privacy warnings',()=>{
 const before=structuredClone(fixture),after=structuredClone(fixture);before.captured_at='2026-11-07';after.captured_at='2020-01-01';
 assert.equal(compareSnapshots(before,after).reversedDates,true);
 before.host.hostname='person@example.com';
 const parsed=parseComparisonText(JSON.stringify(before));assert.ok(parsed.privacyFindings>0);assert.equal(parsed.data.host.hostname,'person@example.com');
});
test('comparison parsing rejects duplicate keys, invalid schema and oversized files',()=>{
 assert.throws(()=>parseComparisonText('{"schema":"xsnapshot/v1","schema":"xsnapshot/v1"}'));
 assert.throws(()=>parseComparisonText(JSON.stringify({...fixture,schema:'other'})));
 assert.throws(()=>parseComparisonText(' '.repeat(MAX_COMPARISON_BYTES+1)));
 const source=JSON.stringify(fixture).replace('"schema":','"schema":"xsnapshot/v1","sch\\u0065ma":');
 assert.throws(()=>parseComparisonText(source),error=>error.code==='duplicate_key');
});
