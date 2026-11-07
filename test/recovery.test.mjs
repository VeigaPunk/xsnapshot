import test from 'node:test';
import assert from 'node:assert/strict';
import { createPublication, recoveryText } from '../public/assets/publication.js';
import { MAX_RECOVERY_BYTES, parseRecovery } from '../public/assets/recovery.js';
import { onRequestHead } from '../functions/api/snapshots/[id].js';
const origin = 'https://example.test';
const fixture = async () => JSON.parse(recoveryText(await createPublication(), origin));

test('recovery accepts a bound receipt only at its exact site and derives its own paths', async () => {
  const file = await fixture(), result = await parseRecovery(JSON.stringify(file), origin);
  assert.equal(result.delete_token, file.delete_token); assert.equal(result.path, '/s/' + file.id);
  assert.equal(result.warning, undefined); assert.equal(result.origin, origin);
  for (const site of ['https://other.test', 'http://example.test', 'https://example.test:4434']) await assert.rejects(parseRecovery(JSON.stringify(file), site));
  for (const site of ['http://127.0.0.1:8788', 'http://localhost:8788', 'http://[::1]:8788']) assert.equal((await parseRecovery(JSON.stringify({...file, origin:site}), site)).origin, site);
});
test('recovery rejects hostile destinations, mismatched secrets, extra fields and incorrect types', async () => {
  const file = await fixture();
  for (const change of [{origin:origin+'/'},{origin:'https://user:password@example.test'},{path:'//other.test/'},{delete_path:'https://other.test/'},{id:'../private'},{delete_token:'x'.repeat(43)},{schema:'other'},{warning:[]},{extra:'value'},{__proto__:null,constructor:'value'},{warning:'x'.repeat(513)}]) await assert.rejects(parseRecovery(JSON.stringify({...file,...change}),origin));
});
test('recovery rejects plain and escaped duplicate JSON keys, malformed or oversized files', async () => {
  const file = await fixture(), text = JSON.stringify(file);
  for (const key of ['id', '\\u0069d']) await assert.rejects(parseRecovery(text.slice(0,-1)+',"'+key+'":"'+file.id+'"}',origin), /Duplicate/);
  for (const text of ['', 'null', '[]', '{"id":1}', '{', ' '.repeat(MAX_RECOVERY_BYTES+1)]) await assert.rejects(parseRecovery(text,origin));
});
test('availability HEAD reads only metadata, returns no body or secret and refuses unsafe IDs', async () => {
  let heads=0; const base={env:{SNAPSHOTS:{head:async()=>{heads++;return {customMetadata:{token_sha256:'private'}};},get:()=>{throw Error('must not read snapshot bytes');}}},params:{id:'a'.repeat(32)}};
  const response=await onRequestHead(base);assert.equal(response.status,200);assert.equal(await response.text(),'');assert.match(response.headers.get('cache-control'),/no-store/);assert.ok(!JSON.stringify([...response.headers]).includes('private"'));
  assert.equal((await onRequestHead({...base,params:{id:'../invalid'}})).status,404);assert.equal(heads,1);
  assert.equal((await onRequestHead({...base,env:{SNAPSHOTS:{get:async()=>null,head:async()=>null}}})).status,404);
  const missing=await onRequestHead({...base,env:{}});assert.equal(missing.status,500);assert.equal(await missing.text(),'');
});
