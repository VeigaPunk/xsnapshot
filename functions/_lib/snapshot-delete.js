import { isSnapshotId } from "../../public/assets/schema.js";
import { json, readDeleteToken, requireBucket, requireMutationOrigin, storageResponse } from "./http.js";
import { findSnapshot, metadataHash, removeSnapshot, tokenMatches } from "./store.js";
import { readSession } from "./session.js";
import { readUserRecord, removeUserSnapshot } from "./users.js";

export async function deleteSnapshot(context, id) {
  const origin = requireMutationOrigin(context.request);
  if (origin) return origin;
  const missing = requireBucket(context.env);
  if (missing) return missing;
  if (!isSnapshotId(id)) return missingResponse();

  return storageResponse(async () => {
    const found = await findSnapshot(context.env.SNAPSHOTS, id, { head: true });
    if (!found) {
      const session = await readSession(context.request, context.env);
      const sameOrigin = context.request.headers.get("origin") === new URL(context.request.url).origin;
      if (!session || !sameOrigin) return missingResponse();
      const current = await readUserRecord(context.env.SNAPSHOTS, session.userKey);
      if (!current?.record.snapshots.some(entry => entry.id === id)) return missingResponse();
      await removeUserSnapshot(context.env.SNAPSHOTS, session.userKey, id);
      return json({ deleted: true, id });
    }

    const token = readDeleteToken(context.request);
    const matches = await tokenMatches(metadataHash(found.object), token);
    if (!matches) {
      const session = await readSession(context.request, context.env);
      const sameOrigin = context.request.headers.get("origin") === new URL(context.request.url).origin;
      // Only the object's stored owner can use a session; the origin is compulsory.
      if (!sameOrigin || !found.owned || !session || found.object.customMetadata?.owner !== session.userKey) {
        return json({ error: "unauthorized", message: "Delete token did not match." }, 401);
      }
    }

    await removeSnapshot(context.env.SNAPSHOTS, id);
    const owner = found.owned ? found.object.customMetadata?.owner : null;
    if (typeof owner === "string" && /^[a-f0-9]{64}$/.test(owner)) {
      await removeUserSnapshot(context.env.SNAPSHOTS, owner, id);
    }
    return json({ deleted: true, id });
  }, {deleting: true});
}

function missingResponse() {
  return json({ error: "not_found", message: "Snapshot not found." }, 404);
}
