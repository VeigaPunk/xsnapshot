import { isSnapshotId } from "../../public/assets/schema.js";
import { deleteSnapshot } from "../_lib/snapshot-delete.js";
import { methodNotAllowed, requireBucket, routeId, storageResponse } from "../_lib/http.js";
import { findSnapshot } from "../_lib/store.js";
import { notFound, serveSnapshot } from "../_lib/snapshot-page.js";

export function onRequestGet(context) {
  return serve(context, false);
}

export function onRequestHead(context) {
  return serve(context, true);
}

export function onRequestDelete(context) {
  return deleteSnapshot(context, routeId(context.params));
}

export function onRequest() {
  return methodNotAllowed("GET, HEAD, DELETE");
}

async function serve(context, head) {
  const missing = requireBucket(context.env);
  if (missing) return head ? new Response(null, { status: missing.status, headers: missing.headers }) : missing;
  const { id, sheetPath } = sheetTarget(context.params);
  if (!isSnapshotId(id)) return notFound(context, head, sheetPath);
  return storageResponse(async () => {
    const found = await findSnapshot(context.env.SNAPSHOTS, id, { head });
    if (!found) return notFound(context, head, sheetPath);
    return serveSnapshot(context, found, id, { path: `/s/${id}`, sheetPath, head });
  }, { head, request: context.request });
}

/** The raw route segment, split into the snapshot id and the `.md` sheet form. */
function sheetTarget(params) {
  const segment = routeId(params);
  const sheetPath = typeof segment === "string" && segment.endsWith(".md");
  return { id: sheetPath ? segment.slice(0, -3) : segment, sheetPath };
}
