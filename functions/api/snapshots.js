import { json, readSnapshotBody, requireBucket } from "../_lib/http.js";
import { createId, createToken, putSnapshot } from "../_lib/store.js";

export async function onRequestPost(context) {
  const missing = requireBucket(context.env);
  if (missing) return missing;

  const parsed = await readSnapshotBody(context.request);
  if (parsed.response) return parsed.response;

  const id = createId();
  const deleteToken = createToken();
  try {
    await putSnapshot(context.env.SNAPSHOTS, id, parsed.text, parsed.data, deleteToken);
  } catch {
    return json({ error: "store_failed", message: "Could not store the snapshot." }, 500);
  }

  return json({
    id,
    path: `/s/${id}`,
    delete_token: deleteToken,
    delete_path: `/api/snapshots/${id}`,
  }, 201, { location: `/s/${id}` });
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
