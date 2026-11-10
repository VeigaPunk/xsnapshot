import { isSnapshotId } from "../../public/assets/schema.js";
import { USERNAME_SHAPE } from "../../public/assets/username.js";
import { HISTORY_LIMIT } from "./store.js";

const USER_KEY = /^[a-f0-9]{64}$/;
export const PIN_NAMES = ["lkg", "front"];

export function isUserKey(value) {
  return typeof value === "string" && USER_KEY.test(value);
}

export function userRecordKey(userKey) {
  if (!isUserKey(userKey)) throw new Error("unsafe user key");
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
    && typeof entry.host === "string"
    && (entry.captured_at === undefined || typeof entry.captured_at === "string");
}

function emptyRecord(provider, now) {
  return { v: 1, provider, created_at: now.toISOString(), username: null, pins: noPins(), snapshots: [] };
}

function noPins() {
  return { lkg: null, front: null };
}

function sortedEntries(record, now) {
  return record.snapshots
    .filter(entry => timestamp(entry.expires_at) > now.getTime())
    .sort((a, b) => timestamp(b.published_at) - timestamp(a.published_at));
}

/** A pointer survives only while its id is in the list it points into. */
function listedPins(pins, snapshots) {
  const result = noPins();
  if (!pins || typeof pins !== "object" || Array.isArray(pins)) return result;
  for (const name of PIN_NAMES) {
    if (isSnapshotId(pins[name]) && snapshots.some(entry => entry.id === pins[name])) result[name] = pins[name];
  }
  return result;
}

function pinnedIds(record) {
  return new Set(PIN_NAMES.map(name => record.pins?.[name]).filter(Boolean));
}

/** The stored form: no `username` or `pins` keys while they are unset. */
function stored(record) {
  const { username, pins, ...rest } = record;
  return {
    ...rest,
    ...(username ? { username } : {}),
    ...(pins && PIN_NAMES.some(name => pins[name]) ? { pins } : {}),
  };
}

/** Reading never repairs storage. A malformed record is an empty account, not raw data.
 * A malformed username or pointer reads as unset; the list stays. */
export async function readUserRecord(bucket, userKey, { now = new Date() } = {}) {
  const object = await bucket.get(userRecordKey(userKey));
  if (!object) return null;
  let data;
  try { data = JSON.parse(await object.text()); } catch { return { record: emptyRecord("", now), etag: object.etag }; }
  if (data === null || typeof data !== "object" || Array.isArray(data)
    || data.v !== 1 || typeof data.provider !== "string" || !data.provider
    || timestamp(data.created_at) === null || !Array.isArray(data.snapshots)
    || !data.snapshots.every(isEntry)) return { record: emptyRecord("", now), etag: object.etag };
  const snapshots = sortedEntries(data, now);
  return {
    record: {
      ...data,
      username: typeof data.username === "string" && USERNAME_SHAPE.test(data.username) ? data.username : null,
      pins: listedPins(data.pins, snapshots),
      snapshots,
    },
    etag: object.etag,
  };
}

function signature(record) {
  return JSON.stringify([record.snapshots, record.username, record.pins]);
}

/** Reads, applies `change`, and writes against the read's ETag; up to three tries.
 * `change` may return `{ abort }` to stop without writing. */
async function mutate(bucket, identity, now, change) {
  const key = userRecordKey(identity.userKey);
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const current = await readUserRecord(bucket, identity.userKey, { now });
    const record = current ? current.record : emptyRecord(identity.provider || "", now);
    const before = current ? signature(record) : null;
    if (identity.provider) record.provider = identity.provider;
    const result = change(record) || {};
    if (result.abort) return { ...result, record };
    record.pins = listedPins(record.pins, record.snapshots);
    if (before === signature(record)) return { ...result, record };
    if (!current && !record.provider) return { ...result, record };
    const onlyIf = current ? { etagMatches: current.etag } : new Headers({ "if-none-match": "*" });
    const written = await bucket.put(key, JSON.stringify(stored(record)), {
      onlyIf, httpMetadata: { contentType: "application/json; charset=utf-8" },
    });
    if (written !== null) return { ...result, record };
  }
  throw new Error("user record conflict");
}

/** Rotation is committed by this write before its caller deletes any object.
 * A snapshot a pointer names is never the one rotated out: the oldest without one goes. */
export function addUserSnapshot(bucket, identity, entry, { now = new Date() } = {}) {
  if (!isEntry(entry)) throw new Error("invalid snapshot list entry");
  return mutate(bucket, identity, now, record => {
    const rotated = [];
    if (record.snapshots.some(item => item.id === entry.id)) return { rotated };
    record.snapshots.push(entry);
    record.snapshots = sortedEntries(record, now);
    const pinned = pinnedIds(record);
    while (record.snapshots.length > HISTORY_LIMIT) {
      let index = record.snapshots.length - 1;
      while (index >= 0 && pinned.has(record.snapshots[index].id)) index -= 1;
      if (index < 0) break;
      rotated.push(record.snapshots.splice(index, 1)[0]);
    }
    return { rotated };
  });
}

/** Removes the entry and any pointer to it. */
export function removeUserSnapshot(bucket, userKey, id, { now = new Date() } = {}) {
  if (!isSnapshotId(id)) throw new Error("unsafe snapshot id");
  return mutate(bucket, { userKey, provider: "" }, now, record => {
    const index = record.snapshots.findIndex(item => item.id === id);
    const removed = index === -1 ? null : record.snapshots.splice(index, 1)[0];
    return { removed };
  });
}

/** Sets the record's username (or null) and returns the one it replaced. */
export function setUserUsername(bucket, identity, username, { now = new Date() } = {}) {
  if (username !== null && !USERNAME_SHAPE.test(username)) throw new Error("unsafe username");
  return mutate(bucket, identity, now, record => {
    const previous = record.username;
    record.username = username;
    return { previous };
  });
}

/** Sets the given pointers; each id must be in the list. `{ error }` when one is not. */
export function setUserPins(bucket, identity, pins, { now = new Date() } = {}) {
  for (const name of Object.keys(pins)) {
    if (!PIN_NAMES.includes(name) || (pins[name] !== null && !isSnapshotId(pins[name]))) throw new Error("unsafe pin");
  }
  return mutate(bucket, identity, now, record => {
    for (const name of Object.keys(pins)) {
      if (pins[name] !== null && !record.snapshots.some(entry => entry.id === pins[name])) return { abort: true, error: "snapshot_not_listed" };
    }
    record.pins = { ...record.pins, ...pins };
    return {};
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
