import { isSnapshotId } from "../../public/assets/schema.js";
import { HISTORY_LIMIT } from "./store.js";

const USER_KEY = /^[a-f0-9]{64}$/;

export function userRecordKey(userKey) {
  if (typeof userKey !== "string" || !USER_KEY.test(userKey)) throw new Error("unsafe user key");
  return `users/${userKey}.json`;
}

function timestamp(value) {
  if (typeof value !== "string" || !value) return null;
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? null : parsed;
}

function isEntry(entry) {
  return entry !== null && typeof entry === "object" && !Array.isArray(entry)
    && isSnapshotId(entry.id) && timestamp(entry.published_at) !== null
    && timestamp(entry.expires_at) !== null && typeof entry.snapshot_id === "string"
    && typeof entry.host === "string";
}

function emptyRecord(provider, now) {
  return { v: 1, provider, created_at: now.toISOString(), snapshots: [] };
}

function sortedEntries(record, now) {
  return record.snapshots
    .filter(entry => timestamp(entry.expires_at) > now.getTime())
    .sort((a, b) => timestamp(b.published_at) - timestamp(a.published_at));
}

/** Reading never repairs storage. A malformed record is an empty account, not raw data. */
export async function readUserRecord(bucket, userKey, { now = new Date() } = {}) {
  const object = await bucket.get(userRecordKey(userKey));
  if (!object) return null;
  let stored;
  try { stored = JSON.parse(await object.text()); } catch { return { record: emptyRecord("", now), etag: object.etag }; }
  if (stored === null || typeof stored !== "object" || Array.isArray(stored)
    || stored.v !== 1 || typeof stored.provider !== "string" || !stored.provider
    || timestamp(stored.created_at) === null || !Array.isArray(stored.snapshots)
    || !stored.snapshots.every(isEntry)) return { record: emptyRecord("", now), etag: object.etag };
  return {
    record: { ...stored, snapshots: sortedEntries(stored, now) },
    etag: object.etag,
  };
}

async function mutate(bucket, identity, now, change) {
  userRecordKey(identity.userKey);
  const key = userRecordKey(identity.userKey);
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const current = await readUserRecord(bucket, identity.userKey, { now });
    const record = current ? current.record : emptyRecord(identity.provider || "", now);
    const before = current ? record.snapshots.slice() : [];
    if (identity.provider) record.provider = identity.provider;
    const result = change(record);
    if (JSON.stringify(before) === JSON.stringify(record.snapshots)) return { ...result, record };
    const onlyIf = current ? { etagMatches: current.etag } : new Headers({ "if-none-match": "*" });
    const written = await bucket.put(key, JSON.stringify(record), {
      onlyIf, httpMetadata: { contentType: "application/json; charset=utf-8" },
    });
    if (written !== null) return { ...result, record };
  }
  throw new Error("user record conflict");
}

/** Rotation is committed by this write before its caller deletes any object. */
export function addUserSnapshot(bucket, identity, entry, { now = new Date() } = {}) {
  if (!isEntry(entry)) throw new Error("invalid snapshot list entry");
  return mutate(bucket, identity, now, record => {
    const rotated = [];
    if (record.snapshots.some(item => item.id === entry.id)) return { rotated };
    record.snapshots.push(entry);
    record.snapshots = sortedEntries(record, now);
    while (record.snapshots.length > HISTORY_LIMIT) rotated.push(record.snapshots.pop());
    return { rotated };
  });
}

export function removeUserSnapshot(bucket, userKey, id, { now = new Date() } = {}) {
  if (!isSnapshotId(id)) throw new Error("unsafe snapshot id");
  return mutate(bucket, { userKey, provider: "" }, now, record => {
    const index = record.snapshots.findIndex(item => item.id === id);
    const removed = index === -1 ? null : record.snapshots.splice(index, 1)[0];
    return { removed };
  });
}

/** ETag-conditional clear followed by physical record removal. R2 cannot
 * condition its delete; a concurrent publication after the successful clear is
 * the documented residual window. Never delete after a failed conditional put.
 */
export async function deleteUserRecord(bucket, userKey, { etag } = {}) {
  const key = userRecordKey(userKey);
  if (etag === undefined || etag === null) {
    await bucket.delete(key);
    return true;
  }
  const written = await bucket.put(key, JSON.stringify({
    v: 1, provider: "", created_at: new Date(0).toISOString(), snapshots: [],
  }), {
    onlyIf: { etagMatches: etag },
    httpMetadata: { contentType: "application/json; charset=utf-8" },
  });
  if (written === null) return false;
  await bucket.delete(key);
  return true;
}
