import { readGGUFFile, GGUF_SPEC } from './gguf.js';

export function createGGUFInspector(key) {
 const input=el('input',{id:key+'-gguf',type:'file',accept:'.gguf','aria-describedby':key+'-gguf-help '+key+'-gguf-status'});
 const clear=el('button',{type:'button',class:'ghost',disabled:true},['Clear model file']);
 const download=el('button',{type:'button',class:'ghost',disabled:true},['Download model inspection']);
 const status=el('p',{id:key+'-gguf-status',class:'status',role:'status','aria-live':'polite'});
 const result=el('div',{class:'gguf-result'},[el('p',{class:'tool-note'},['Choose a GGUF file to show its declared metadata here.'])]);
 const section=el('section',{class:'gguf-inspector','aria-labelledby':key+'-gguf-title'},[
  el('h4',{id:key+'-gguf-title'},['Inspect a model you already have']),
  el('p',{id:key+'-gguf-help'},['Choose a local GGUF to read its declared architecture and training context. At most 16 MiB is read in this browser tab, even for a large model. Nothing is uploaded or run.']),
  el('div',{class:'tool-field'},[el('label',{for:input.id},['Local GGUF model file']),input]),
  el('div',{class:'workbench-actions'},[clear,download]),status,result,
  el('p',{class:'tool-note'},['This inspector is separate from the reference-model calculator above. File size is not runtime memory, and metadata does not prove a model is safe or compatible.']),
  el('p',{},[el('a',{href:GGUF_SPEC,target:'_blank',rel:'noopener noreferrer'},['GGUF format specification'])]),
 ]);
 let generation=0,report=null;
 function reset(empty=false){report=null;download.disabled=true;result.replaceChildren();if(empty)result.append(el('p',{class:'tool-note'},['Choose a GGUF file to show its declared metadata here.']));status.classList.remove('field-error');}
 input.addEventListener('change',async()=>{
  const current=++generation;reset();input.removeAttribute('aria-invalid');const file=input.files?.[0];
  clear.disabled=!file;if(!file){reset();status.textContent='No model file selected.';return;}
  status.textContent='Reading bounded model metadata locally…';
  try{
   const parsed=await readGGUFFile(file);if(current!==generation)return;
   report=parsed;download.disabled=false;status.textContent='Metadata inspected. The model was not run or verified.';
   const rows=[
    ['Model name',parsed.name??'Not declared'],['Architecture',parsed.architecture],
    ['File size',(parsed.fileBytes/2**30).toLocaleString('en-US',{maximumFractionDigits:3})+' GiB ('+parsed.fileBytes.toLocaleString('en-US')+' bytes)'],
    ['GGUF version',String(parsed.version)],['Declared training context',parsed.contextTokens===null?'Not declared':parsed.contextTokens.toLocaleString('en-US')+' tokens'],
    ['Declared layers',parsed.blocks??'Not declared'],['Declared tensors in this file',parsed.declaredTensors],
    ['Declared encoding',parsed.encoding===null?'Not declared':parsed.encoding+' (code '+parsed.fileTypeCode+')'],
   ];
   if(parsed.kind)rows.push(['Declared file kind',parsed.kind]);
   if(parsed.experts!==null)rows.push(['Declared experts',parsed.experts]);
   if(parsed.splitCount!==null)rows.push(['Shard',parsed.splitIndex===null?'Index not declared; '+parsed.splitCount+' total':String(parsed.splitIndex+1)+' of '+parsed.splitCount]);
   const dl=el('dl',{class:'tool-facts'});for(const [label,value]of rows)dl.append(el('div',{},[el('dt',{},[label]),el('dd',{},[String(value)])]));
   result.append(dl);
   if(parsed.splitCount>1)result.append(el('p',{class:'tool-note'},['This is one shard. Its file size is not the complete model size; all required shards are needed.']));
   if(parsed.kind==='adapter'||parsed.declaredTensors===0)result.append(el('p',{class:'tool-note'},['This may be an adapter or metadata-only file, not a standalone model. Check its publisher documentation.']));
   result.append(el('h5',{},['What to check next']),el('ol',{},[
    el('li',{},['Confirm the original publisher, license and published checksum. This inspection does not check integrity or provenance.']),
    el('li',{},['Check whether your runtime supports this architecture, tensor encodings, exact GPU and driver. A file-type code can describe mixed tensors; it is not a uniform weight precision.']),
    el('li',{},['Use the model card and runtime documentation to choose context. The declared training context is not a tested runtime limit. Measure memory and speed on your PC.']),
   ]));
  }catch(error){if(current!==generation)return;status.classList.add('field-error');status.textContent=error instanceof Error?error.message:'The model metadata could not be read.';input.setAttribute('aria-invalid','true');}
 });
 clear.addEventListener('click',()=>{generation++;reset(true);input.value='';input.removeAttribute('aria-invalid');clear.disabled=true;status.textContent='Model metadata cleared from this tab.';input.focus();});
 download.addEventListener('click',()=>{
  if(!report)return;
  let url;
  try{
   url=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)+'\n'],{type:'application/json'}));
   const link=el('a',{href:url,download:'xsnapshot-model-inspection.json'});section.append(link);link.click();link.remove();
   status.textContent='Model inspection download requested. It contains selected metadata only, not the model file.';
  }catch{status.textContent='The download could not start. Your model file remains local.';}
  finally{if(url)setTimeout(()=>URL.revokeObjectURL(url),1000);}
 });
 return section;
}
function el(tag,attributes={},children=[]) {
 const node=document.createElement(tag);
 for(const [key,value]of Object.entries(attributes)){if(value!==false&&value!==null)node.setAttribute(key,String(value));}
 for(const child of children)node.append(child instanceof Node?child:document.createTextNode(String(child)));
 return node;
}
