/** Local arithmetic only. A comparison cannot establish causality or repeatability. */
const FIELDS=['frames','durationSeconds','averageFps','onePercentLow','medianFrameMs','p99FrameMs','maxFrameMs'];
function summary(run) {
 const stats=run?.stats;
 if(!stats||!['frame-duration','application-presents'].includes(stats.metric)||!FIELDS.every(key=>Number.isFinite(stats[key])&&stats[key]>0)||!Number.isInteger(stats.frames)||stats.frames<100||stats.frames>200000)return null;
 return {context:typeof run.context==='string'?run.context.trim().slice(0,200):'',synthetic:run.synthetic!==false,metric:stats.metric,...Object.fromEntries(FIELDS.map(key=>[key,stats[key]]))};
}
export function compareBenchmarkRuns(baseline,current,{conditionsConfirmed=false}={}) {
 if(!baseline||!current)return {status:'missing-run'};
 const before=summary(baseline),after=summary(current);
 if(!before||!after)return {status:'invalid-run'};
 if(before.synthetic||after.synthetic)return {status:'synthetic-run'};
 if(before.metric!==after.metric)return {status:'different-metrics'};
 if(!before.context||!after.context)return {status:'missing-context'};
 if(conditionsConfirmed!==true)return {status:'needs-confirmation'};
 const metrics=['averageFps','onePercentLow','p99FrameMs'].map(key=>({key,before:before[key],after:after[key],difference:after[key]-before[key],percentChange:(after[key]/before[key]-1)*100}));
 if(metrics.some(row=>!Number.isFinite(row.percentChange)))return {status:'invalid-run'};
 return {schema:'xsnapshot/benchmark-comparison/v1',status:'compared',conditionsConfirmedByUser:true,before,after,metrics,
  onePercentLowDefinition:'1000 / mean of slowest ceil(N * 0.01) intervals',
  limitation:'Describes these two supplied runs only. No causal conclusion, statistical significance, future FPS or displayed-frame guarantee.',
  privacy:'Local analysis. Includes entered context and aggregate values, not CSV rows, filenames or process identifiers.'};
}
