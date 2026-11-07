/** Imported llama-bench evidence, not a prediction or authenticated measurement. */
export const MAX_MODEL_BENCHMARK_BYTES=2*1024*1024;
export const MODEL_BENCHMARK_SOURCE='https://github.com/ggml-org/llama.cpp/tree/master/tools/llama-bench';
const object=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const clean=value=>typeof value==='string'&&value.trim()?value.replace(/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g,' ').trim().slice(0,256):null;

function strictJSON(text) {
 if(typeof text!=='string'||new TextEncoder().encode(text).byteLength>MAX_MODEL_BENCHMARK_BYTES)throw Error('Benchmark JSON is limited to 2 MiB.');
 let data;try{data=JSON.parse(text);}catch{throw Error('Choose the JSON array produced by llama-bench -o json, not JSONL or a console log.');}
 const tokens=text.match(/"(?:[^"\\]|\\.)*"|[{}\[\]:,]|true|false|null|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/gs)||[];
 if(tokens.length>200000)throw Error('Benchmark JSON is too complex.');
 let pos=0;
 function visit(depth) {
  if(depth>12)throw Error('Benchmark JSON is nested too deeply.');
  const token=tokens[pos++];
  if(token==='{'){
   const keys=new Set();
   while(tokens[pos]!=='}'){
    const key=JSON.parse(tokens[pos++]);if(keys.has(key))throw Error('Duplicate JSON keys are not accepted.');keys.add(key);pos++;visit(depth+1);
    if(tokens[pos]!==',')break;pos++;
   }pos++;
  }else if(token==='['){while(tokens[pos]!==']'){visit(depth+1);if(tokens[pos]!==',')break;pos++;}pos++;}
  else if(/^-?\d/.test(token)&&!Number.isFinite(Number(token)))throw Error('Non-finite numbers are not accepted.');
 }
 visit(0);return data;
}
function integer(row,key,{min=0,max=1000000000,required=false}={}) {
 if(row[key]===undefined){if(required)throw Error('Missing '+key+'.');return null;}
 if(!Number.isSafeInteger(row[key])||row[key]<min||row[key]>max)throw Error('Invalid '+key+'.');return row[key];
}
function optionalText(row,key) {
 if(row[key]===undefined)return null;
 if(typeof row[key]!=='string')throw Error('Invalid '+key+'.');return clean(row[key]);
}
export function parseModelBenchmark(text) {
 const data=strictJSON(text);
 if(!Array.isArray(data)||data.length<1||data.length>256)throw Error('Supply 1 to 256 llama-bench results in a JSON array.');
 const results=data.map((row,index)=>{
  try{
   if(!object(row))throw Error('Each result must be an object.');
   if(row.embeddings!==undefined&&typeof row.embeddings!=='boolean')throw Error('Invalid embeddings setting.');
   if(row.embeddings===true)throw Error('Embedding-mode tests are not supported by the prompt/generation inspector.');
   const model=optionalText(row,'model_type');if(!model)throw Error('Missing model_type.');
   const promptTokens=integer(row,'n_prompt',{required:true}),generationTokens=integer(row,'n_gen',{required:true}),tokens=promptTokens+generationTokens;
   if(!tokens)throw Error('The test must process or generate tokens.');
   if(!Array.isArray(row.samples_ns)||row.samples_ns.length<1||row.samples_ns.length>1000||row.samples_ns.some(n=>!Number.isSafeInteger(n)||n<=0))throw Error('Supply 1 to 1,000 positive, safe-integer samples_ns timings.');
   const rates=row.samples_ns.map(ns=>tokens*1e9/ns);
   if(rates.some(n=>!Number.isFinite(n)||n<=0))throw Error('Timing-derived rates are out of range.');
   let mean=0,squared=0;rates.forEach((n,i)=>{const delta=n-mean;mean+=delta/(i+1);squared+=delta*(n-mean);});
   const close=(a,b)=>Math.abs(a-b)<=Math.max(.00001,Math.abs(b)*.00003);
   if(row.avg_ts!==undefined&&(!Number.isFinite(row.avg_ts)||row.avg_ts<=0||!close(row.avg_ts,mean)))throw Error('avg_ts disagrees with the recorded timings. Export the original JSON again.');
   if(row.samples_ts!==undefined&&(!Array.isArray(row.samples_ts)||row.samples_ts.length!==rates.length||row.samples_ts.some((n,i)=>!Number.isFinite(n)||n<=0||!close(n,rates[i]))))throw Error('samples_ts disagrees with samples_ns.');
   const depth=integer(row,'n_depth'),phase=promptTokens&&generationTokens?'combined':promptTokens?'prompt':'generation';
   return {
    index:index+1,model,phase,promptTokens,generationTokens,depth,
    averageTokensPerSecond:mean,sampleStddev:rates.length>1?Math.sqrt(Math.max(0,squared)/(rates.length-1)):null,
    minTokensPerSecond:Math.min(...rates),maxTokensPerSecond:Math.max(...rates),repetitions:rates.length,
    modelBytes:integer(row,'model_size',{min:1,max:Number.MAX_SAFE_INTEGER}),parameters:integer(row,'model_n_params',{min:1,max:Number.MAX_SAFE_INTEGER}),
    batch:integer(row,'n_batch',{min:1}),microBatch:integer(row,'n_ubatch',{min:1}),threads:integer(row,'n_threads',{min:1}),gpuLayers:integer(row,'n_gpu_layers',{min:-1}),
    backend:optionalText(row,'backends'),cpu:optionalText(row,'cpu_info'),gpu:optionalText(row,'gpu_info'),cacheK:optionalText(row,'type_k'),cacheV:optionalText(row,'type_v'),
    build:optionalText(row,'build_commit'),recordedTime:optionalText(row,'test_time'),
   };
  }catch(error){throw Error('Result '+(index+1)+': '+error.message);}
 });
 return {schema:'xsnapshot/model-benchmark/v1',source:MODEL_BENCHMARK_SOURCE,results,
  limits:['Imported timings and labels are unverified; this tool cannot prove they came from this PC.','Rates exclude tokenization and sampling, as documented by llama-bench. They are not end-to-end chat latency.','Prompt processing, generation and combined tests are different workloads. Do not rank their rates together.','No compatibility, quality or memory-fit verdict is made. Conditions and runtime settings may differ between records.','Only selected labels, settings and timing aggregates are exported. Model paths, source filenames, raw samples and arbitrary fields are omitted.']};
}
