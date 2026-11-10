import { MAX_BYTES, SCHEMA, inspectPublishText, scanSnapshot } from './schema.js';

export const MAX_IMPORT_BYTES = 64 * 1024 * 1024;
export const MAX_IMPORT_FILES = 4096;
export const MAX_IMPORT_ENTRIES = 8192;
export const MAX_IMPORT_DEPTH = 32;

/** Give a local rejection a plain user-facing sentence while retaining its reason. */
function reject(reason, message) {
  const error = new Error(message);
  error.reason = reason;
  return error;
}

/** Read directory-entry batches without unlimited traversal or stale work. */
export async function droppedFiles(entries, { signal } = {}) {
  const files = [];
  let visited = 0;
  async function visit(entry, prefix = "", depth = 0) {
    signal?.throwIfAborted();
    if (++visited > MAX_IMPORT_ENTRIES || depth > MAX_IMPORT_DEPTH) {
      throw reject('traversal_limit', 'The selected folder has more than 8192 entries or is more than 32 levels deep, so choose a smaller snapshot folder.');
    }
    const path = prefix + entry.name;
    if (entry.isFile) {
      if (files.length >= MAX_IMPORT_FILES) throw reject('too_many_files', 'Choose a snapshot folder with no more than 4096 files.');
      const file = await readEntry((resolve, reject) => entry.file(resolve, reject));
      signal?.throwIfAborted();
      files.push({ name: file.name, size: file.size, webkitRelativePath: prefix ? path : "", arrayBuffer: () => file.arrayBuffer() });
    } else if (entry.isDirectory) {
      const reader = entry.createReader();
      for (;;) {
        signal?.throwIfAborted();
        const batch = await readEntry((resolve, reject) => reader.readEntries(resolve, reject));
        signal?.throwIfAborted();
        if (!batch.length) break;
        for (const child of batch) await visit(child, path + "/", depth + 1);
      }
    }
  }
  for (const entry of entries) await visit(entry);
  return files;
}
const HEX = /^[a-f0-9]{64}$/;
export function safePath(path) {
  return typeof path === 'string' && path.length > 0 && path.length <= 1024
    && !/[\\\x00-\x1f\x7f]/.test(path) && !path.startsWith('/')
    && !path.split('/').some(p => !p || p === '.' || p === '..' || p.includes(':'));
}
async function digest(bytes) {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(b => b.toString(16).padStart(2, '0')).join('');
}
/** Preserve cancellation, but never expose a browser's file-read error text. */
async function readEntry(start) {
  try { return await new Promise(start); }
  catch (error) {
    if (error?.name === 'AbortError') throw error;
    throw reject('file_read_failed', 'A selected file or folder could not be read, so check your local access and choose the snapshot again.');
  }
}
async function readBytes(file) {
  try { return await file.arrayBuffer(); }
  catch (error) {
    if (error?.name === 'AbortError') throw error;
    throw reject('file_read_failed', 'A selected file or folder could not be read, so check your local access and choose the snapshot again.');
  }
}
function decode(bytes) {
  try { return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes); }
  catch { throw reject('invalid_utf8', 'A selected snapshot file is not valid UTF-8 text, so capture a new snapshot with the supported collector.'); }
}


const VALIDATION_MESSAGES = {
  invalid_json: 'This file is not readable snapshot JSON, so choose the snapshot.json written by the collector or capture a new snapshot.',
  invalid_snapshot: 'This file does not contain a complete xsnapshot record, so capture a new snapshot with the supported collector.',
  schema_mismatch: `This file is not an ${SCHEMA} snapshot, so choose the snapshot.json written by the supported collector.`,
  too_deep: 'This snapshot JSON is nested too deeply to review, so capture a new snapshot with the supported collector.',
  duplicate_key: 'This snapshot JSON contains a duplicate field, so capture a new snapshot with the supported collector.',
  too_complex: 'This snapshot JSON is too complex to review, so capture a new snapshot with the supported collector.',
};
/**
 * Files stay local. Only returned snapshot text may enter the publish request.
 * Identifier-shaped text in local-only etc/ and applied/ bodies is reported as
 * localFindings (rule ids and counts only, never matched text); it is not an
 * integrity failure because those bodies are never uploaded. The exact snapshot
 * JSON publish gate stays a hard block.
 */
export async function importSnapshot(files, { signal } = {}) {
  signal?.throwIfAborted();
  if (!files.length) throw reject('empty_selection', 'Choose a snapshot JSON file or a complete snapshot folder to review.');
  if (files.length > MAX_IMPORT_FILES) throw reject('too_many_files', 'Choose a snapshot folder with no more than 4096 files.');
  if (files.reduce((n, f) => n + f.size, 0) > MAX_IMPORT_BYTES) throw reject('too_large', 'Choose a snapshot folder no larger than 64 MiB for local review.');
  const directory = files.some(f => f.webkitRelativePath);
  const entries = new Map();
  let root;
  for (const file of files) {
    let path = file.webkitRelativePath || file.name;
    if (directory) {
      const slash = path.indexOf('/');
      if (slash < 1) throw reject('missing_root', 'Mixing a bare file with a snapshot folder is not supported, so choose the complete snapshot folder on its own.');
      const name = path.slice(0, slash);
      if (root && root !== name) throw reject('multiple_roots', 'The selection contains more than one snapshot folder, so choose one complete snapshot folder.');
      root = name;
      path = path.slice(slash + 1);
    }
    if (!safePath(path) || entries.has(path)) throw reject('invalid_path', 'The selection has an unsafe or duplicate file path, so recapture the snapshot and choose its original folder without changes.');
    entries.set(path, file);
  }
  const jsonPath = directory ? 'data/snapshot.json' : files[0].name;
  if (!directory && files.length !== 1) throw reject('multiple_bare_files', 'Choose either one snapshot JSON file or one complete snapshot folder, not several separate files.');
  const jsonFile = entries.get(jsonPath);
  if (!jsonFile) throw reject('missing_json', 'Choose a complete snapshot folder containing data/snapshot.json, REPORT.md and ARTIFACTS.sha256.');
  if (jsonFile.size > MAX_BYTES) throw reject('json_too_large', 'This snapshot.json is over 8 MiB, the largest size this site reads.');
  const jsonBytes = await readBytes(jsonFile);
  signal?.throwIfAborted();
  const text = decode(jsonBytes);
  const gate = inspectPublishText(text);
  if (!gate.data || !['ok', 'privacy_blocked'].includes(gate.code)) {
    throw reject(gate.code || 'invalid_snapshot', VALIDATION_MESSAGES[gate.code] || 'This snapshot could not be validated, so capture a new snapshot with the supported collector.');
  }
  if (!directory) return { text, gate, directory: false, verified: false, report: '', localFindings: [], reasons: ['JSON-only preview: report and artifact files were not supplied. Choose the complete snapshot folder to publish.'] };
  const reasons = [];
  const data = gate.data;
  if (!gate.ok) reasons.push('The exact snapshot JSON did not pass the publish gate.');
  if (!entries.has('REPORT.md') || !entries.has('ARTIFACTS.sha256')) throw reject('missing_files', 'Include REPORT.md and ARTIFACTS.sha256 from the captured snapshot folder so the snapshot can be reviewed.');
  const hashes = new Map();
  const sizes = new Map();
  let report = '';
  let sealText = '';
  const localFindings = [];
  for (const [path, file] of entries) {
    signal?.throwIfAborted();
    const bytes = path === jsonPath ? jsonBytes : await readBytes(file);
    signal?.throwIfAborted();
    hashes.set(path, await digest(bytes)); sizes.set(path, bytes.byteLength);
    signal?.throwIfAborted();
    if (path === 'REPORT.md') report = decode(bytes);
    if (path === 'ARTIFACTS.sha256') sealText = decode(bytes);
    if (path.startsWith('etc/') || path.startsWith('applied/')) {
      const scan = scanSnapshot({ config: decode(bytes) });
      if (scan.reviewCount || scan.infoCount || scan.truncated) {
        const rules = Object.keys(scan.counts).sort().map(id => ({ id, review: scan.counts[id].review, info: scan.counts[id].info }));
        localFindings.push({ path, rules, truncated: scan.truncated === true });
      }
    }
  }
  const seal = new Map();
  for (const line of sealText.trimEnd().split('\n')) {
    const match = /^([a-f0-9]{64})  (.+)$/.exec(line);
    if (!match || !safePath(match[2]) || seal.has(match[2])) throw reject('invalid_seal', 'ARTIFACTS.sha256 has an invalid or duplicate entry, so capture a new snapshot with its original seal.');
    seal.set(match[2], match[1]);
  }
  if (seal.size !== entries.size - 1 || seal.has('ARTIFACTS.sha256')) reasons.push('The seal does not cover exactly the selected files.');
  for (const [path, hash] of hashes) if (path !== 'ARTIFACTS.sha256' && seal.get(path) !== hash) reasons.push(`Seal mismatch or missing entry: ${path}.`);
  const indexed = new Set();
  for (const item of Array.isArray(data.artifacts) ? data.artifacts : []) {
    if (!item || !safePath(item.path) || indexed.has(item.path) || !HEX.test(item.sha256) || !Number.isSafeInteger(item.bytes) || item.bytes < 0) { reasons.push('Invalid or duplicate artifact metadata.'); continue; }
    indexed.add(item.path);
    if (hashes.get(item.path) !== item.sha256 || sizes.get(item.path) !== item.bytes) reasons.push(`Artifact mismatch: ${item.path}.`);
  }
  const expected = [...entries.keys()].filter(p => p !== 'data/snapshot.json' && p !== 'ARTIFACTS.sha256');
  if (indexed.size !== expected.length || expected.some(p => !indexed.has(p))) reasons.push('The artifact index does not cover exactly the selected inventory.');
  const configs = Array.isArray(data.config_index) ? data.config_index : [];
  const configPaths = new Set();
  for (const item of configs) {
    if (!item || !safePath(item.path) || configPaths.has(item.path) || !indexed.has(item.path) || hashes.get(item.path) !== item.snapshot_sha256 || sizes.get(item.path) !== item.bytes || !Number.isInteger(item.redactions) || item.redactions < 0 || typeof item.source !== 'string') reasons.push('Config metadata, hash or size mismatch.');
    if (item) configPaths.add(item.path);
  }
  // The collector writes this generated, filtered artifact with write(), not
  // copy_file(): it remains sealed/scanned but is not in config_index.
  // xsnapshot-pc/lib/xsnapshot.py collect_configs() (schema xsnapshot/v1).
  const expectedConfigs = [...entries.keys()].filter(path =>
    (path.startsWith('etc/') || path.startsWith('applied/')) && path !== 'etc/locale.gen.active');
  if (configPaths.size !== expectedConfigs.length || expectedConfigs.some(path => !configPaths.has(path))) {
    reasons.push('The config index does not cover exactly the selected copied configs (excluding generated etc/locale.gen.active).');
  }
  if (data.privacy?.config_files_captured !== configs.length) reasons.push('Privacy config count does not match the index.');
  if (!Number.isInteger(data.privacy?.redactions_applied) || data.privacy.redactions_applied < configs.reduce((n, item) => n + (Number.isInteger(item?.redactions) ? item.redactions : 0), 0)) reasons.push('Privacy redaction count does not cover the config index.');
  for (const key of ['all', 'explicit', 'foreign']) {
    // A failed or inapplicable native query is explicitly unknown, never []/0.
    if (data.packages?.[key] === null && data.packages[`${key}_count`] === null) continue;
    if (!Array.isArray(data.packages?.[key]) || data.packages[`${key}_count`] !== data.packages[key].length) reasons.push(`Package ${key} count mismatch.`);
  }
  if (!report.trim()) reasons.push('REPORT.md is empty.');
  localFindings.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return { text, gate, directory: true, verified: reasons.length === 0, report, localFindings, reasons: [...new Set(reasons)] };
}
