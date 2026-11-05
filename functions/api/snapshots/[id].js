import { isSnapshotId } from "../../../public/assets/schema.js";
import { deleteSnapshot } from "../../_lib/snapshot-delete.js";
import { json, requireBucket, routeId } from "../../_lib/http.js";
import { objectKey } from "../../_lib/store.js";

export async function onRequestGet(context) {
  const missing = requireBucket(context.env);
  if (missing) return missing;
  const id = routeId(context.params);
  if (!isSnapshotId(id)) return json({ error: "not_found" }, 404);

  const object = await context.env.SNAPSHOTS.get(objectKey(id));
  if (!object) return json({ error: "not_found" }, 404);

  const body = await object.arrayBuffer();
  return new Response(body, {
    status: 200,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
      "x-robots-tag": "noindex, nofollow",
      "referrer-policy": "no-referrer",
    },
  });
}

export function onRequestDelete(context) {
  return deleteSnapshot(context, routeId(context.params));
}

export function onRequestPost() {
  return json({
    error: "method_not_allowed",
    message: "POST the snapshot to /api/snapshots.",
  }, 405, { allow: "GET, DELETE" });
}
