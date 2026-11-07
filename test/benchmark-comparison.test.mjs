import test from 'node:test';
import assert from 'node:assert/strict';
import { parseFrameTimes } from '../public/assets/insights.js';
import { compareBenchmarkRuns } from '../public/assets/benchmark-comparison.js';
const run=(ms=25,extra={})=>({stats:parseFrameTimes('frametime_ms\n'+Array(100).fill(ms).join('\n')),context:'Test game, 1080p Low, no RT, fixed route',synthetic:false,...extra});
const yes={conditionsConfirmed:true};
test('two run comparison requires explicit conditions and named runs',()=>{
 assert.equal(compareBenchmarkRuns(null,run()).status,'missing-run');
 assert.equal(compareBenchmarkRuns(run(),run()).status,'needs-confirmation');
 assert.equal(compareBenchmarkRuns(run(),run(),{conditionsConfirmed:'yes'}).status,'needs-confirmation');
 assert.equal(compareBenchmarkRuns(run(),run(20,{context:'  '}),yes).status,'missing-context');
});
test('comparison reports arithmetic in baseline to current direction without outcome claims',()=>{
 const report=compareBenchmarkRuns(run(),run(20),yes);
 assert.equal(report.status,'compared');assert.equal(report.schema,'xsnapshot/benchmark-comparison/v1');
 assert.deepEqual(report.metrics[0],{key:'averageFps',before:40,after:50,difference:10,percentChange:25});
 assert.ok(Math.abs(report.metrics[2].percentChange+20)<1e-10);
 const reverse=compareBenchmarkRuns(run(20),run(),yes);assert.equal(reverse.metrics[0].difference,-10);assert.ok(Math.abs(reverse.metrics[0].percentChange+20)<1e-10);
 assert.match(report.limitation,/No causal conclusion/);
});
test('zero difference is valid and unequal run lengths stay disclosed',()=>{
 const first=run(),second=run();second.stats=parseFrameTimes('frametime_ms\n'+Array(200).fill(25).join('\n'));
 const report=compareBenchmarkRuns(first,second,yes);assert.equal(report.metrics[0].difference,0);
 assert.equal(report.before.frames,100);assert.equal(report.after.frames,200);assert.equal(report.after.durationSeconds,5);
});
test('synthetic or unspecified origin never becomes a measured comparison',()=>{
 for(const synthetic of [true,undefined,'false'])assert.equal(compareBenchmarkRuns(run(25,{synthetic}),run(),yes).status,'synthetic-run');
});
test('application presents cannot be conflated with frame-duration FPS',()=>{
 const presents=run();presents.stats={...presents.stats,metric:'application-presents'};
 assert.equal(compareBenchmarkRuns(run(),presents,yes).status,'different-metrics');
 assert.equal(compareBenchmarkRuns(presents,presents,yes).before.metric,'application-presents');
});
test('invalid or non-finite run summaries fail closed',()=>{
 for(const value of [null,NaN,Infinity,0,-1]){
  const bad=run();bad.stats.averageFps=value;assert.equal(compareBenchmarkRuns(run(),bad,yes).status,'invalid-run');
 }
 const bad=run();bad.stats.frames=99;assert.equal(compareBenchmarkRuns(bad,run(),yes).status,'invalid-run');
});
test('comparison exports only allowed aggregate fields and bounded explicit context',()=>{
 const first=run(25,{context:'x'.repeat(220),filename:'private.csv',raw:'private row'});first.stats.process='private.exe';first.stats.rows=['secret'];
 const report=compareBenchmarkRuns(first,run(20),yes),serialized=JSON.stringify(report);
 assert.equal(report.before.context.length,200);assert.doesNotMatch(serialized,/private|secret/);assert.equal(report.before.synthetic,false);
});
