import { createModelBenchmarkInspector } from './model-benchmark-view.js';
import { createGGUFInspector } from './gguf-view.js';
import { compareBenchmarkRuns } from './benchmark-comparison.js';
import { parseComparisonText, compareSnapshots, MAX_COMPARISON_BYTES } from './comparison.js';
import { REFERENCE_DATE, MODEL_REFERENCES, GAME_REFERENCES, hardwareProfile, compareModels, gameMemoryChecks, snapshotChecks, rebuildPlan, parseFrameTimes, MAX_BENCHMARK_BYTES } from './insights.js';

const TABS=[['optimize','Overview'],['models','Local AI'],['gaming','Gaming'],['troubleshoot','Troubleshoot'],['compare','Changes'],['rebuild','Rebuild']];
let sequence=0;
export function createWorkbench({data,mode='local',id,goal=new URLSearchParams(location.search).get('goal')}={}) {
 const key=`workbench-${++sequence}`,profile=hardwareProfile(data);
 const card=node('section',{class:'workbench','aria-labelledby':`${key}-title`},[
  node('p',{class:'eyebrow'},['THE SNAPSHOT WORKBENCH']),node('h2',{id:`${key}-title`},['Understand what this setup can do.']),
  node('p',{},[mode==='sample'?'Synthetic sample. Explore the tools without sharing personal files.':'Built-in tools run in your browser. Calculations and benchmark files stay in this tab.']),
 ]);
 const tabs=node('div',{class:'workbench-tabs',role:'tablist','aria-label':'Snapshot tools'}),body=node('div');
 const panels=new Map([
  ['optimize',overview(data,profile)],['models',models(profile,key)],['gaming',gaming(profile,key)],['troubleshoot',troubleshoot(data,key)],['compare',comparison(data,key)],['rebuild',rebuild(data,key)],
 ]);
 TABS.forEach(([name,label],index)=>{
  const button=node('button',{type:'button',role:'tab',id:`${key}-${name}`,'data-goal':name,'aria-controls':`${key}-${name}-panel`},[label]);
  const pane=panels.get(name);pane.id=`${key}-${name}-panel`;pane.setAttribute('role','tabpanel');pane.setAttribute('aria-labelledby',button.id);pane.tabIndex=0;
  button.addEventListener('click',()=>select(name));
  button.addEventListener('keydown',event=>{let next;if(event.key==='ArrowRight')next=(index+1)%TABS.length;if(event.key==='ArrowLeft')next=(index+TABS.length-1)%TABS.length;if(event.key==='Home')next=0;if(event.key==='End')next=TABS.length-1;if(next!==undefined){event.preventDefault();select(TABS[next][0],true);}});
  tabs.append(button);body.append(pane);
 });
 function select(name,focus=false){for(const tab of tabs.children){const active=tab.dataset.goal===name;tab.setAttribute('aria-selected',String(active));tab.tabIndex=active?0:-1;if(active&&focus)tab.focus();panels.get(tab.dataset.goal).hidden=!active;}}
 select(TABS.some(([name])=>name===goal)?goal:'optimize');
 card.append(tabs,body);
 if(mode==='shared'&&typeof id==='string'&&/^[a-f0-9]{32}$/.test(id))card.append(node('div',{class:'workbench-actions'},[node('a',{class:'button ghost',href:`/api/snapshots/${id}`,download:`xsnapshot-${id}.json`},['Download snapshot JSON']),node('a',{class:'text-link',href:`/api/snapshots/${id}`,target:'_blank',rel:'noopener noreferrer'},['Open raw JSON'])]));
 if(mode==='sample')card.append(node('a',{class:'text-link',href:'/fixtures/sample-snapshot.json',download:'sample-snapshot.json'},['Download synthetic sample JSON']));
 return card;
}
function overview(data,profile) {
 const pane=node('div',{},[node('h3',{},['A record you can act on']),facts([['CPU',profile.cpu],['GPU',profile.gpu],['RAM',gib(profile.ramGiB)],['VRAM',gib(profile.vramGiB)],['OS',profile.os]])]);
 for(const check of snapshotChecks(data))pane.append(node('article',{class:'insight'},[node('h4',{},[check.title]),node('p',{},[check.detail])]));
 pane.append(note('These are transparent checks on recorded fields, not a live diagnosis or a performance score.'));
 return pane;
}
function models(profile,key) {
 const model=selectInput(`${key}-model`,MODEL_REFERENCES.map(item=>[item.id,item.name]));model.value='qwen3-4b';
 const bits=selectInput(`${key}-bits`,[['4','4-bit'],['8','8-bit'],['16','16-bit']]);
 const budget=numberInput(`${key}-budget`,profile.vramGiB??profile.ramGiB??'',0,4096,'any');
 const overhead=numberInput(`${key}-overhead`,2,0,1024,'any');overhead.required=true;
 const context=selectInput(`${key}-context`,[1024,4096,8192,16384,32768].map(n=>[n,n.toLocaleString('en-US')+' tokens']));context.value='4096';
 const sequences=numberInput(`${key}-sequences`,1,1,16,1);sequences.required=true;
 const cacheBits=selectInput(`${key}-cache-bits`,[['16','16-bit cache'],['8','8-bit cache'],['32','32-bit cache']]);
 const result=node('div',{class:'calculation-result',role:'status','aria-live':'polite'}),comparison=node('div',{class:'model-comparison'});
 const pane=node('div',{},[node('h3',{},['Find a memory budget that makes sense']),node('p',{},['Compare six documented model sizes. See how longer context and concurrent conversations change memory, before you download anything.']),
  node('div',{class:'tool-fields'},[field('Model reference',model),field('Weight precision',bits),field('Memory budget (GiB)',budget),field('Runtime / system reserve (GiB)',overhead),field('Context per conversation',context),field('Concurrent conversations',sequences),field('KV cache precision',cacheBits)]),
  note(`Budget starts from ${profile.vramGiB!==null?'recorded GPU VRAM':profile.ramGiB!==null?'recorded total system RAM':'no recorded value'}. Use free memory on one device, not RAM plus VRAM. The 2 GiB reserve is an editable assumption, not a measured requirement.`),result,
  node('h4',{},['Compare at the same settings']),node('p',{class:'muted'},['A memory comparison, not a quality ranking or a promise of compatibility. Each row includes its own model architecture.']),comparison,
  node('details',{class:'methodology'},[node('summary',{},['How this estimate works']),node('p',{},['Idealized weights = parameters × bits ÷ 8. Full-attention KV cache = 2 × layers × KV heads × head dimension × tokens × conversations × bytes per value. The cache uses the official Qwen3 configurations. Context includes prompt and output, up to 32,768 tokens here.']),node('p',{},['Real quantization includes metadata and mixed precision. Runtime allocations, padding and offload change memory use. An 8-bit cache is an assumption; your runtime must support it. These formulas do not predict tokens per second or model quality.']),node('p',{},[external('Cache explanation','https://huggingface.co/docs/transformers/cache_explanation'),' · ',external('Weight memory estimation','https://huggingface.co/docs/accelerate/usage_guides/model_size_estimator')])]),
  node('article',{class:'insight'},[node('h4',{},['Before you run a model']),node('ol',{},[node('li',{},['Check your exact GPU, OS and driver against the runtime support list.']),node('li',{},['Choose a trusted model file and quantization. Check its real file size and license.']),node('li',{},['Start with one conversation and short context. Measure memory and speed locally.'])]),node('p',{},[external('Ollama GPU / driver requirements','https://docs.ollama.com/gpu'),` · References checked ${REFERENCE_DATE}. This is a reference family, not a live catalog of the newest models.`])]),
 ]);
 const checks=[
  [budget,value=>value===''||(Number.isFinite(Number(value))&&Number(value)>0&&Number(value)<=4096),'Enter a memory budget above 0 and at most 4,096 GiB, or leave it blank if unknown.'],
  [overhead,value=>value!==''&&Number.isFinite(Number(value))&&Number(value)>=0&&Number(value)<=1024,'Enter a runtime reserve between 0 and 1,024 GiB.'],
  [sequences,value=>value!==''&&Number.isInteger(Number(value))&&Number(value)>=1&&Number(value)<=16,'Enter a whole number of concurrent conversations from 1 to 16.'],
 ].map(([input,valid,message])=>{
  const error=node('p',{class:'field-error',id:input.id+'-error',hidden:''},[message]);input.parentElement.append(error);
  return {input,valid,error};
 });
 const update=()=>{
  let invalid=false;
  for(const {input,valid,error} of checks){
   const ok=valid(input.value);input.setAttribute('aria-invalid',String(!ok));error.hidden=ok;
   if(ok)input.removeAttribute('aria-describedby');else{input.setAttribute('aria-describedby',error.id);invalid=true;}
  }
  if(invalid){result.replaceChildren(note('Check the highlighted memory assumptions.'));comparison.replaceChildren(note('Correct the assumptions to compare models.'));return;}
  try{
   const values=compareModels({bits:Number(bits.value),budgetGiB:budget.value===''?null:Number(budget.value),overheadGiB:overhead.value===''?NaN:Number(overhead.value),contextTokens:Number(context.value),sequences:Number(sequences.value),cacheBits:Number(cacheBits.value)});
   const selected=values.find(item=>item.id===model.value);
   result.replaceChildren(node('p',{class:'estimate-state'},[selected.status==='unknown'?'Memory budget needed':selected.status==='over-budget'?'Over the chosen memory budget':'Within the chosen assumptions']),facts([['Idealized weight size',gib(selected.weightsGiB)],['Calculated KV cache',gib(selected.kvGiB)],['Total with reserve',gib(selected.totalGiB)],['Remaining budget',gib(selected.headroomGiB)]]),node('p',{},[`${selected.parameters} billion parameters · ${selected.layers} layers. `,external('Model card',selected.source),' · ',external('Architecture',selected.configSource)]));
   const max=Math.max(...values.map(item=>item.totalGiB),Number(budget.value)||0);
   const budgetGiB=budget.value===''?null:Number(budget.value);
   comparison.replaceChildren(...values.map(item=>node('article',{class:'model-row'},[
    node('div',{class:'model-row-heading'},[external(item.name,item.source),node('strong',{},[gib(item.totalGiB)])]),
    memoryBar(item,max,budgetGiB),
    node('p',{class:item.status==='over-budget'?'muted over-budget':'muted'},[item.status==='unknown'?'Enter a budget to compare':item.status==='over-budget'?`${gib(-item.headroomGiB)} over budget`:`${gib(item.headroomGiB)} remaining under these assumptions`]),
   ])));
  }catch(error){result.replaceChildren(note(error.message));comparison.replaceChildren(note('Correct the assumptions to compare models.'));}
 };
 for(const input of [model,bits,budget,overhead,context,sequences,cacheBits])input.addEventListener('input',update);update();pane.append(createGGUFInspector(key),createModelBenchmarkInspector(key));return pane;
}
function gaming(profile,key) {
 const select=selectInput(`${key}-game`,GAME_REFERENCES.map(game=>[game.id,`${game.name} · ${game.tier}`]));
 const reference=node('div',{class:'game-reference'}),benchmark=node('div',{class:'benchmark-result',role:'status','aria-live':'polite'});
 const gameLabel=node('input',{id:`${key}-benchmark-label`,type:'text',maxlength:'200',placeholder:'Game, version, resolution, preset, RT and upscaling'});
 const upload=node('input',{id:`${key}-benchmark`,type:'file',accept:'.csv,text/csv'}),errorId=`${key}-benchmark-error`,sample=node('button',{type:'button',class:'ghost'},['Try synthetic frame-time sample']);
 const baselineButton=node('button',{type:'button',class:'ghost'},['Use current run as baseline']);
 const clearRuns=node('button',{type:'button',class:'ghost'},['Clear benchmark runs']);
 const matching=node('input',{id:`${key}-benchmark-match`,type:'checkbox','aria-describedby':`${key}-benchmark-method`});
 const compareResult=node('div',{class:'benchmark-comparison',role:'status','aria-live':'polite'});
 const baselineSummary=node('p',{class:'tool-note'});
 const downloadComparison=node('button',{type:'button',class:'ghost'},['Download benchmark comparison']);
 const pane=node('div',{},[node('h3',{},['Check requirements. Measure actual frames.']),field('Published game profile',select),reference,
  note('Memory capacity checks do not rank CPUs or GPUs, verify driver support, or predict your FPS. These are two games with sourced profiles, not a complete or live game catalog.'),
  node('p',{},[external('Linux / Proton and anti-cheat support','https://partner.steamgames.com/doc/steamhardware/proton?l=english'),' is a separate check from hardware capability.']),
  node('h4',{},['Analyze a local benchmark CSV']),node('p',{},['Import a frametime_ms column or a PresentMon CSV containing MsBetweenPresents. Use 100–200,000 intervals, at most 5 MiB. One application process and swap chain per run. Nothing is uploaded.']),
  field('Benchmark context (kept in this tab)',gameLabel),field('Choose frame-time CSV',upload),sample,benchmark,
  node('section',{class:'benchmark-compare-tools','aria-labelledby':`${key}-benchmark-compare-title`},[
   node('h4',{id:`${key}-benchmark-compare-title`},['Did the change help? Compare two runs.']),
   node('p',{},['Name your imported run above, keep it as a baseline, then import the next run. A baseline stays only in this tab; synthetic examples cannot be used.']),
   node('div',{class:'workbench-actions'},[baselineButton,clearRuns]),baselineSummary,
   node('label',{class:'benchmark-confirm',for:matching.id},[matching,node('span',{},['Same benchmark scene and settings; only the intended change differs.'])]),
   node('p',{class:'muted',id:`${key}-benchmark-method`},['Match the game/version, capture tool and options, test route, duration, resolution, preset, ray tracing, upscaling/frame generation, frame cap, V-sync, OS/runtime and power conditions, except the change being tested. Repeat runs to check normal variation.']),
   compareResult,downloadComparison,
  ]),
  note('Average FPS = frames ÷ measured duration. 1% low = 1000 ÷ mean of the slowest 1% of frame times (rounded up). Other tools may use a different definition. Results describe the imported run only; they are not forecasts.'),
 ]);
 const updateReference=()=>{const game=GAME_REFERENCES.find(item=>item.id===select.value);reference.replaceChildren(node('h4',{},[`${game.name} · ${game.tier}`]),facts([['Publisher target',game.fps?`${game.fps} FPS on its reference configuration — not your FPS`:'No FPS target provided'],['Test target',game.settings],['Reference CPU',game.cpu],['Reference GPU',game.gpu],['OS / storage',`${game.os}; ${game.storageGB} GB free space`]]),...gameMemoryChecks(profile,game).map(check=>node('p',{class:'memory-check'},[`${check.label}: ${gib(check.actualGiB)} recorded; ${check.requiredGB===null?'no universal capacity threshold listed':`${check.requiredGB} GB publisher threshold`}. ${check.status==='capacity-met'?'Capacity threshold met.':check.status==='below-capacity'?'Below capacity threshold.':'Needs verification.'}`])),node('p',{},[external('Publisher source',game.source),` · checked ${REFERENCE_DATE}. FPS for this rig is not estimated.`]));};
 select.addEventListener('change',updateReference);updateReference();
 let generation=0;
 let currentRun=null,baseline=null,comparisonReport=null,reading=false;
 const updateComparison=()=>{
  baselineButton.disabled=!currentRun||currentRun.synthetic||!gameLabel.value.trim();
  clearRuns.disabled=!reading&&!currentRun&&!baseline;
  baselineSummary.textContent=baseline?'Baseline: '+baseline.context:'No baseline kept. Import and name a measured run to enable the baseline button.';
  const state=compareBenchmarkRuns(baseline,currentRun?{...currentRun,context:gameLabel.value}:null,{conditionsConfirmed:matching.checked});
  matching.disabled=!baseline||!currentRun||currentRun.synthetic||baseline.stats.metric!==currentRun.stats.metric||!gameLabel.value.trim();
  comparisonReport=state.status==='compared'?state:null;downloadComparison.disabled=!comparisonReport;
  const messages={
   'missing-run':baseline?'Baseline kept. Import the next measured run, name its settings, then confirm comparable conditions.':'Your baseline and next run will be compared here.',
   'invalid-run':'These run statistics cannot be compared safely.',
   'synthetic-run':'Synthetic demonstration data cannot be compared with measured runs.',
   'different-metrics':'Different measurements: application present rate cannot be compared with frame-duration FPS. Use the same capture metric for both runs.',
   'missing-context':'Enter the game, settings and intended change for the current run before comparing.',
   'needs-confirmation':'Review both run descriptions and confirm comparable test conditions to show the differences.',
  };
  if(!comparisonReport){compareResult.replaceChildren(note(messages[state.status]));return;}
  const unit=state.before.metric==='application-presents'?'Hz':'FPS';
  const labels={averageFps:'Average '+(unit==='Hz'?'present rate (Hz)':'FPS'),onePercentLow:'1% low '+(unit==='Hz'?'present rate (Hz)':'FPS'),p99FrameMs:'99th-percentile interval (ms)'};
  const signed=value=>(value>0?'+':'')+value.toFixed(1);
  compareResult.replaceChildren(node('h4',{},['Observed differences, not a prediction']),facts([['Baseline context',state.before.context],['Current context',state.after.context],['Baseline intervals / duration',state.before.frames+' / '+state.before.durationSeconds.toFixed(2)+' seconds'],['Current intervals / duration',state.after.frames+' / '+state.after.durationSeconds.toFixed(2)+' seconds']]),
   ...state.metrics.map(row=>node('article',{class:'benchmark-delta'},[node('h4',{},[labels[row.key]]),facts([['Baseline',row.before.toFixed(2)],['Current',row.after.toFixed(2)],['Current − baseline',signed(row.difference)+' ('+signed(row.percentChange)+'%)']])])),
   note('These differences describe two supplied files. They do not prove that a change caused an improvement, measure run-to-run variance, or predict another game. '+(unit==='Hz'?'Present rates still do not measure displayed FPS.':'A lower interval or higher rate is not by itself a playability verdict.')));
 };
 const renderRun=()=>{
  updateComparison();
  if(!currentRun)return;
  const {stats,synthetic}=currentRun,presents=stats.metric==='application-presents';
  const label=gameLabel.value||'No game/settings context entered';
  const download=node('button',{type:'button',class:'ghost'},['Download run report']);
  download.addEventListener('click',()=>{
   const report={schema:'xsnapshot/benchmark-report/v1',synthetic,context:gameLabel.value,analysis:stats,meaning:presents?'Application Present() intervals, not displayed frames or generated-frame FPS':'User-supplied frame durations; not independently verified',onePercentLowDefinition:'1000 / mean of slowest ceil(N * 0.01) intervals',privacy:'Analyzed locally; this report excludes CSV rows and process identifiers'};
   const url=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)+'\n'],{type:'application/json'}));node('a',{href:url,download:'xsnapshot-benchmark-report.json'}).click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  });
  benchmark.replaceChildren(node('h4',{},[synthetic?'Synthetic demonstration — not a game result':'Imported run — source supplied by you']),node('p',{},[label]),
   presents?note('PresentMon: application present rate, not displayed FPS. Dropped presents may be included; this does not measure frame generation or confirm visible smoothness.'):note('Frame-duration statistics describe this file only, not future FPS.'),
   facts([[presents?'Average present rate (Hz)':'Average FPS',stats.averageFps.toFixed(1)],[presents?'1% low present rate (Hz)':'1% low FPS',stats.onePercentLow.toFixed(1)],['Frames',String(stats.frames)],['Measured duration',`${stats.durationSeconds.toFixed(2)} seconds`],['Median interval',`${stats.medianFrameMs.toFixed(2)} ms`],['99th-percentile interval',`${stats.p99FrameMs.toFixed(2)} ms`],['Slowest frame',`${stats.maxFrameMs.toFixed(2)} ms`]]),
   node('h4',{},['Where the frame time went']),node('p',{class:'muted'},['Interval counts, not a forecast. Longer intervals can indicate stutter, loading or a pause.']),
   node('div',{class:'frame-distribution'},stats.distribution.map(bin=>node('div',{class:'frame-bin'},[node('span',{},[bin.label]),node('progress',{max:stats.frames,value:bin.count,'aria-label':`${bin.label}: ${bin.count} intervals`}),node('span',{},[`${(100*bin.count/stats.frames).toFixed(1)}%`])]))),
   node('p',{class:'muted'},[`Format: ${stats.format}.${stats.skipped?' One initial zero interval was excluded.':''}`]),download,
   node('p',{},[external('PresentMon metric definitions','https://github.com/GameTechDev/PresentMon/blob/main/README-ConsoleApplication.md#csv-columns')]));
 };
 gameLabel.addEventListener('input',()=>{matching.checked=false;renderRun();});
 const show=(text,synthetic)=>{reading=false;matching.checked=false;currentRun={stats:parseFrameTimes(text),synthetic};renderRun();};

 upload.addEventListener('change',async()=>{const turn=++generation,file=upload.files?.[0];upload.value='';if(!file)return;upload.removeAttribute('aria-invalid');upload.removeAttribute('aria-describedby');reading=true;currentRun=null;matching.checked=false;benchmark.replaceChildren(note('Reading benchmark locally…'));updateComparison();try{if(file.size>MAX_BENCHMARK_BYTES)throw Error('Benchmark CSV is limited to 5 MiB.');const text=await file.text();if(turn!==generation)return;show(text,false);}catch(error){if(turn===generation){reading=false;currentRun=null;upload.setAttribute('aria-invalid','true');upload.setAttribute('aria-describedby',errorId);benchmark.replaceChildren(fieldError(error.message,errorId));updateComparison();}}});
 sample.addEventListener('click',()=>{generation++;upload.removeAttribute('aria-invalid');upload.removeAttribute('aria-describedby');show('frametime_ms\n'+Array(100).fill('16.6666666667').join('\n'),true);});
 baselineButton.addEventListener('click',()=>{if(!currentRun||currentRun.synthetic||!gameLabel.value.trim())return;generation++;baseline={stats:structuredClone(currentRun.stats),synthetic:false,context:gameLabel.value.trim()};currentRun=null;gameLabel.value='';matching.checked=false;benchmark.replaceChildren();updateComparison();upload.focus();});
 clearRuns.addEventListener('click',()=>{generation++;reading=false;currentRun=null;baseline=null;gameLabel.value='';matching.checked=false;upload.removeAttribute('aria-invalid');upload.removeAttribute('aria-describedby');benchmark.replaceChildren();updateComparison();upload.focus();});
 matching.addEventListener('change',updateComparison);
 downloadComparison.addEventListener('click',()=>{if(!comparisonReport)return;const url=URL.createObjectURL(new Blob([JSON.stringify(comparisonReport,null,2)+'\n'],{type:'application/json'}));node('a',{href:url,download:'xsnapshot-benchmark-comparison.json'}).click();setTimeout(()=>URL.revokeObjectURL(url),1000);});
 updateComparison();return pane;
}

function comparison(data,key) {
 const upload=node('input',{id:`${key}-compare-file`,type:'file',accept:'.json,application/json'});
 const direction=selectInput(`${key}-compare-direction`,[['baseline','File → this snapshot'],['reverse','This snapshot → file']]);
 const inventory=selectInput(`${key}-compare-inventory`,[['all','All packages'],['explicit','Explicit packages'],['foreign','Foreign packages']]);
 const search=node('input',{id:`${key}-compare-search`,type:'search',placeholder:'Package, config path or field'});
 const clear=node('button',{type:'button',class:'ghost'},['Clear comparison']);
 const summary=node('div',{class:'comparison-summary',role:'status','aria-live':'polite'}),results=node('div',{class:'comparison-results'}),count=node('p',{class:'comparison-count',id:`${key}-compare-count`,role:'status','aria-live':'polite'}),errorId=`${key}-compare-file-error`;
 let selected=null,generation=0,limit=50,report=null;
 const pane=node('div',{},[node('h3',{},['See what changed between captures']),node('p',{},['Compare a previous snapshot with this one after an upgrade, a hardware change or a rebuild. The selected JSON stays in this tab.']),
  node('div',{class:'tool-fields'},[field('Choose comparison snapshot JSON',upload),field('Comparison direction',direction),field('Package inventory',inventory)]),clear,summary,
  field('Filter recorded changes',search),count,results,
  note('Compare captures from the same machine and collection scope. A missing index entry does not prove a file was deleted from disk. Config changes compare redacted file fingerprints, not file bodies. No change is applied and no comparison file is uploaded.'),
 ]);
 const empty=()=>{report=null;upload.removeAttribute('aria-invalid');upload.removeAttribute('aria-describedby');summary.replaceChildren(note('Choose another snapshot JSON, up to 8 MiB. This comparison cannot verify its artifact files or prove who captured it.'));results.replaceChildren();count.textContent='';search.disabled=true;clear.disabled=true;};
 const renderRows=()=>{
  if(!report)return;
  const query=search.value.toLowerCase(),rows=report.rows.filter(row=>(row.name+' '+row.kind+' '+row.status).toLowerCase().includes(query));
  const visible=rows.slice(0,limit);
  const labels={added:'New in index',removed:'No longer in index',changed:'Changed', 'not-comparable':'Missing comparable metadata'};
  count.textContent=`Showing ${visible.length} of ${rows.length} matching recorded changes.`;
  results.replaceChildren(...visible.map(row=>node('article',{class:'comparison-row'},[node('div',{class:'comparison-heading'},[node('span',{class:'eyebrow'},[row.kind]),node('strong',{},[labels[row.status]])]),node('h4',{},[row.name]),facts([['Before',row.before],['After',row.after]])])));
  if(rows.length>visible.length){const more=node('button',{type:'button',class:'ghost'},['Show 50 more changes']);more.addEventListener('click',()=>{const next=visible.length;limit+=50;renderRows();const first=results.querySelectorAll('.comparison-row')[next];if(first){first.tabIndex=-1;first.focus();}});results.append(more);}
  if(!rows.length)results.append(note(query?'No changes match this filter.':'No differences found in the comparable recorded fields and indexes. Missing data is not proof that the setup is unchanged.'));
 };
 const update=()=>{
  if(!selected){empty();return;}
  const before=direction.value==='baseline'?selected.data:data,after=direction.value==='baseline'?data:selected.data;
  report=compareSnapshots(before,after,{packageKind:inventory.value});search.disabled=false;clear.disabled=false;limit=50;
  const download=node('button',{type:'button',class:'ghost'},['Download comparison report']);
  download.addEventListener('click',()=>{const url=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)+'\n'],{type:'application/json'}));node('a',{href:url,download:'xsnapshot-comparison.json'}).click();setTimeout(()=>URL.revokeObjectURL(url),1000);});
  summary.replaceChildren(facts([['Before capture',report.beforeDate],['After capture',report.afterDate],['System fields changed',String(report.system.filter(row=>row.status==='changed').length)],['Package index differences',report.packages.available?String(report.packages.rows.length):'Not comparable'],['Config index differences',report.configs.available?String(report.configs.rows.length):'Not comparable']]),
   ...(report.reversedDates?[note('The before capture has a later timestamp. Check your chosen direction and the machine clocks.')]:[]),
   ...(!report.packages.available?[note('Package comparison unavailable: an inventory is missing, malformed, duplicated or over its 20,000-entry limit.')]:[]),
   ...(!report.configs.available?[note('Config comparison unavailable: an index is malformed, duplicated or over its 4,096-entry limit.')]:[]),
   note(`${report.system.filter(row=>row.status==='not-comparable').length} system fields and ${report.packages.unknown} shared package entries and ${report.configs.unknown} shared config entries lack comparable values. Missing or unsupported data is not counted as a confirmed change.`),
   ...(selected.privacyFindings?[note('The selected JSON contains privacy findings. It remains local; review the original file before sharing it elsewhere.')]:[]),download);
  renderRows();
 };
 upload.addEventListener('change',async()=>{
  const turn=++generation,file=upload.files?.[0];upload.value='';if(!file)return;
  upload.removeAttribute('aria-invalid');upload.removeAttribute('aria-describedby');selected=null;report=null;results.replaceChildren();count.textContent='';search.disabled=true;clear.disabled=false;summary.replaceChildren(note('Reading comparison locally…'));
  try{if(file.size>MAX_COMPARISON_BYTES)throw Error('Comparison JSON is limited to 8 MiB.');const text=await file.text();if(turn!==generation)return;selected=parseComparisonText(text);update();}
  catch(error){if(turn===generation){selected=null;report=null;upload.setAttribute('aria-invalid','true');upload.setAttribute('aria-describedby',errorId);summary.replaceChildren(fieldError(error.message,errorId));}}
 });
 direction.addEventListener('change',update);inventory.addEventListener('change',update);
 search.addEventListener('input',()=>{limit=50;renderRows();});
 clear.addEventListener('click',()=>{generation++;selected=null;search.value='';empty();upload.focus();});
 empty();return pane;
}

function troubleshoot(data,key) {
 const choices={boot:['Check the recorded boot loader, disk layout and kernel before changing boot entries.','Verify a recovery medium and a backup are available.','Compare the current boot error with this capture; never rewrite disks from inventory text.'],display:['Compare the recorded GPU, driver and desktop session with the current machine.','Reproduce the issue with one display/settings change at a time.','Record a known-good driver/kernel combination before upgrades.'],network:['Compare interface names, DNS and firewall state with the current machine.','Check physical/Wi-Fi connectivity and whether the problem affects one app or all traffic.','The snapshot intentionally redacts addresses; verify current network values locally.'],packages:['Use the package list as a historical reference, not a lockfile guaranteed to reinstall.','Check current package repositories and the package manager’s own logs.','Change one package group at a time and preserve a recovery path.']};
 const input=selectInput(`${key}-symptom`,[['boot','Boot / startup'],['display','Display / graphics'],['network','Network'],['packages','Packages / updates']]);const result=node('ol');
 const update=()=>result.replaceChildren(...choices[input.value].map(text=>node('li',{},[text])));input.addEventListener('change',update);update();
 return node('div',{},[node('h3',{},['A safe starting checklist']),field('Problem area',input),result,note(`Recorded kernel: ${typeof data?.host?.kernel==='string'?data.host.kernel:'not recorded'}. These are preparation steps, not a diagnosis. No command is executed by this website.`)]);
}
function rebuild(data,key) {
 const plan=rebuildPlan(data),area=node('textarea',{class:'rebuild-plan',id:`${key}-plan`,readonly:'',rows:'14',spellcheck:'false'});area.value=plan;
 const copy=node('button',{type:'button'},['Copy rebuild checklist']),download=node('button',{type:'button',class:'ghost'},['Download rebuild checklist']),status=node('p',{class:'status',role:'status'});
 copy.addEventListener('click',async()=>{try{await navigator.clipboard.writeText(plan);status.textContent='Checklist copied. Review it before making changes.';}catch{area.focus();area.select();status.textContent='Clipboard unavailable. Select and copy the checklist manually.';}});
 download.addEventListener('click',()=>{const url=URL.createObjectURL(new Blob([plan],{type:'text/plain;charset=utf-8'}));const link=node('a',{href:url,download:'xsnapshot-rebuild-checklist.txt'});link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);status.textContent='Checklist prepared for download.';});
 return node('div',{},[node('h3',{},['Build a plan from the actual inventory']),note('Your package list and config index are included below. File bodies, user data and secrets must come from a separately verified backup. Nothing here is an executable script.'),field('Rebuild checklist',area),node('div',{class:'workbench-actions'},[copy,download]),status]);
}
function numberInput(id,value,min,max,step){const input=node('input',{id,type:'number',min,max,step});input.value=String(value);return input;}
function selectInput(id,items){return node('select',{id},items.map(([value,label])=>node('option',{value},[label])));}
function field(label,input){return node('div',{class:'tool-field'},[node('label',{for:input.id},[label]),input]);}
function facts(rows){return node('dl',{class:'tool-facts'},rows.map(([label,value])=>node('div',{},[node('dt',{},[label]),node('dd',{},[value])])));}
function note(text){return node('p',{class:'tool-note'},[text]);}
function fieldError(text,id){return node('p',{class:'field-error',id},[text]);}
function gib(value){return Number.isFinite(value)?`${value.toFixed(2)} GiB`:'Not recorded';}
function external(label,href){return node('a',{href,target:'_blank',rel:'noopener noreferrer'},[label]);}
// Memory bar: the part within the budget in ink, any excess in danger, a 1px budget mark.
// Geometry is SVG attributes (no inline styles); the label carries the same facts as text.
function memoryBar(item,max,budgetGiB){
 const ns='http://www.w3.org/2000/svg',scale=value=>max>0?Math.max(0,Math.min(100,100*value/max)):0;
 const svg=document.createElementNS(ns,'svg'),shape=(tag,attrs)=>{const element=document.createElementNS(ns,tag);for(const [key,value]of Object.entries(attrs))element.setAttribute(key,String(value));svg.append(element);};
 const known=budgetGiB!==null&&Number.isFinite(budgetGiB),over=known&&item.totalGiB>budgetGiB;
 for(const [key,value]of Object.entries({class:'memory-bar',viewBox:'0 0 100 10',preserveAspectRatio:'none',role:'img','aria-label':`${item.name}: ${gib(item.totalGiB)} estimated total${over?', over the memory budget':''}`}))svg.setAttribute(key,value);
 shape('rect',{class:'memory-track',x:0,y:3,width:100,height:4});
 shape('rect',{class:'memory-fill',x:0,y:3,width:scale(known?Math.min(item.totalGiB,budgetGiB):item.totalGiB),height:4});
 if(over)shape('rect',{class:'memory-over',x:scale(budgetGiB),y:3,width:scale(item.totalGiB)-scale(budgetGiB),height:4});
 if(known)shape('line',{class:'memory-budget',x1:scale(budgetGiB),x2:scale(budgetGiB),y1:0,y2:10,'vector-effect':'non-scaling-stroke'});
 return svg;
}
function node(tag,attrs={},children=[]){const element=document.createElement(tag);for(const [key,value]of Object.entries(attrs))element.setAttribute(key,String(value));for(const child of children)element.append(child instanceof Node?child:document.createTextNode(String(child)));return element;}

