/** A private recovery receipt is prepared before sending snapshot bytes. */
import { sha256Hex } from './schema.js';
export async function createPublication() {
 const tokenBytes=crypto.getRandomValues(new Uint8Array(32));
 let binary='';for(const byte of tokenBytes)binary+=String.fromCharCode(byte);
 const delete_token=btoa(binary).replaceAll('+','-').replaceAll('/','_').replace(/=+$/g,'');
 // Bind the unlisted ID to the secret, so an outsider cannot reclaim a deleted link.
 const id=(await sha256Hex(delete_token)).slice(0,32);
 return {id,path:'/s/'+id,delete_token,delete_path:'/api/snapshots/'+id};
}
export function matchingPublication(body,receipt) {
 return body!==null&&typeof body==='object'&&['id','path','delete_token','delete_path'].every(key=>typeof body[key]==='string'&&body[key]===receipt[key]);
}
/** The account fields of a publish answer are read here; the identity check above never changes. */
export function publicationOutcome(body,receipt) {
 const expires=body?.expires_at;
 const expiresAt=typeof expires==='string'&&/^\d{4}-\d{2}-\d{2}/.test(expires)&&Number.isFinite(Date.parse(expires))?expires:'';
 const rotated=body?.rotated_id;
 return {
  expiresAt,
  owner:body?.owner===true,
  rotatedId:typeof rotated==='string'&&/^[a-f0-9]{32}$/.test(rotated)&&rotated!==receipt.id?rotated:null,
 };
}
export function publicationHeaders(receipt) {
 return {'content-type':'application/json','x-snapshot-id':receipt.id,'x-delete-token':receipt.delete_token};
}
export function recoveryText(receipt,origin) {
 const url=new URL(origin);if(!['https:','http:'].includes(url.protocol))throw Error('Invalid site origin.');
 return JSON.stringify({schema:'xsnapshot/private-recovery/v1',warning:'PRIVATE: anyone with this delete token can remove the published snapshot. Do not upload or share this file.',origin:url.origin,...receipt},null,2)+'\n';
}
