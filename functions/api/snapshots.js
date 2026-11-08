import { json, readSnapshotBody, requireBucket, requireMutationOrigin } from "../_lib/http.js";
import { createId, createToken, putSnapshot, objectKey, metadataHash, tokenMatches } from "../_lib/store.js";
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
  let replayed = false;
  try {
    const stored = await putSnapshot(context.env.SNAPSHOTS, id, parsed.text, parsed.data, deleteToken, recoverable);
    if (stored === null) {
      // Conditional create lost the race. Never replace an existing object or token.
      const existing = await context.env.SNAPSHOTS.get(objectKey(id));
      const sameToken = existing && await tokenMatches(metadataHash(existing),deleteToken);
      const sameBytes = sameToken && existing.customMetadata?.payload_sha256 === await sha256Hex(parsed.text);
      if (!sameBytes) return json({error:'publication_conflict',message:'This publication ID is unavailable for these bytes and token. Nothing was replaced.'},409);
      replayed = true;
    }
  } catch {
    return json({
      error: "store_failed",
      message: recoverable
        ? "Could not confirm publication. Keep your private recovery receipt and retry the same publication."
        : "Could not confirm publication. Please try again later.",
    }, 503, {"retry-after": "30"});
  }

  return json({
    id,
    path: `/s/${id}`,
    delete_token: deleteToken,
    delete_path: `/api/snapshots/${id}`,
    ...(replayed ? {replayed:true} : {}),
  }, replayed ? 200 : 201, { location: `/s/${id}` });
}

export function onRequestGet() {
  return json({
    error: "method_not_allowed",
    message: "Snapshots are unlisted. There is no index. GET /api/snapshots/:id or GET /s/:id.",
  }, 405, { allow: "POST" });
}

export function onRequestDelete() {
  return json({
    error: "method_not_allowed",
    message: "DELETE /api/snapshots/:id with the delete token.",
  }, 405, { allow: "POST" });
}

