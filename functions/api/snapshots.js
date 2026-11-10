import { json, methodNotAllowed, readSnapshotBody, requireBucket, requireMutationOrigin } from "../_lib/http.js";
import { createId, createToken, findSnapshot, putSnapshot, metadataHash, tokenMatches, RETENTION_DAYS } from "../_lib/store.js";
import { isSnapshotId, sha256Hex } from "../../public/assets/schema.js";

export async function onRequestPost(context) {
  const origin = requireMutationOrigin(context.request);
  if (origin) return origin;
  const missing = requireBucket(context.env);
  if (missing) return missing;

  const requestedId = context.request.headers.get('x-snapshot-id');
  const requestedToken = context.request.headers.get('x-delete-token');
  const recoverable = requestedId !== null || requestedToken !== null;
  if (recoverable && (!isSnapshotId(requestedId) || typeof requestedToken !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(requestedToken))) {
    return json({error:'invalid_recovery_headers',message:'Supply a valid snapshot ID and delete token together. No snapshot was stored.'},400);
  }
  if (recoverable && (await sha256Hex(requestedToken)).slice(0,32) !== requestedId) {
    return json({error:'invalid_recovery_headers',message:'The recovery ID and token do not match. No snapshot was stored.'},400);
  }
  const parsed = await readSnapshotBody(context.request);
  if (parsed.response) return parsed.response;

  const id = recoverable ? requestedId : createId();
  const deleteToken = recoverable ? requestedToken : createToken();
  const now = new Date();
  let expiresAt;
  try {
    if (recoverable) {
      const existing = await findSnapshot(context.env.SNAPSHOTS, id, { head: true });
      if (existing) return await recoveryResponse(existing, id, parsed.text, deleteToken);
    }
    const stored = await putSnapshot(context.env.SNAPSHOTS, id, parsed.text, parsed.data, deleteToken, { conditional: recoverable, now });
    if (stored === null) {
      // Conditional create lost the race. Never replace an existing object or token.
      const existing = await findSnapshot(context.env.SNAPSHOTS, id, { head: true });
      if (!existing) return json({error:'publication_conflict',message:'This publication ID is unavailable for these bytes and token. Nothing was replaced.'},409);
      return await recoveryResponse(existing, id, parsed.text, deleteToken);
    }
    expiresAt = new Date(now.getTime() + RETENTION_DAYS.anonymous * 24 * 60 * 60 * 1000).toISOString();
  } catch {
    return json({
      error: "store_failed",
      message: recoverable
        ? "Could not confirm publication. Keep your private recovery receipt and retry the same publication."
        : "Could not confirm publication. Please try again later.",
    }, 503, {"retry-after": "30"});
  }

  return publishResponse(id, deleteToken, expiresAt);
}

async function recoveryResponse(existing, id, text, token) {
  const sameToken = await tokenMatches(metadataHash(existing.object), token);
  const sameBytes = sameToken && existing.object.customMetadata?.payload_sha256 === await sha256Hex(text);
  if (!sameBytes) return json({error:'publication_conflict',message:'This publication ID is unavailable for these bytes and token. Nothing was replaced.'},409);
  return publishResponse(id, token, existing.expiresAt, true);
}

function publishResponse(id, token, expiresAt, replayed = false) {
  return json({
    id,
    path: `/s/${id}`,
    delete_token: token,
    delete_path: `/api/snapshots/${id}`,
    ...(replayed ? { replayed: true } : {}),
    expires_at: expiresAt,
  }, replayed ? 200 : 201, { location: `/s/${id}` });
}

export function onRequestGet() {
  return methodNotAllowed("POST", "Snapshots are unlisted. There is no index. GET /api/snapshots/:id or GET /s/:id.");
}

export function onRequestDelete() {
  return methodNotAllowed("POST", "DELETE /api/snapshots/:id with the delete token.");
}

export function onRequest() {
  return methodNotAllowed("POST");
}

