import { acceptsHtml, securityHeaders } from "./security.js";
import { STORAGE_UNAVAILABLE_PAGE } from "./status-page.js";
import {
  MAX_BYTES,
  containsPrivateKey,
  validateSnapshot,
  inspectPublishText,
} from "../../public/assets/schema.js";

export function json(body, status = 200, extra = {}) {
  const headers = securityHeaders({
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
    "x-robots-tag": "noindex, nofollow",
  });
  for (const [key, value] of Object.entries(extra)) headers.set(key, value);
  return new Response(JSON.stringify(body), { status, headers });
}

export function methodNotAllowed(allow, message = "This route does not support that request method.") {
  return json({ error: "method_not_allowed", message }, 405, { allow });
}

export function requireBucket(env) {
  if (!env || !env.SNAPSHOTS || typeof env.SNAPSHOTS.get !== "function") {
    return json({
      error: "binding_missing",
      message: "R2 binding SNAPSHOTS is not configured. See the README.",
    }, 500);
  }
  return null;
}

export function routeId(params) {
  const id = params && params.id;
  return Array.isArray(id) ? id[0] : id;
}

export function readDeleteToken(request) {
  const authorization = request.headers.get("authorization") || "";
  const bearer = authorization.match(/^Bearer\s+(\S+)\s*$/i);
  if (bearer) return bearer[1];
  const header = request.headers.get("x-delete-token");
  return header ? header.trim() : "";
}

export async function readSnapshotBody(request) {
  const type = (request.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  if (type !== "application/json") {
    return { response: json({
      error: "unsupported_media_type",
      message: "Send the snapshot as application/json.",
    }, 415) };
  }

  const declared = Number(request.headers.get("content-length") || "0");
  if (Number.isFinite(declared) && declared > MAX_BYTES) {
    return { response: tooLarge() };
  }

  const chunks = [];
  let length = 0;
  const reader = request.body?.getReader();
  try {
    if (reader) for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > MAX_BYTES) { await reader.cancel(); return { response: tooLarge() }; }
      chunks.push(value);
    }
  } catch { return { response: json({ error: "body_read", message: "Request body could not be read." }, 400) }; }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }

  let text;
  try {
    text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    return {
      response: json({ error: "invalid_utf8", message: "Body is not UTF-8." }, 400),
    };
  }
  if (!text.trim()) {
    return { response: json({ error: "empty", message: "Body is empty." }, 400) };
  }
  if (containsPrivateKey(text)) {
    return {
      response: json({
        error: "private_key",
        message: "This file contains a private-key block. Remove it before publishing.",
      }, 400),
    };
  }

  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return { response: json({ error: "invalid_json", message: "Body is not JSON." }, 400) };
  }
  const result = validateSnapshot(data);
  if (!result.ok) {
    return {
      response: json({ error: result.code, message: result.errors.join(" ") }, 400),
    };
  }
  const gate = inspectPublishText(text);
  if (!gate.ok) return { response: json({
    error: gate.code,
    message: "Publishing is blocked. Correct the source capture and review it again. No snapshot was stored.",
  }, 400) };
  return { text, data };
}

/** The body's bytes, or null as soon as it passes `limit`. */
export async function readBounded(body, limit) {
  const chunks = [];
  let length = 0;
  for await (const chunk of body ?? []) {
    length += chunk.byteLength;
    if (length > limit) return null;
    chunks.push(chunk);
  }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return bytes;
}

function tooLarge() {
  return json({
    error: "too_large",
    message: `A single snapshot request is limited to ${MAX_BYTES} bytes.`,
  }, 413);
}

/** Browser writes stay on this origin; CLI requests without Origin still work. */
export function requireMutationOrigin(request) {
  const origin = request.headers.get("origin");
  if (origin !== null && origin !== new URL(request.url).origin) {
    return json({error: "origin_not_allowed", message: "Use this site's own review or recovery page."}, 403);
  }
  return null;
}

/** Storage failures must not expose diagnostics or falsely confirm deletion. */
export async function storageResponse(operation, {head = false, deleting = false, request} = {}) {
  try {
    return await operation();
  } catch {
    const message = deleting
      ? "Could not confirm deletion. Keep your private recovery receipt and check the link again."
      : "Snapshot storage is temporarily unavailable. Please try again.";
    const response = json({error: "storage_unavailable", message}, 503, {"retry-after": "30"});
    if (!deleting && request && acceptsHtml(request)) {
      return new Response(head ? null : STORAGE_UNAVAILABLE_PAGE, {
        status: response.status,
        headers: securityHeaders({
          "content-type": "text/html; charset=utf-8",
          "cache-control": "private, no-store",
          "retry-after": response.headers.get("retry-after"),
        }),
      });
    }
    return head ? new Response(null, {status: response.status, headers: response.headers}) : response;
  }
}
