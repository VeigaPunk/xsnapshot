import { securityHeaders } from "../../_lib/security.js";
import { isSnapshotId } from "../../../public/assets/schema.js";
import { deleteSnapshot } from "../../_lib/snapshot-delete.js";
import { json, methodNotAllowed, requireBucket, routeId, storageResponse } from "../../_lib/http.js";
import { findSnapshot } from "../../_lib/store.js";

export async function onRequestGet(context) {
  const missing = requireBucket(context.env);
  if (missing) return missing;
  const id = routeId(context.params);
  if (!isSnapshotId(id)) return json({ error: "not_found", message: "Snapshot not found." }, 404);

  return storageResponse(async () => {
    const found = await findSnapshot(context.env.SNAPSHOTS, id);
    if (!found) return json({ error: "not_found", message: "Snapshot not found." }, 404);

    const body = await found.object.arrayBuffer();
    return new Response(body, {
      status: 200,
      headers: securityHeaders({
        "content-type": "application/json; charset=utf-8",
        "cache-control": "private, no-store",
        "x-content-type-options": "nosniff",
        "x-robots-tag": "noindex, nofollow",
        "referrer-policy": "no-referrer",
        ...(found.expiresAt ? { "x-snapshot-expires": found.expiresAt } : {}),
      }),
    });
  });
}

export async function onRequestHead(context) {
  const missing = requireBucket(context.env);
  if (missing) return new Response(null, { status: missing.status, headers: missing.headers });
  const id = routeId(context.params);
  return storageResponse(async () => {
    const found = isSnapshotId(id) && await findSnapshot(context.env.SNAPSHOTS, id, { head: true });
    return new Response(null, { status: found ? 200 : 404, headers: securityHeaders({
      "content-type": "application/json; charset=utf-8",
      "cache-control": "private, no-store", "x-robots-tag": "noindex, nofollow",
      "x-content-type-options": "nosniff", "referrer-policy": "no-referrer",
      ...(found?.expiresAt ? { "x-snapshot-expires": found.expiresAt } : {}),
    }) });
  }, {head: true});
}

export function onRequestDelete(context) {
  return deleteSnapshot(context, routeId(context.params));
}

export function onRequestPost() {
  return methodNotAllowed("GET, HEAD, DELETE", "POST the snapshot to /api/snapshots.");
}

export function onRequest() {
  return methodNotAllowed("GET, HEAD, DELETE");
}

