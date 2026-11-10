/** Test-only in-memory R2 bucket double: get/head/put/delete with ETags and onlyIf.
 * Every stored entry gets a unique, monotonically changing ETag. `put` honours
 * `onlyIf` as a Headers with `if-none-match` or as `{ etagMatches }`, returning
 * null when the condition fails. All values are fake; nothing leaves the process.
 */
export function memoryBucket() {
  const objects = new Map();
  let counter = 0;
  const nextEtag = () => `"${(counter += 1).toString(16).padStart(8, '0')}"`;
  const entryFor = key => {
    const entry = objects.get(key);
    if (!entry) return null;
    if (typeof entry.etag !== 'string') entry.etag = nextEtag();
    return entry;
  };
  const view = (key, entry) => ({
    key,
    etag: entry.etag,
    customMetadata: entry.options?.customMetadata,
    httpMetadata: entry.options?.httpMetadata,
    async text() { return entry.text; },
    async arrayBuffer() { return new TextEncoder().encode(entry.text).buffer; },
  });
  const conditionFails = (onlyIf, entry) => {
    if (!onlyIf) return false;
    if (typeof onlyIf.get === 'function') {
      const value = onlyIf.get('if-none-match');
      if (value === '*') return entry !== null;
      if (value) return entry === null || entry.etag !== value;
      return false;
    }
    if (typeof onlyIf.etagMatches === 'string') return entry === null || entry.etag !== onlyIf.etagMatches;
    return false;
  };
  return {
    objects,
    async get(key) { const entry = entryFor(key); return entry ? view(key, entry) : null; },
    async head(key) { const entry = entryFor(key); return entry ? view(key, entry) : null; },
    async put(key, text, options = {}) {
      const current = entryFor(key);
      if (conditionFails(options.onlyIf, current)) return null;
      const entry = { text, options, etag: nextEtag() };
      objects.set(key, entry);
      return { key, etag: entry.etag };
    },
    async delete(key) { objects.delete(key); },
    async list({ prefix = '' } = {}) {
      return { objects: [...objects.keys()].filter(key => key.startsWith(prefix)).sort().map(key => ({ key })), truncated: false };
    },
  };
}
