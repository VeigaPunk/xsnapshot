/** Bounded, local metadata inspection. Does not load or validate model weights. */
export const MAX_GGUF_HEADER_BYTES=16*1024*1024;
export const GGUF_SPEC='https://github.com/ggml-org/ggml/blob/master/docs/gguf.md';
const MAX_VALUES=1000000;
const fileTypes=['All F32','Mostly F16','Mostly Q4_0','Mostly Q4_1','Mostly Q4_1 with some F16','Q4_2 (removed encoding)','Q4_3 (removed encoding)','Mostly Q8_0','Mostly Q5_0','Mostly Q5_1','Mostly Q2_K','Mostly Q3_K_S','Mostly Q3_K_M','Mostly Q3_K_L','Mostly Q4_K_S','Mostly Q4_K_M','Mostly Q5_K_S','Mostly Q5_K_M','Mostly Q6_K'];
const sizes=[1,1,2,2,4,4,4,1,0,0,8,8,8];
const stringKeys=new Set(['general.name','general.architecture','general.type']);
const numericKey=/^(?:general\.(?:file_type|quantization_version)|split\.(?:no|count|tensors\.count)|[a-z][a-z0-9_]*\.(?:context_length|embedding_length|block_count|expert_count|attention\.(?:head_count|head_count_kv|key_length|value_length)))$/;

export function inspectGGUF(buffer,fileBytes=buffer?.byteLength) {
 if(!(buffer instanceof ArrayBuffer)||buffer.byteLength>MAX_GGUF_HEADER_BYTES||!Number.isSafeInteger(fileBytes)||fileBytes<buffer.byteLength||fileBytes<24)throw Error('Supply a GGUF file with a bounded header and a valid file size.');
 const view=new DataView(buffer),bytes=new Uint8Array(buffer),decoder=new TextDecoder('utf-8',{fatal:true});
 let offset=0,values=0;
 const need=n=>{if(!Number.isSafeInteger(n)||n<0||offset+n>bytes.length)throw Error(fileBytes>bytes.length?'Metadata exceeds the 16 MiB inspection limit, or the file is incomplete.':'The GGUF metadata is truncated.');};
 const uint32=()=>{need(4);const value=view.getUint32(offset,true);offset+=4;return value;};
 const count64=()=>{need(8);const value=view.getBigUint64(offset,true);offset+=8;if(value>BigInt(Number.MAX_SAFE_INTEGER))throw Error('A GGUF length or count is too large to inspect safely.');return Number(value);};
 const string=(retain=false,limit=MAX_GGUF_HEADER_BYTES)=>{
  const length=count64();if(length>limit)throw Error('A GGUF string exceeds the supported inspection limit.');need(length);
  let result;
  if(retain){try{result=decoder.decode(bytes.subarray(offset,offset+length));}catch{throw Error('GGUF metadata contains invalid UTF-8.');}}
  offset+=length;return result;
 };
 const value=(type,retain=false,depth=0)=>{
  if(++values>MAX_VALUES)throw Error('GGUF metadata exceeds the supported value count.');
  if(!Number.isInteger(type)||type<0||type>12)throw Error('Unsupported GGUF metadata value type.');
  if(type===8)return string(retain,retain?1024:MAX_GGUF_HEADER_BYTES);
  if(type===9){
   if(depth>=4)throw Error('Nested GGUF metadata arrays exceed the supported depth.');
   const elementType=uint32(),length=count64();
   if(elementType>12||length>MAX_VALUES-values)throw Error('GGUF metadata array exceeds the supported type or count.');
   for(let i=0;i<length;i++)value(elementType,false,depth+1);
   return null;
  }
  need(sizes[type]);let result;
  switch(type){
   case 0:result=view.getUint8(offset);break;
   case 1:result=view.getInt8(offset);break;
   case 2:result=view.getUint16(offset,true);break;
   case 3:result=view.getInt16(offset,true);break;
   case 4:result=view.getUint32(offset,true);break;
   case 5:result=view.getInt32(offset,true);break;
   case 6:result=view.getFloat32(offset,true);break;
   case 7:result=view.getUint8(offset);if(result>1)throw Error('Invalid GGUF boolean value.');result=Boolean(result);break;
   case 10:result=view.getBigUint64(offset,true);break;
   case 11:result=view.getBigInt64(offset,true);break;
   case 12:result=view.getFloat64(offset,true);break;
  }
  offset+=sizes[type];
  if(typeof result==='number'&&!Number.isFinite(result))throw Error('Non-finite GGUF metadata value.');
  if(typeof result==='bigint'){
   if(retain&&(result>BigInt(Number.MAX_SAFE_INTEGER)||result<BigInt(Number.MIN_SAFE_INTEGER)))throw Error('A selected GGUF number is too large to display safely.');
   result=retain?Number(result):null;
  }
  return retain?result:null;
 };
 if(bytes[0]!==71||bytes[1]!==71||bytes[2]!==85||bytes[3]!==70)throw Error('This is not a GGUF file. Choose a .gguf model file.');
 offset=4;const version=uint32();
 if(version!==2&&version!==3)throw Error('Only little-endian GGUF versions 2 and 3 are supported. Big-endian and other versions are not inspected.');
 const tensors=count64(),count=count64();
 if(count>4096)throw Error('GGUF metadata exceeds the 4,096-key inspection limit.');
 const metadata=new Map(),seen=new Set();
 for(let i=0;i<count;i++){
  const key=string(true,65535);
  if(!/^[a-z0-9_]+(?:\.[a-z0-9_]+)*$/.test(key)||seen.has(key))throw Error('GGUF metadata contains an invalid or duplicate key.');
  seen.add(key);const type=uint32(),keep=stringKeys.has(key)||numericKey.test(key);
  if(stringKeys.has(key)&&type!==8)throw Error('Selected GGUF text metadata has the wrong type.');
  if(numericKey.test(key)&&![0,2,4,10].includes(type))throw Error('Selected GGUF numeric metadata must be unsigned integers.');
  const item=value(type,keep);
  if(keep)metadata.set(key,item);
 }
 const architecture=metadata.get('general.architecture');
 if(typeof architecture!=='string'||!/^[a-z][a-z0-9_]{0,63}$/.test(architecture))throw Error('A supported architecture name is missing from the metadata.');
 const positive=suffix=>{const n=metadata.get(architecture+'.'+suffix);return Number.isSafeInteger(n)&&n>0?n:null;};
 const clean=s=>typeof s==='string'?s.replace(/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g,' ').slice(0,256):null;
 const splitCount=metadata.get('split.count')??null,splitIndex=metadata.get('split.no')??null;
 if(splitCount!==null&&(splitCount<1||splitCount>65535))throw Error('Invalid GGUF shard count.');
 if(splitIndex!==null&&(splitCount===null||splitIndex>=splitCount))throw Error('Invalid GGUF shard index.');
 return {
  schema:'xsnapshot/gguf-inspection/v1',version,fileBytes,metadataBytes:offset,metadataCount:count,declaredTensors:tensors,
  name:clean(metadata.get('general.name')),architecture,kind:clean(metadata.get('general.type')),
  contextTokens:positive('context_length'),blocks:positive('block_count'),embedding:positive('embedding_length'),
  attentionHeads:positive('attention.head_count'),kvHeads:positive('attention.head_count_kv'),
  experts:positive('expert_count'),fileTypeCode:metadata.get('general.file_type')??null,
  encoding:metadata.has('general.file_type')?(fileTypes[metadata.get('general.file_type')]??'Code not mapped by this inspector'):null,
  quantizationVersion:metadata.get('general.quantization_version')??null,splitCount,splitIndex,
  source:GGUF_SPEC,
  limits:['Metadata is a claim made by the file, not verified provenance.','Tensor headers, weight data, tokenizer content and file integrity were not validated.','File size is not RAM or VRAM usage. Runtime compatibility and speed were not tested.','Only selected metadata is retained. No file name, path, template, URL or token list is exported.'],
 };
}
export async function readGGUFFile(file) {
 if(!file||!Number.isSafeInteger(file.size)||file.size<24||typeof file.slice!=='function')throw Error('Choose a readable GGUF file.');
 const length=Math.min(file.size,MAX_GGUF_HEADER_BYTES),buffer=await file.slice(0,length).arrayBuffer();
 if(buffer.byteLength!==length)throw Error('The selected file could not be read completely. Choose it again.');
 return inspectGGUF(buffer,file.size);
}
