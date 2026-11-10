import { json, requireBucket } from "./http.js";
import { readSession } from "./session.js";

const MAX_BODY = 1024;

/** The checks every account mutation shares: exactly this origin, a session,
 * the bucket, and for bodies a small JSON object. `{ response }` on refusal. */
export async function accountMutation(context, { body = false } = {}) {
  const { request, env } = context;
  if (request.headers.get("origin") !== new URL(request.url).origin) {
    return { response: json({ error: "origin_not_allowed", message: "Change your account from this site's own pages." }, 403) };
  }
  const session = await readSession(request, env);
  if (!session) return { response: json({ error: "unauthorized", message: "Sign in to change your account." }, 401) };
  const missing = requireBucket(env);
  if (missing) return { response: missing };
  if (!body) return { session };
  const type = (request.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  if (type !== "application/json") return { response: json({ error: "unsupported_media_type", message: "Send application/json." }, 415) };
  const tooLarge = () => ({ response: json({ error: "too_large", message: "The request body is too large." }, 413) });
  if (Number(request.headers.get("content-length") || "0") > MAX_BODY) return tooLarge();
  let bytes;
  try { bytes = await readCapped(request); } catch {
    return { response: json({ error: "body_read", message: "Request body could not be read." }, 400) };
  }
  if (bytes === null) return tooLarge();
  let data;
  try {
    data = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    return { response: json({ error: "invalid_json", message: "Body is not JSON." }, 400) };
  }
  if (data === null || typeof data !== "object" || Array.isArray(data)) {
    return { response: json({ error: "invalid_json", message: "Send a JSON object." }, 400) };
  }
  return { session, data };
}

/** The body's bytes, or null as soon as it passes MAX_BODY; an unsized body is never buffered whole. */
async function readCapped(request) {
  const reader = request.body?.getReader();
  if (!reader) return new Uint8Array(0);
  const chunks = [];
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > MAX_BODY) {
      try { await reader.cancel(); } catch { /* already closed */ }
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return bytes;
}

export function storageFailed() {
  return json({ error: "storage_unavailable", message: "Account storage is temporarily unavailable. Please try again." }, 503, { "retry-after": "30" });
}
