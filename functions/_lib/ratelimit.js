import { sha256Hex } from "../../public/assets/schema.js";

// A deliberately simple fixed-window throttle over the same R2 bucket.
// Counters live at ratelimit/<scope>/<idHash>.json; the id is hashed before
// it becomes a key, so raw identifiers (an email address, an IP) are never
// stored. The read-modify-write is not atomic: two attempts in flight at the
// window edge can both pass. That is accepted — this blunts credential
// stuffing, it is not an accounting ledger. Storage failures fail OPEN:
// a broken counter must not lock everyone out of sign-in.

const SCOPE_SHAPE = /^[a-z0-9][a-z0-9_-]{0,31}$/;

/**
 * Counts one attempt for (`scope`, `id`) and reports whether it is within
 * `limit` for the current `windowSecs` window. `retryAfterSecs` is 0 when
 * allowed, otherwise the seconds until the window resets.
 */
export async function checkAndBump(bucket, scope, id, limit, windowSecs) {
  try {
    if (!SCOPE_SHAPE.test(scope) || !Number.isSafeInteger(limit) || limit < 1
      || !Number.isSafeInteger(windowSecs) || windowSecs < 1) return open();
    const idHash = await sha256Hex(String(id));
    const key = `ratelimit/${scope}/${idHash}.json`;
    const now = Math.floor(Date.now() / 1000);
    const current = await readCounter(bucket, key);
    const fresh = !current || now - current.window_start >= windowSecs;
    const record = fresh
      ? { window_start: now, count: 1 }
      : { window_start: current.window_start, count: current.count + 1 };
    await bucket.put(key, JSON.stringify(record), {
      httpMetadata: { contentType: "application/json; charset=utf-8" },
    });
    if (record.count <= limit) return { allowed: true, retryAfterSecs: 0 };
    return { allowed: false, retryAfterSecs: Math.max(1, record.window_start + windowSecs - now) };
  } catch {
    return open();
  }
}

function open() {
  return { allowed: true, retryAfterSecs: 0 };
}

/** The stored counter, or null when absent or malformed. */
async function readCounter(bucket, key) {
  const object = await bucket.get(key);
  if (!object) return null;
  let data;
  try { data = JSON.parse(await object.text()); } catch { return null; }
  if (data === null || typeof data !== "object" || Array.isArray(data)) return null;
  if (!Number.isSafeInteger(data.window_start) || data.window_start < 0) return null;
  if (!Number.isSafeInteger(data.count) || data.count < 0) return null;
  return { window_start: data.window_start, count: data.count };
}
