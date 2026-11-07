import test from 'node:test';
import assert from 'node:assert/strict';
import { inspectGGUF, readGGUFFile, MAX_GGUF_HEADER_BYTES } from '../public/assets/gguf.js';
import { makeGGUF, asArrayBuffer } from '../test-support/gguf-fixture.mjs';
const inspect=(entries,options)=>inspectGGUF(asArrayBuffer(makeGGUF(entries,options)));
const arch=['general.architecture',8,'qwen3'];
test('GGUF v2 and v3 inspect only declared fields and distinguish file size from memory',()=>{
 for(const version of [2,3]){
  const result=inspect(undefined,{version});assert.equal(result.version,version);assert.equal(result.architecture,'qwen3');assert.equal(result.contextTokens,32768);assert.equal(result.blocks,36);assert.equal(result.fileTypeCode,15);assert.equal(result.declaredTensors,24);
  assert.ok(result.metadataBytes<result.fileBytes);assert.ok(result.limits.some(x=>x.includes('not RAM or VRAM')));
 }
});
test('GGUF ignores unselected strings, URLs, templates and token arrays in exported result',()=>{
 const result=inspect([arch,['general.name',8,'<img src=x>\n\u202Etest'],['general.source.url',8,'https://example.test/private'],['tokenizer.chat_template',8,'secret-template'],['tokenizer.ggml.tokens',9,{type:8,values:['private-token','other']}],['custom.nested',9,{type:9,values:[{type:4,values:[1,2]}]}]]);
 const text=JSON.stringify(result);assert.doesNotMatch(text,/private-token|secret-template|example.test/);assert.equal(result.name,'<img src=x>  test');assert.equal(result.contextTokens,null);
});
test('GGUF shard metadata is reported without claiming the complete model size',()=>{
 const result=inspect([arch,['split.count',2,3],['split.no',2,1]]);assert.equal(result.splitCount,3);assert.equal(result.splitIndex,1);
 for(const entries of [[[ 'split.count',2,0 ]],[['split.no',2,0]],[['split.count',2,2],['split.no',2,2]]])assert.throws(()=>inspect([arch,...entries]),/shard/);
});
test('GGUF rejects magic, version, big endian, truncation and oversized buffers',()=>{
 const data=makeGGUF();data[0]=0;assert.throws(()=>inspectGGUF(asArrayBuffer(data)),/not a GGUF/);
 for(const version of [1,4,50331648])assert.throws(()=>inspect(undefined,{version}),/little-endian/);
 const truncated=makeGGUF(undefined,{tail:0}).subarray(0,-1);assert.throws(()=>inspectGGUF(asArrayBuffer(truncated)),/truncated/);
 assert.throws(()=>inspectGGUF(new ArrayBuffer(MAX_GGUF_HEADER_BYTES+1)),/bounded/);
 assert.throws(()=>inspectGGUF(asArrayBuffer(makeGGUF()),1),/valid file size/);
});
test('GGUF rejects unsafe counts and duplicate or malformed metadata keys',()=>{
 const huge=makeGGUF();huge.writeBigUInt64LE(2n**63n,16);assert.throws(()=>inspectGGUF(asArrayBuffer(huge)),/too large/);
 const many=makeGGUF();many.writeBigUInt64LE(4097n,16);assert.throws(()=>inspectGGUF(asArrayBuffer(many)),/4,096/);
 for(const key of ['general.architecture','UPPER','bad..key','bad key'])assert.throws(()=>inspect([arch,[key,8,'qwen3']]),/invalid or duplicate/);
});
test('GGUF rejects malformed selected values and missing architecture',()=>{
 for(const entries of [[],[['general.architecture',8,'../unsafe']],[['general.architecture',4,1]],[arch,['qwen3.context_length',6,2048]],[arch,['general.name',8,'x'.repeat(1025)]],[arch,['qwen3.block_count',10,2n**60n]]])assert.throws(()=>inspect(entries));
 assert.equal(inspect([arch,['qwen3.context_length',4,0]]).contextTokens,null);
});
test('GGUF rejects invalid booleans, nonfinite numbers and excessive nesting',()=>{
 assert.throws(()=>inspect([arch,['custom.bool',7,2]]),/boolean/);
 assert.throws(()=>inspect([arch,['custom.float',6,NaN]]),/Non-finite/);
 let array={type:4,values:[1]};for(let i=0;i<4;i++)array={type:9,values:[array]};
 assert.throws(()=>inspect([arch,['custom.nested',9,array]]),/depth/);
});
test('GGUF rejects malformed UTF-8 in retained strings',()=>{
 const data=makeGGUF([arch,['general.name',8,'broken-name']]);const index=data.indexOf('broken-name');data[index]=255;assert.throws(()=>inspectGGUF(asArrayBuffer(data)),/UTF-8/);
});
test('GGUF reader uses one bounded slice even for a multi-gigabyte model',async()=>{
 const data=makeGGUF(),header=new Uint8Array(MAX_GGUF_HEADER_BYTES);header.set(data);const calls=[];
 const result=await readGGUFFile({size:80*2**30,name:'private.gguf',slice(start,end){calls.push([start,end]);return {arrayBuffer:async()=>header.buffer};},arrayBuffer(){throw Error('Never read whole model');}});
 assert.deepEqual(calls,[[0,MAX_GGUF_HEADER_BYTES]]);assert.equal(result.fileBytes,80*2**30);assert.ok(!JSON.stringify(result).includes('private.gguf'));
});
test('GGUF reader rejects incomplete reads and describes a bounded metadata overflow',async()=>{
 await assert.rejects(readGGUFFile({size:500,slice:()=>({arrayBuffer:async()=>new ArrayBuffer(20)})}),/read completely/);
 const data=makeGGUF(undefined,{tail:0}).subarray(0,-1);assert.throws(()=>inspectGGUF(asArrayBuffer(data),80*2**30),/16 MiB/);
 await assert.rejects(readGGUFFile({size:1}),/readable/);
});

test('GGUF encoding labels preserve mixed precision and unknown codes',()=>{
 assert.equal(inspect().encoding,'Mostly Q4_K_M');
 assert.equal(inspect([arch,['general.file_type',4,999]]).encoding,'Code not mapped by this inspector');
 assert.equal(inspect([arch]).encoding,null);
});
