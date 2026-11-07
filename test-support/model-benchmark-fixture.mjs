// Synthetic timings and labels only. These are not measured hardware results.
export function benchmarkRow(overrides={}) {
 return {model_type:'Synthetic model Q4',n_prompt:0,n_gen:100,n_depth:0,samples_ns:[1000000000,2000000000],avg_ts:75,samples_ts:[100,50],n_batch:512,n_ubatch:128,n_threads:8,n_gpu_layers:-1,backends:'CPU',cpu_info:'Synthetic CPU',gpu_info:'Synthetic GPU',type_k:'f16',type_v:'f16',build_commit:'synthetic',test_time:'2026-11-07T00:00:00Z',model_filename:'/private/model.gguf',...overrides};
}
export function benchmarkFixture(){return [benchmarkRow({n_prompt:100,n_gen:0}),benchmarkRow(),benchmarkRow({n_prompt:50,n_gen:50})];}
