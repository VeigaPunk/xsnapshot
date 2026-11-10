import { isSnapshotId } from "../../public/assets/schema.js";
import { json, readDeleteToken, requireBucket, requireMutationOrigin, storageResponse } from "./http.js";
import { metadataHash, objectKey, tokenMatches } from "./store.js";

export async function deleteSnapshot(context, id) {
  const origin = requireMutationOrigin(context.request);
  if (origin) return origin;
  const missing = requireBucket(context.env);
  if (missing) return missing;
  if (!isSnapshotId(id)) return json({ error: "not_found", message: "Snapshot not found." }, 404);

  return storageResponse(async () => {
    const object = await context.env.SNAPSHOTS.head(objectKey(id));
    if (!object) return json({ error: "not_found", message: "Snapshot not found." }, 404);

    const token = readDeleteToken(context.request);
    const matches = await tokenMatches(metadataHash(object), token);
    if (!matches) {
      return json({
        error: "unauthorized",
        message: "Delete token did not match.",
      }, 401);
    }

    await context.env.SNAPSHOTS.delete(objectKey(id));
    return json({ deleted: true, id });
  }, {deleting: true});
}
