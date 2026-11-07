/** Private receipt parsing: no destinations or secrets leave this module implicitly. */
import { sha256Hex } from './schema.js';
export const MAX_RECOVERY_BYTES = 8 * 1024;
const fields = ['schema', 'warning', 'origin', 'id', 'path', 'delete_token', 'delete_path'];

export async function parseRecovery(text, expectedOrigin) {
  if (typeof text !== 'string' || new TextEncoder().encode(text).byteLength > MAX_RECOVERY_BYTES) throw Error('Recovery receipts are limited to 8 KiB.');
  let data;
  try { data = JSON.parse(text); } catch { throw Error('Choose the private recovery JSON saved when you published.'); }
  if (!data || Array.isArray(data) || typeof data !== 'object' || Object.keys(data).length !== fields.length || fields.some(key => typeof data[key] !== 'string') || Object.keys(data).some(key => !fields.includes(key))) throw Error('This is not a supported private recovery receipt.');
  // A receipt is a flat string-only object. Check decoded keys so escaped duplicates
  // cannot be silently discarded by JSON.parse. Do not reuse for arbitrary JSON.
  const strings = text.match(/"(?:[^"\\]|\\.)*"/gs) || [];
  const keys = strings.filter((_, i) => i % 2 === 0).map(value => JSON.parse(value));
  if (keys.length !== fields.length || new Set(keys).size !== keys.length) throw Error('Duplicate receipt fields are not accepted.');
  if (data.schema !== 'xsnapshot/private-recovery/v1' || data.warning.length > 512) throw Error('This recovery receipt version is not supported.');
  const site = new URL(expectedOrigin);
  const origin = site.origin;
  if (site.protocol === 'http:' && !['localhost', '127.0.0.1', '[::1]'].includes(site.hostname)) throw Error('Recovery requires HTTPS, except for local development.');
  if (!['https:', 'http:'].includes(new URL(origin).protocol) || data.origin !== origin) throw Error('This receipt belongs to a different site. Open the original site yourself; nothing was sent.');
  if (!/^[a-f0-9]{32}$/.test(data.id) || !/^[A-Za-z0-9_-]{43}$/.test(data.delete_token) || data.path !== '/s/' + data.id || data.delete_path !== '/api/snapshots/' + data.id) throw Error('The receipt has invalid recovery details.');
  if ((await sha256Hex(data.delete_token)).slice(0, 32) !== data.id) throw Error('The recovery token does not match this snapshot ID.');
  // Keep only validated fields. Never render a file-supplied warning or URL.
  return { origin, id: data.id, path: '/s/' + data.id, delete_path: '/api/snapshots/' + data.id, delete_token: data.delete_token };
}
