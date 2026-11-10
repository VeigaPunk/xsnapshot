import { isSnapshotId } from "../../public/assets/schema.js";
import { json, readDeleteToken, requireBucket, requireMutationOrigin, storageResponse } from "./http.js";
import { findSnapshot, metadataHash, removeSnapshot, tokenMatches } from "./store.js";

export async function deleteSnapshot(context, id) {
  const origin = requireMutationOrigin(context.request);
  if (origin) return origin;
  const missing = requireBucket(context.env);
  if (missing) return missing;
  if (!isSnapshotId(id)) return json({ error: "not_found", message: "Snapshot not found." }, 404);

  return storageResponse(async () => {
    const found = await findSnapshot(context.env.SNAPSHOTS, id, { head: true });
    if (!found) return json({ error: "not_found", message: "Snapshot not found." }, 404);

    const token = readDeleteToken(context.request);
    const matches = await tokenMatches(metadataHash(found.object), token);
    if (!matches) {
      return json({
        error: "unauthorized",
        message: "Delete token did not match.",
      }, 401);
    }

    await removeSnapshot(context.env.SNAPSHOTS, id);
    return json({ deleted: true, id });
  }, {deleting: true});
}
