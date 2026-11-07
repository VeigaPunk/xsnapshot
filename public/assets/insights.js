/** Deterministic local analysis. No model calls, telemetry, or remote data lookup. */
export const REFERENCE_DATE='2026-11-07';
export const MODEL_REFERENCES=[
 {id:'qwen3-4b',name:'Qwen3-4B',parameters:4,source:'https://huggingface.co/Qwen/Qwen3-4B'},
 {id:'qwen3-8b',name:'Qwen3-8B',parameters:8.2,source:'https://huggingface.co/Qwen/Qwen3-8B'},
];
export const GAME_REFERENCES=[
 {id:'cs2',name:'Counter-Strike 2',tier:'Published minimum',ramGB:8,vramGB:null,storageGB:85,cpu:'4 hardware threads; Intel Core i5-750 or higher',gpu:'Windows: DirectX 11 / Shader Model 5.0, 1 GB+; Linux: AMD GCN+ or NVIDIA Kepler+ with Vulkan drivers',os:'Windows 10; Ubuntu 20.04 / SteamOS + Linux listed',fps:null,settings:'No publisher FPS target given',source:'https://store.steampowered.com/app/730/CounterStrike_2/'},
 {id:'cp2077-low',name:'Cyberpunk 2077',tier:'Update 2.0+ minimum',ramGB:12,vramGB:6,storageGB:70,cpu:'Core i7-6700 or Ryzen 5 1600',gpu:'GeForce GTX 1060 6GB, Radeon RX 580 8GB or Arc A380',os:'64-bit Windows 10; DirectX 12; SSD required',fps:30,settings:'1080p, Low, no ray tracing',source:'https://support.cdprojektred.com/en/cyberpunk/pc/sp-technical/issue/1556/cyberpunk-2077-system-requirements'},
 {id:'cp2077-high',name:'Cyberpunk 2077',tier:'Update 2.0+ recommended',ramGB:16,vramGB:8,storageGB:70,cpu:'Core i7-12700 or Ryzen 7 7800X3D',gpu:'GeForce RTX 2060 Super, Radeon RX 5700 XT or Arc A770',os:'64-bit Windows 10; DirectX 12; SSD required',fps:60,settings:'1080p, High, no ray tracing',source:'https://support.cdprojektred.com/en/cyberpunk/pc/sp-technical/issue/1556/cyberpunk-2077-system-requirements'},
];
export function memoryGiB(value) {
 if(typeof value!=='string')return null;
 const match=/^\s*(\d+(?:\.\d+)?)\s*(GiB|MiB|KiB|GB|MB|KB|B)\s*$/i.exec(value);
 if(!match)return null;
 const factors={gib:1,mib:1/1024,kib:1/1024**2,gb:1e9/2**30,mb:1e6/2**30,kb:1e3/2**30,b:1/2**30};
 const result=Number(match[1])*factors[match[2].toLowerCase()];return Number.isFinite(result)&&result>0?result:null;
}
const text=value=>typeof value==='string'&&value.trim()?value.trim():'Not recorded';
export function hardwareProfile(data) {
 const memory=data?.hardware?.memory, gpu=data?.hardware?.gpu;
 const bytes=Number.isFinite(memory?.total_bytes)&&memory.total_bytes>0?memory.total_bytes:null;
 const available=Number.isFinite(memory?.available_bytes)&&memory.available_bytes>=0&&bytes!==null&&memory.available_bytes<=bytes?memory.available_bytes:null;
 return {cpu:text(data?.hardware?.cpu?.model),gpu:text(gpu?.name),os:text(data?.os?.pretty_name||data?.host?.os),ramGiB:bytes===null?memoryGiB(memory?.total_human):bytes/2**30,availableGiB:available===null?null:available/2**30,vramGiB:memoryGiB(gpu?.vram)};
}
export function estimateModel({parameters,bits=4,budgetGiB,overheadGiB=2,kvGiB=1}) {
 if(!Number.isFinite(parameters)||parameters<=0||parameters>10000||![2,4,8,16,32].includes(bits)||!Number.isFinite(overheadGiB)||overheadGiB<0||overheadGiB>1024||!Number.isFinite(kvGiB)||kvGiB<0||kvGiB>1024)throw Error('Enter valid model size and memory assumptions.');
 const weightsGiB=parameters*1e9*bits/8/2**30,totalGiB=weightsGiB+overheadGiB+kvGiB;
 if(budgetGiB!==null&&budgetGiB!==undefined&&(!Number.isFinite(budgetGiB)||budgetGiB<=0||budgetGiB>4096))throw Error('Enter a memory budget above 0 and no more than 4096 GiB.');
 const known=Number.isFinite(budgetGiB)&&budgetGiB>0;
 return {weightsGiB,totalGiB,headroomGiB:known?budgetGiB-totalGiB:null,status:!known?'unknown':totalGiB<=budgetGiB?'within-assumptions':'over-budget'};
}
export function gameMemoryChecks(profile,reference) {
 // Publishers use GB labels; compare bytes, without inventing a CPU/GPU ranking.
 return [['RAM',profile.ramGiB,reference.ramGB],['VRAM',profile.vramGiB,reference.vramGB]].map(([label,actualGiB,requiredGB])=>({label,actualGiB,requiredGB,status:requiredGB==null||actualGiB==null?'unknown':actualGiB*2**30>=requiredGB*1e9?'capacity-met':'below-capacity'}));
}
export function snapshotChecks(data,now=Date.now()) {
 const profile=hardwareProfile(data),checks=[];const captured=Date.parse(data?.captured_at);
 if(Number.isFinite(captured)) {const days=Math.floor((now-captured)/86400000);checks.push({title:days>30?'Refresh before a big decision':'Use the capture date',detail:days>=0?`This capture is ${days} day${days===1?'':'s'} old. It is a record, not live telemetry.`:'The capture date is in the future; check the machine clock.'});}
 if(profile.availableGiB!==null&&profile.ramGiB!==null)checks.push({title:profile.availableGiB/profile.ramGiB<.1?'Check memory pressure':'Memory headroom at capture',detail:`${profile.availableGiB.toFixed(1)} of ${profile.ramGiB.toFixed(1)} GiB was available. Re-measure during your workload before buying RAM or changing services.`});
 if(profile.vramGiB===null)checks.push({title:'Verify GPU memory',detail:'VRAM is missing or cannot be parsed safely. Model estimates and gaming checks need a verified value.'});
 checks.push({title:'Change one thing at a time',detail:'Save another snapshot before driver, kernel or package changes. Keep a separate backup and record whether the change helped.'});
 return checks;
}
export function rebuildPlan(data) {
 const profile=hardwareProfile(data),packages=Array.isArray(data?.packages?.explicit)?data.packages.explicit:[],configs=Array.isArray(data?.config_index)?data.config_index:[];
 const clean=value=>typeof value==='string'?value.replace(/[\r\n\x00-\x1f]/g,' ').slice(0,1024):'';
 return `REBUILD CHECKLIST — xsnapshot\nCapture: ${clean(data?.captured_at)}\nOS: ${clean(profile.os)}\nCPU: ${clean(profile.cpu)}\nGPU: ${clean(profile.gpu)}\n\n[ ] Back up personal files and verify you can restore them.\n[ ] Preserve the full local snapshot folder and REPORT.md.\n[ ] Record disk layout, encryption/recovery needs and boot choices separately.\n[ ] Install the intended OS and verify network, graphics and storage.\n[ ] Review the explicit packages below against the current repositories.\n[ ] Restore reviewed config files selectively from your local backup.\n[ ] Verify services and hardware, then collect a fresh snapshot.\n\nEXPLICIT PACKAGE INVENTORY (${packages.length})\n${packages.map(clean).filter(Boolean).join('\n')||'Not recorded'}\n\nCONFIG FILE INDEX (${configs.length})\n${configs.map(item=>`${clean(item?.source)} → ${clean(item?.path)}`).join('\n')||'Not recorded'}\n\nThis is a plan, not an executable restore script. Snapshot JSON does not contain config file bodies, personal data backups or secrets. Never execute captured text as commands.\n`;
}
export const MAX_BENCHMARK_BYTES=5*1024*1024;
export function parseFrameTimes(text) {
 if(typeof text!=='string'||new TextEncoder().encode(text).byteLength>MAX_BENCHMARK_BYTES)throw Error('Benchmark CSV is limited to 5 MiB.');
 const lines=text.replace(/^\uFEFF/,'').trim().split(/\r?\n/);
 if(lines.shift()?.trim()!=='frametime_ms')throw Error('Use a one-column CSV with the header frametime_ms.');
 if(lines.length<100||lines.length>200000)throw Error('Supply 100 to 200,000 frame times for this local analysis.');
 const frames=lines.map(line=>/^\s*\d+(?:\.\d+)?\s*$/.test(line)?Number(line):NaN);
 if(frames.some(value=>!Number.isFinite(value)||value<=0||value>60000))throw Error('Every frame time must be a positive number of milliseconds, no more than 60,000.');
 const sum=frames.reduce((a,b)=>a+b,0),slow=frames.toSorted((a,b)=>b-a).slice(0,Math.max(1,Math.ceil(frames.length*.01)));
 return {frames:frames.length,durationSeconds:sum/1000,averageFps:1000*frames.length/sum,onePercentLow:1000/(slow.reduce((a,b)=>a+b,0)/slow.length),maxFrameMs:slow[0]};
}
