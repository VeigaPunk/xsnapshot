import { parseModelBenchmark, MAX_MODEL_BENCHMARK_BYTES, MODEL_BENCHMARK_SOURCE } from './model-benchmark.js';

const phases={prompt:'Prompt processing',generation:'Text generation',combined:'Prompt + generation'};
const shown=value=>value===null?'Not recorded':String(value);
const rate=value=>value===null?'Needs more than one repetition':value.toLocaleString('en-US',{maximumFractionDigits:2});
export function createModelBenchmarkInspector(key) {
 const input=el('input',{type:'file',id:key+'-model-benchmark',accept:'.json,application/json','aria-describedby':key+'-model-benchmark-help '+key+'-model-benchmark-status'});
 const clear=el('button',{type:'button',class:'ghost',disabled:true},['Clear model benchmark']);
 const download=el('button',{type:'button',class:'ghost',disabled:true},['Download model benchmark report']);
 const status=el('p',{id:key+'-model-benchmark-status',class:'status',role:'status','aria-live':'polite'});
 const phase=el('select',{id:key+'-model-phase',disabled:true},[['all','All test types'],...Object.entries(phases)].map(([value,label])=>el('option',{value},[label])));
 const select=el('select',{id:key+'-model-run',disabled:true});
 const result=el('div',{class:'model-benchmark-result','aria-live':'polite'},[el('p',{},['Choose a llama-bench JSON file to show its measured results here.'])]);
 const section=el('section',{class:'model-benchmark-inspector','aria-labelledby':key+'-model-benchmark-title'},[
  el('h4',{id:key+'-model-benchmark-title'},['See measured local model speed']),
  el('p',{id:key+'-model-benchmark-help'},['Already ran llama-bench? Open its JSON output here, up to 2 MiB. See prompt-processing and generation rates from recorded timings. Nothing is uploaded and no model is run by this site.']),
  field('llama-bench JSON file',input),el('div',{class:'workbench-actions'},[clear,download]),status,
  el('div',{class:'tool-fields'},[field('Benchmark test type',phase),field('Recorded model test',select)]),result,
  el('p',{class:'tool-note'},['Import does not prove these results came from this PC. Keep the original output for full test settings. This summary includes selected model/hardware labels and settings, but omits model paths, source filenames and raw samples. It stays local unless you share it yourself.']),
  el('details',{class:'methodology'},[
   el('summary',{},['How to produce a benchmark JSON']),
   el('p',{},['Use a trusted llama.cpp build and a model you are allowed to run. After reviewing its documentation, run the benchmark locally with -o json and save stdout to a new file. The website does not install software, download weights or execute commands.']),
   el('p',{},['Keep the model, precision, runtime build, GPU layers, threads, batch sizes and context depth with each result. Tokenization and sampling are excluded from llama-bench timings.']),
   el('a',{href:MODEL_BENCHMARK_SOURCE,target:'_blank',rel:'noopener noreferrer'},['Official llama-bench instructions and JSON format']),
  ]),
 ]);
 let generation=0,report=null;
 function reset(empty=false){report=null;download.disabled=true;phase.disabled=true;phase.value='all';select.disabled=true;select.replaceChildren();result.replaceChildren();if(empty)result.append(el('p',{},['Choose a llama-bench JSON file to show its measured results here.']));status.classList.remove('field-error');}
 function render(){
  const run=report?.results.find(row=>String(row.index)===select.value);
  result.replaceChildren();if(!run){if(report)result.append(el('p',{class:'tool-note'},['No recorded tests match this type. Choose another test type.']));return;}
  const rows=[['Mean rate',rate(run.averageTokensPerSecond)+' tokens/s'],['Sample standard deviation',rate(run.sampleStddev)+(run.sampleStddev===null?'':' tokens/s')],['Repetitions',run.repetitions],['Observed range',rate(run.minTokensPerSecond)+'–'+rate(run.maxTokensPerSecond)+' tokens/s'],['Prompt tokens',run.promptTokens],['Generated tokens',run.generationTokens],['Prefilled context depth',shown(run.depth)],['Recorded backend',shown(run.backend)],['Batch / micro-batch',shown(run.batch)+' / '+shown(run.microBatch)],['Threads',shown(run.threads)],['GPU-layer setting',shown(run.gpuLayers)],['KV cache K / V',shown(run.cacheK)+' / '+shown(run.cacheV)],['Recorded CPU',shown(run.cpu)],['Recorded GPU',shown(run.gpu)],['Runtime build',shown(run.build)],['Recorded time',shown(run.recordedTime)]];
  const facts=el('dl',{class:'tool-facts'},rows.map(([label,value])=>el('div',{},[el('dt',{},[label]),el('dd',{},[String(value)])])));
  result.append(el('p',{class:'eyebrow'},[phases[run.phase]]),el('h5',{},[run.model]),facts,
   el('p',{class:'tool-note'},['Calculated from imported repetition timings, not a prediction for this snapshot. Mean rate is the average of each repetition’s tokens per second. Standard deviation describes repetition variation, not a confidence interval.']),
   el('p',{class:'tool-note'},[run.phase==='combined'?'Combined rate counts prompt and generated tokens together. It is not a standalone generation speed.':run.phase==='prompt'?'Prompt processing measures input evaluation. It is not the speed at which a chat response appears.':'Generation timings exclude tokenization and sampling. End-to-end chat speed and time to first token can differ.']));
 }
 function filter(){
  if(!report)return;
  const runs=report.results.filter(row=>phase.value==='all'||row.phase===phase.value);
  select.replaceChildren(...runs.map(row=>el('option',{value:row.index},[row.index+'. '+phases[row.phase]+' · '+row.model+' · '+(row.promptTokens+row.generationTokens)+' tokens'])));select.disabled=runs.length===0;render();
 }
 phase.addEventListener('change',filter);select.addEventListener('change',render);
 input.addEventListener('change',async()=>{
  const current=++generation;reset();input.removeAttribute('aria-invalid');const file=input.files?.[0];clear.disabled=!file;
  if(!file){reset();status.textContent='No benchmark file selected.';return;}
  try{
   if(file.size>MAX_MODEL_BENCHMARK_BYTES)throw Error('Benchmark JSON is limited to 2 MiB.');
   status.textContent='Reading model benchmark locally…';
   const text=await file.text();if(current!==generation)return;report=parseModelBenchmark(text);phase.disabled=false;download.disabled=false;filter();status.textContent='Imported '+report.results.length+' recorded tests. Results are not verified against this snapshot.';
  }catch(error){if(current!==generation)return;reset();input.setAttribute('aria-invalid','true');status.classList.add('field-error');status.textContent=error instanceof Error?error.message:'The model benchmark could not be read.';}
 });
 clear.addEventListener('click',()=>{generation++;reset(true);input.value='';input.removeAttribute('aria-invalid');clear.disabled=true;status.textContent='Model benchmark cleared from this tab.';input.focus();});
 download.addEventListener('click',()=>{
  if(!report)return;let url;
  try{url=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)+'\n'],{type:'application/json'}));const a=el('a',{href:url,download:'xsnapshot-model-benchmark.json'});section.append(a);a.click();a.remove();status.textContent='Model benchmark report download requested. Review its labels before sharing.';}
  catch{status.textContent='The download could not start. Your benchmark remains local.';}
  finally{if(url)setTimeout(()=>URL.revokeObjectURL(url),1000);}
 });
 return section;
}
function field(label,input){return el('div',{class:'tool-field'},[el('label',{for:input.id},[label]),input]);}
function el(tag,attributes={},children=[]) {const node=document.createElement(tag);for(const [key,value]of Object.entries(attributes))if(value!==false&&value!==null)node.setAttribute(key,String(value));for(const child of children)node.append(child instanceof Node?child:document.createTextNode(String(child)));return node;}
