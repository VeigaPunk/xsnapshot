import { inspectPublishText, MAX_BYTES } from './schema.js';
import { hardwareProfile } from './insights.js';
import { safePath } from './import.js';

export { MAX_BYTES as MAX_COMPARISON_BYTES };
export function parseComparisonText(text) {
 if(typeof text!=='string')throw Error('Choose a snapshot JSON file.');
 const gate=inspectPublishText(text);
 if(!gate.data||!['ok','privacy_blocked'].includes(gate.code)){
  const reason=['invalid_json','invalid_snapshot','schema_mismatch'].includes(gate.code)?'This file is not an xsnapshot/v1 snapshot. Choose the data/snapshot.json from another capture.'
   :gate.code==='duplicate_key'?'This file repeats a key, so it cannot be compared safely. Choose an unmodified data/snapshot.json.'
   :'This snapshot JSON could not be read for comparison. Choose the data/snapshot.json from another capture.';
  throw Object.assign(Error(reason),{code:gate.code});
 }
 return {data:gate.data,privacyFindings:gate.scan?.reviewCount??0};
}
const display=value=>typeof value==='string'&&value.trim()&&value.length<=4096?value:'Not recorded';
function fieldRows(before,after) {
 const a=hardwareProfile(before),b=hardwareProfile(after);
 const memory=value=>value===null?null:value;
 const values=[
  ['CPU',a.cpu,b.cpu],['GPU',a.gpu,b.gpu],['RAM',memory(a.ramGiB),memory(b.ramGiB)],['VRAM',memory(a.vramGiB),memory(b.vramGiB)],['OS',a.os,b.os],
  ['Kernel',before?.host?.kernel,after?.host?.kernel],['Desktop environment',before?.desktop?.env,after?.desktop?.env],
 ];
 return values.map(([name,oldValue,newValue])=>{
  const format=value=>typeof value==='number'&&Number.isFinite(value)?value.toFixed(2)+' GiB':display(value);
  const old=format(oldValue),next=format(newValue),known=old!=='Not recorded'&&next!=='Not recorded';
  return {kind:'system',name,before:old,after:next,status:known?(oldValue===newValue?'unchanged':'changed'):'not-comparable'};
 });
}
function packageIndex(values) {
 if(!Array.isArray(values)||values.length>20000)return null;
 const map=new Map();
 for(const value of values){
  if(typeof value!=='string'||value.length>2048||/[\r\n\x00-\x1f]/.test(value))return null;
  const match=/^([A-Za-z0-9@._+:/-]+)(?:\s+([^\r\n\x00-\x1f]+))?$/.exec(value);
  if(!match||map.has(match[1]))return null;
  map.set(match[1],match[2]??null);
 }
 return map;
}
function configIndex(values) {
 if(!Array.isArray(values)||values.length>4096)return null;
 const map=new Map();
 for(const item of values){
  if(!item||!safePath(item.path)||map.has(item.path))return null;
  map.set(item.path,typeof item.snapshot_sha256==='string'&&/^[a-f0-9]{64}$/.test(item.snapshot_sha256)?item.snapshot_sha256:null);
 }
 return map;
}
function compareIndexes(a,b,kind) {
 if(a===null||b===null)return {available:false,rows:[],unchanged:0,unknown:0};
 const rows=[];let unchanged=0,unknown=0;
 for(const name of [...new Set([...a.keys(),...b.keys()])].sort()){
  const old=a.get(name),next=b.get(name);
  if(!a.has(name))rows.push({kind,name,status:'added',before:'Not in index',after:next??(kind==='config'?'Fingerprint not recorded':'Version not recorded')});
  else if(!b.has(name))rows.push({kind,name,status:'removed',before:old??(kind==='config'?'Fingerprint not recorded':'Version not recorded'),after:'Not in index'});
  else if(old===next){if(old===null)unknown++;else unchanged++;}
  else if(old===null||next===null){unknown++;rows.push({kind,name,status:'not-comparable',before:old??'Not recorded',after:next??'Not recorded'});}
  else rows.push({kind,name,status:'changed',before:old,after:next});
 }
 return {available:true,rows,unchanged,unknown};
}
export function compareSnapshots(before,after,{packageKind='all'}={}) {
 if(!['all','explicit','foreign'].includes(packageKind))throw Error('Choose a supported package inventory.');
 const system=fieldRows(before,after);
 const packages=compareIndexes(packageIndex(before?.packages?.[packageKind]),packageIndex(after?.packages?.[packageKind]),'package');
 const configs=compareIndexes(configIndex(before?.config_index),configIndex(after?.config_index),'config');
 const rows=[...system.filter(row=>row.status==='changed'),...packages.rows,...configs.rows];
 const beforeTime=Date.parse(before?.captured_at),afterTime=Date.parse(after?.captured_at);
 return {schema:'xsnapshot/comparison/v1',beforeDate:display(before?.captured_at),afterDate:display(after?.captured_at),reversedDates:Number.isFinite(beforeTime)&&Number.isFinite(afterTime)&&beforeTime>afterTime,packageKind,system,packages,configs,rows,limits:'Compares selected recorded fields, package entries and redacted config fingerprints only. No file bodies, disk state, causation, restore or performance outcome is inferred.'};
}
