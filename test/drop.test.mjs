import test from 'node:test';
import assert from 'node:assert/strict';
import { droppedFiles, MAX_IMPORT_FILES, MAX_IMPORT_ENTRIES, MAX_IMPORT_DEPTH } from '../public/assets/import.js';

const leaf = name => ({name, isFile:true, file(resolve) { resolve(new File(['x'], name)); }});
const directory = (name, batches, onRead = () => {}) => ({
 name, isDirectory:true,
 createReader() { let index = 0; return {readEntries(resolve) { onRead(); resolve(batches[index++] || []); }}; },
});

test('directory drop reads all batches and preserves relative paths', async () => {
 const files = await droppedFiles([directory('capture', [[leaf('REPORT.md')], [directory('data', [[leaf('snapshot.json')]])]])]);
 assert.deepEqual(files.map(file => file.webkitRelativePath), ['capture/REPORT.md', 'capture/data/snapshot.json']);
 assert.equal(new TextDecoder().decode(await files[1].arrayBuffer()), 'x');
});
test('exact file limit allows a following empty directory', async () => {
 const files = await droppedFiles([directory('capture', [[...Array.from({length:MAX_IMPORT_FILES}, (_, i) => leaf(`${i}.txt`)), directory('empty', [])]])]);
 assert.equal(files.length, MAX_IMPORT_FILES);
});
test('empty directories have a finite traversal budget and a plain rejection', async () => {
 let visited = 0;
 const entries = Array.from({length:MAX_IMPORT_ENTRIES+1}, (_, i) => directory(`empty-${i}`, [], () => visited++));
 await assert.rejects(droppedFiles(entries), error => error.reason === 'traversal_limit');
 assert.equal(visited, MAX_IMPORT_ENTRIES);
});
test('one extra file exceeds the file limit', async () => {
 await assert.rejects(droppedFiles([directory('capture', [Array.from({length:MAX_IMPORT_FILES+1}, (_, i) => leaf(`${i}.txt`))])]), error => error.reason === 'too_many_files');
});
test('directory depth limit accepts the boundary and rejects the next level', async () => {
 const nested = depth => { let item = leaf('file'); for (let i=0;i<depth;i++) item = directory(`d${i}`, [[item]]); return item; };
 assert.equal((await droppedFiles([nested(MAX_IMPORT_DEPTH)])).length, 1);
 await assert.rejects(droppedFiles([nested(MAX_IMPORT_DEPTH+1)]), error => error.reason === 'traversal_limit');
});
test('file and directory read errors retain only a plain rejection', async () => {
 const file = {name:'bad',isFile:true,file(resolve,reject) {reject(Error('permission denied'));}};
 const dir = {name:'bad',isDirectory:true,createReader() {return {readEntries(resolve,reject) {reject(Error('unavailable'));}};}};
 for (const entry of [file,dir]) await assert.rejects(droppedFiles([entry]), error => {
  assert.equal(error.reason,'file_read_failed');
  assert.match(error.message,/^[A-Z][\s\S]*[.!?]$/);
  assert.equal(error.message.split(/(?<=[.!?])\s+/).length,1);
  for (const raw of ['permission denied','unavailable']) assert.ok(!error.message.includes(raw));
  return true;
 });
});
test('cancelled directory traversal does not request the next batch', async () => {
 const controller = new AbortController(); let reads = 0;
 const entry = directory('capture', [[leaf('one')], [leaf('two')]], () => { reads++; controller.abort(); });
 await assert.rejects(droppedFiles([entry], {signal:controller.signal}), {name:'AbortError'});
 assert.equal(reads, 1);
});
