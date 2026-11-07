import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { memoryGiB, estimateKVCache, compareModels, MODEL_REFERENCES, hardwareProfile, estimateModel, gameMemoryChecks, GAME_REFERENCES, snapshotChecks, rebuildPlan, parseFrameTimes, MAX_BENCHMARK_BYTES } from '../public/assets/insights.js';
const fixture=JSON.parse(readFileSync(new URL('../public/fixtures/sample-snapshot.json',import.meta.url)));
const csv=values=>'frametime_ms\n'+values.join('\n');

test('memory units preserve binary/decimal distinction and reject guesses',()=>{
 assert.equal(memoryGiB('8192 MiB'),8);assert.equal(memoryGiB('16 GiB'),16);assert.equal(memoryGiB('8 GB'),8e9/2**30);
 for(const value of ['8G','unknown','8 GiB + 4 GiB','-8 GiB','0 GiB','8 GB total',null,8])assert.equal(memoryGiB(value),null);
});
test('hardware profile reads recorded values and never invents missing fields',()=>{
 const profile=hardwareProfile(fixture);assert.equal(profile.ramGiB,16);assert.equal(profile.vramGiB,8);assert.equal(profile.availableGiB,12);
 assert.deepEqual(hardwareProfile({}),{cpu:'Not recorded',gpu:'Not recorded',os:'Not recorded',ramGiB:null,vramGiB:null,availableGiB:null});
 const data=structuredClone(fixture);data.hardware.memory.available_bytes=2**50;assert.equal(hardwareProfile(data).availableGiB,null);
});
test('model estimates use documented arithmetic and explicit allowances, not compatibility',()=>{
 const result=estimateModel({parameters:4,bits:4,budgetGiB:8});
 assert.equal(result.weightsGiB,4e9*.5/2**30);assert.equal(result.totalGiB,result.weightsGiB+3);assert.equal(result.status,'within-assumptions');
 assert.equal(estimateModel({parameters:8.2,bits:16,budgetGiB:8}).status,'over-budget');
 assert.equal(estimateModel({parameters:4,budgetGiB:null}).status,'unknown');
 assert.equal(estimateModel({parameters:4,budgetGiB:1,overheadGiB:0,kvGiB:0}).headroomGiB,1-4e9*.5/2**30);
});
test('model estimates reject invalid or non-finite assumptions',()=>{
 for(const delta of [{parameters:0},{parameters:NaN},{bits:3},{overheadGiB:-1},{kvGiB:Infinity},{budgetGiB:0},{budgetGiB:-1},{budgetGiB:Infinity},{budgetGiB:4097}])assert.throws(()=>estimateModel({parameters:4,budgetGiB:8,...delta}),/Enter/);
});
test('game checks compare memory capacity only, retaining unknown thresholds',()=>{
 const profile=hardwareProfile(fixture);assert.deepEqual(gameMemoryChecks(profile,GAME_REFERENCES[0]).map(x=>x.status),['capacity-met','unknown']);
 assert.deepEqual(gameMemoryChecks({...profile,ramGiB:4,vramGiB:null},GAME_REFERENCES[1]).map(x=>x.status),['below-capacity','unknown']);
 assert.ok(GAME_REFERENCES.every(x=>x.source.startsWith('https://')));
});
test('record checks distinguish old/future captures and recorded memory pressure',()=>{
 const data=structuredClone(fixture);data.hardware.memory.available_bytes=100;
 assert.match(snapshotChecks(data,Date.parse('2027-01-01')).map(x=>x.title).join(' '),/Refresh before a big decision.*Check memory pressure/);
 assert.match(snapshotChecks(data,Date.parse('2020-01-01'))[0].detail,/future/);
 assert.ok(snapshotChecks({}).some(x=>x.title==='Verify GPU memory'));
});
test('rebuild checklist uses actual package/config inventory without commands or file bodies',()=>{
 const data=structuredClone(fixture);data.packages.explicit=['example-package','other\nvalue'];data.config_index=[{source:'/etc/example.conf',path:'etc/example.conf'}];
 const plan=rebuildPlan(data);assert.match(plan,/EXPLICIT PACKAGE INVENTORY \(2\)\nexample-package\nother value/);assert.match(plan,/\/etc\/example.conf → etc\/example.conf/);
 assert.match(plan,/not an executable restore script/);assert.match(plan,/does not contain config file bodies/);
});
test('frame-time analysis derives FPS from duration, not the average instantaneous FPS',()=>{
 const result=parseFrameTimes(csv([...Array(99).fill(10),100]));
 assert.equal(result.frames,100);assert.equal(result.durationSeconds,1.09);assert.equal(result.averageFps,100000/1090);assert.equal(result.onePercentLow,10);assert.equal(result.maxFrameMs,100);
 assert.equal(parseFrameTimes('\uFEFF'+csv(Array(100).fill(20))+'\n').averageFps,50);
});
test('frame-time analysis rejects malformed, excessive, undersized and zero-duration samples',()=>{
 for(const value of ['other\n'+Array(100).fill(10).join('\n'),csv(Array(99).fill(10)),csv([...Array(99).fill(10),0]),csv([...Array(99).fill(10),-5]),csv([...Array(99).fill(10),'1,2']),csv([...Array(99).fill(10),60001]),'x'.repeat(MAX_BENCHMARK_BYTES+1)])assert.throws(()=>parseFrameTimes(value));
});

test('model architecture cache grows with context and concurrency, independently of weights',()=>{
 const model=MODEL_REFERENCES.find(x=>x.id==='qwen3-4b');
 const base=estimateKVCache({...model,contextTokens:4096,sequences:1,cacheBits:16});
 assert.equal(base,.5625);
 assert.equal(estimateKVCache({...model,contextTokens:8192,sequences:2,cacheBits:16}),base*4);
 assert.equal(estimateKVCache({...model,cacheBits:8}),base/2);
 const results=compareModels({budgetGiB:8});
 assert.equal(results.length,6);assert.equal(results[0].name,'Qwen3-0.6B');
 assert.equal(results.find(x=>x.id==='qwen3-14b').status,'over-budget');
 assert.equal(results.find(x=>x.id==='qwen3-4b').status,'within-assumptions');
 assert.ok(results.every(x=>x.source.startsWith('https://huggingface.co/Qwen/')&&x.configSource.endsWith('/config.json')));
});
test('cache assumptions reject fractions, zeros, excessive contexts and unsupported precision',()=>{
 const model=MODEL_REFERENCES[0];
 for(const delta of [{layers:0},{kvHeads:1.5},{headDimension:NaN},{contextTokens:32769},{sequences:0},{sequences:17},{cacheBits:4}])assert.throws(()=>estimateKVCache({...model,...delta}));
});
const present=(rows,header='Application,ProcessID,SwapChainAddress,MsBetweenPresents')=>header+'\n'+rows.join('\n');
test('PresentMon imports exactly one stream and labels presents rather than visible FPS',()=>{
 const rows=Array(100).fill('"Game, quoted.exe",123,0xA,20');
 const result=parseFrameTimes(present(['"Game, quoted.exe",123,0xA,0',...rows]));
 assert.equal(result.averageFps,50);assert.equal(result.metric,'application-presents');assert.equal(result.format,'PresentMon');assert.equal(result.skipped,1);assert.equal(result.frames,100);
 assert.equal(result.medianFrameMs,20);assert.equal(result.p99FrameMs,20);
 assert.equal(result.distribution.reduce((sum,x)=>sum+x.count,0),100);
 assert.ok(!JSON.stringify(result).includes('quoted.exe'));
});
test('PresentMon never mixes different processes or swap chains and rejects ambiguous files',()=>{
 const rows=Array(100).fill('game,1,0xA,20');
 for(const bad of ['other,1,0xA,20','game,2,0xA,20','game,1,0xB,20','game,1,0xA,0','game,1,,20','game,1,0xA,NA','game,1,0xA,20,extra','"unterminated,1,0xA,20','"game"x,1,0xA,20'])
  assert.throws(()=>parseFrameTimes(present([...rows,bad])));
 assert.throws(()=>parseFrameTimes(present(rows,'Application,ProcessID,SwapChainAddress,CPUFrameTime')));
 assert.throws(()=>parseFrameTimes(present(rows,'Application,Application,SwapChainAddress,MsBetweenPresents')));
});
