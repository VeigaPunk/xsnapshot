import { json, methodNotAllowed, readSnapshotBody, requireBucket, requireMutationOrigin } from "../_lib/http.js";
import { createId, createToken, findSnapshot, putSnapshot, removeSnapshot, metadataHash, tokenMatches, RETENTION_DAYS } from "../_lib/store.js";
import { isSnapshotId, sha256Hex } from "../../public/assets/schema.js";
import { readSession } from "../_lib/session.js";
import { addUserSnapshot } from "../_lib/users.js";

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

  const session = await readSession(context.request, context.env);
  const id = recoverable ? requestedId : createId();
  const deleteToken = recoverable ? requestedToken : createToken();
  const now = new Date();
  try {
    if (recoverable) {
      const existing = await findSnapshot(context.env.SNAPSHOTS, id, { head: true });
      if (existing) return await recoveryResponse(context, existing, id, parsed, deleteToken, session, now);
    }
    const stored = await putSnapshot(context.env.SNAPSHOTS, id, parsed.text, parsed.data, deleteToken, { conditional: recoverable, now, owner: session?.userKey || null });
    if (stored === null) {
      // Conditional create lost the race. Never replace an existing object or token.
      const existing = await findSnapshot(context.env.SNAPSHOTS, id, { head: true });
      if (!existing) return json({error:'publication_conflict',message:'This publication ID is unavailable for these bytes and token. Nothing was replaced.'},409);
      return await recoveryResponse(context, existing, id, parsed, deleteToken, session, now);
    }
    if (session) return await completeOwnedPublish(context, id, deleteToken, now, parsed.data, session);
    return publishResponse(id, deleteToken, publicationExpiry(now, false), false, false);
  } catch {
    return json({
      error: "store_failed",
      message: recoverable
        ? "Could not confirm publication. Keep your private recovery receipt and retry the same publication."
        : "Could not confirm publication. Please try again later.",
    }, 503, {"retry-after": "30"});
  }
}

function publicationExpiry(now, owned) {
  return new Date(now.getTime() + RETENTION_DAYS[owned ? "owned" : "anonymous"] * 24 * 60 * 60 * 1000).toISOString();
}

function displayText(value) {
  return typeof value === "string" ? value.slice(0, 128) : "";
}

async function completeOwnedPublish(context, id, token, now, data, session) {
  let listed;
  const expiresAt = publicationExpiry(now, true);
  try {
    listed = await addUserSnapshot(context.env.SNAPSHOTS, session, {
      id, published_at: now.toISOString(), expires_at: expiresAt,
      snapshot_id: displayText(data.snapshot_id), host: displayText(data.host?.hostname),
      captured_at: displayText(data.captured_at),
    });
  } catch {
    try { await removeSnapshot(context.env.SNAPSHOTS, id); } catch { /* Retry confirms the new object is absent. */ }
    throw new Error("user publication failed");
  }
  await removeRotated(context.env.SNAPSHOTS, listed.rotated, session.userKey);
  return publishResponse(id, token, expiresAt, false, true, listed.rotated.at(-1)?.id || null);
}

async function recoveryResponse(context, existing, id, parsed, token, session, now) {
  const sameToken = await tokenMatches(metadataHash(existing.object), token);
  const sameBytes = sameToken && existing.object.customMetadata?.payload_sha256 === await sha256Hex(parsed.text);
  if (!sameBytes) return json({error:'publication_conflict',message:'This publication ID is unavailable for these bytes and token. Nothing was replaced.'},409);
  if (!existing.owned) return publishResponse(id, token, existing.expiresAt, true, false);
  // A recovery cookie never takes over the object or adds it to another user's list.
  if (!session) return publishResponse(id, token, existing.expiresAt, true, true, null);
  if (existing.object.customMetadata?.owner !== session.userKey) {
    return json({ error: "unauthorized", message: "Sign in with the account that published this snapshot." }, 401);
  }
  const listed = await addUserSnapshot(context.env.SNAPSHOTS, session, {
    id,
    published_at: existing.object.customMetadata?.created_at || now.toISOString(),
    expires_at: existing.expiresAt || publicationExpiry(now, true),
    snapshot_id: displayText(existing.object.customMetadata?.snapshot_id || parsed.data.snapshot_id),
    host: displayText(parsed.data.host?.hostname),
    captured_at: displayText(parsed.data.captured_at),
  });
  // Never treat the recovered id as its own rotation target after a full-list re-add.
  const rotated = listed.rotated.filter(entry => entry.id !== id);
  await removeRotated(context.env.SNAPSHOTS, rotated, session.userKey);
  return publishResponse(id, token, existing.expiresAt, true, true, rotated.at(-1)?.id || null);
}

async function removeRotated(bucket, entries, ownerKey) {
  for (const entry of entries) {
    // The new publication and its history update have already committed.
    try {
      const found = await findSnapshot(bucket, entry.id, { head: true });
      if (!found?.owned || found.object.customMetadata?.owner !== ownerKey) continue;
      await removeSnapshot(bucket, entry.id);
    } catch { /* Best-effort rotation. */ }
  }
}

function publishResponse(id, token, expiresAt, replayed = false, owned = false, rotatedId = undefined) {
  return json({
    id,
    path: `/s/${id}`,
    delete_token: token,
    delete_path: `/api/snapshots/${id}`,
    ...(replayed ? { replayed: true } : {}),
    expires_at: expiresAt,
    owner: owned,
    ...(owned ? { rotated_id: rotatedId } : {}),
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
