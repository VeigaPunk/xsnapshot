import test from 'node:test';
import assert from 'node:assert/strict';
import {parseModelBenchmark,MAX_MODEL_BENCHMARK_BYTES} from '../public/assets/model-benchmark.js';
import {benchmarkRow,benchmarkFixture} from '../test-support/model-benchmark-fixture.mjs';
const parse=(rows=benchmarkFixture())=>parseModelBenchmark(JSON.stringify(rows));
test('model rates are the mean of repetition rates, not total tokens divided by total duration',()=>{
 const result=parse().results[1];assert.equal(result.averageTokensPerSecond,75);assert.notEqual(result.averageTokensPerSecond,200e9/3e9);assert.equal(result.sampleStddev,Math.sqrt(1250));assert.equal(result.minTokensPerSecond,50);assert.equal(result.maxTokensPerSecond,100);assert.equal(result.repetitions,2);
});
test('model import separates prompt, generation and combined workloads and retains context',()=>{
 assert.deepEqual(parse().results.map(x=>x.phase),['prompt','generation','combined']);
 const result=parse([benchmarkRow({n_depth:2048})]).results[0];assert.equal(result.depth,2048);assert.equal(result.gpuLayers,-1);assert.equal(result.threads,8);
});
test('model import matches published llama-bench JSON example arithmetic',()=>{
 const result=parse([benchmarkRow({model_type:'qwen2 7B Q4_K - Medium',n_prompt:512,n_gen:0,samples_ns:[74601900,71632900,71745200,71952700,70745500],samples_ts:[6863.1,7147.55,7136.37,7115.79,7237.21],avg_ts:7100.002165})]).results[0];
 assert.ok(Math.abs(result.averageTokensPerSecond-7100.002165)<.000001);assert.ok(Math.abs(result.sampleStddev-140.341520)<.000001);
});
test('model aggregate export omits paths, filenames, arbitrary metadata and raw timings',()=>{
 const report=parse([benchmarkRow({secret:'private-extra',source_file:'/private/input.json'})]),text=JSON.stringify(report);
 assert.doesNotMatch(text,/private-extra|\/private|model_filename|samples_ns|samples_ts|source_file/);assert.match(text,/tokenization and sampling/);assert.equal(report.results[0].cpu,'Synthetic CPU');
});
test('a single model repetition has no sample standard deviation and optional settings remain unknown',()=>{
 const result=parse([{model_type:'one',n_prompt:0,n_gen:10,samples_ns:[1e9]}]).results[0];assert.equal(result.averageTokensPerSecond,10);assert.equal(result.sampleStddev,null);assert.equal(result.depth,null);assert.equal(result.backend,null);
});
test('model import rejects inconsistent rates and malformed selected fields',()=>{
 for(const changes of [{avg_ts:99},{samples_ts:[100,49]},{samples_ts:[100]},{samples_ns:[]},{samples_ns:[0]},{samples_ns:[-1]},{samples_ns:[1.5]},{samples_ns:[Number.MAX_SAFE_INTEGER+1]},{n_prompt:0,n_gen:0},{n_gen:'100'},{n_gen:-1},{n_threads:0},{n_gpu_layers:-2},{backends:{}},{model_type:''}])assert.throws(()=>parse([benchmarkRow(changes)]),/Result 1/);
});
test('model JSON rejects duplicate escaped keys, overflow, deep input and non-array formats',()=>{
 for(const text of ['{}','[]','null','{}\n{}','[{"n_gen":100,"n_\\u0067en":200}]','[{"number":1e999}]','['.repeat(14)+'0'+']'.repeat(14)])assert.throws(()=>parseModelBenchmark(text));
 assert.throws(()=>parse(Array.from({length:257},()=>benchmarkRow())),/1 to 256/);
});
test('model JSON size and sample bounds are enforced before reporting',()=>{
 assert.throws(()=>parseModelBenchmark(' '.repeat(MAX_MODEL_BENCHMARK_BYTES+1)),/2 MiB/);
 assert.throws(()=>parseModelBenchmark(JSON.stringify([{text:'漢'.repeat(MAX_MODEL_BENCHMARK_BYTES/2)}])),/2 MiB/);
 assert.throws(()=>parse([benchmarkRow({samples_ns:Array(1001).fill(1e9)})]),/1,000/);
});
test('model labels are bounded and control or bidi characters do not spoof display',()=>{
 const result=parse([benchmarkRow({model_type:'<img src=x>\n\u202etest'+ 'a'.repeat(400)})]).results[0];assert.ok(result.model.startsWith('<img src=x>  test'));assert.equal(result.model.length,256);
});
test('embedding workloads cannot be mislabeled as text-generation benchmarks',()=>{
 assert.throws(()=>parse([benchmarkRow({embeddings:true})]),/Embedding-mode/);
 assert.throws(()=>parse([benchmarkRow({embeddings:'false'})]),/Invalid embeddings/);
 assert.equal(parse([benchmarkRow({embeddings:false})]).results[0].phase,'generation');
});
