// Synthetic metadata only. This is not a runnable model or a validated weight file.
export function makeGGUF(entries=[
 ['general.name',8,'Synthetic local model'],
 ['general.architecture',8,'qwen3'],
 ['qwen3.context_length',4,32768],
 ['qwen3.block_count',4,36],
 ['general.file_type',4,15],
],{version=3,tensors=24,tail=32}={}) {
 const chunks=[];
 const u32=n=>{const b=Buffer.alloc(4);b.writeUInt32LE(n);chunks.push(b);};
 const u64=n=>{const b=Buffer.alloc(8);b.writeBigUInt64LE(BigInt(n));chunks.push(b);};
 const string=s=>{const b=Buffer.from(s);u64(b.length);chunks.push(b);};
 const value=(type,item)=>{
  if(type===8){string(item);return;}
  if(type===9){u32(item.type);u64(item.values.length);for(const child of item.values)value(item.type,child);return;}
  if(type===10){u64(item);return;}
  const methods={0:[1,'writeUInt8'],1:[1,'writeInt8'],2:[2,'writeUInt16LE'],3:[2,'writeInt16LE'],4:[4,'writeUInt32LE'],5:[4,'writeInt32LE'],6:[4,'writeFloatLE'],7:[1,'writeUInt8'],11:[8,'writeBigInt64LE'],12:[8,'writeDoubleLE']};
  const [size,method]=methods[type];const b=Buffer.alloc(size);b[method](item);chunks.push(b);
 };
 chunks.push(Buffer.from('GGUF'));u32(version);u64(tensors);u64(entries.length);
 for(const [key,type,item]of entries){string(key);u32(type);value(type,item);}
 chunks.push(Buffer.alloc(tail));return Buffer.concat(chunks);
}
export const asArrayBuffer=buffer=>buffer.buffer.slice(buffer.byteOffset,buffer.byteOffset+buffer.byteLength);
