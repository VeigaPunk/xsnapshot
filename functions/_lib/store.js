import { isSnapshotId, sha256Hex } from "../../public/assets/schema.js";

export const RETENTION_DAYS = { anonymous: 30, owned: 180 };
export const HISTORY_LIMIT = 10;
const DAY_MS = 24 * 60 * 60 * 1000;

export function objectKey(id) {
  if (!isSnapshotId(id)) throw new Error("unsafe snapshot id");
  return `snapshots/${id}.json`;
}

function ownedObjectKey(id) {
  if (!isSnapshotId(id)) throw new Error("unsafe snapshot id");
  return `owned/${id}.json`;
}

function expiresAt(object) {
  const metadata = object && object.customMetadata ? object.customMetadata : {};
  const value = metadata.expires_at || metadata.expiresat;
  if (typeof value !== "string" || !value) return null;
  const timestamp = Date.parse(value);
  return Number.isNaN(timestamp) ? null : { value: new Date(timestamp).toISOString(), timestamp };
}

export function createId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function createToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/g, "");
}

export async function findSnapshot(bucket, id, { head = false } = {}) {
  for (const [key, owned] of [[ownedObjectKey(id), true], [objectKey(id), false]]) {
    const object = head && typeof bucket.head === "function"
      ? await bucket.head(key)
      : await bucket.get(key);
    if (!object) continue;
    const expiry = expiresAt(object);
    if (expiry && expiry.timestamp <= Date.now()) {
      try { await bucket.delete(key); } catch { /* Expiry cleanup is best-effort. */ }
      return null;
    }
    return { object, key, owned, expiresAt: expiry ? expiry.value : null };
  }
  return null;
}

export async function putSnapshot(bucket, id, text, data, token, { conditional = false, owner = null, now = new Date() } = {}) {
  const owned = owner !== null;
  const expires = new Date(now.getTime() + RETENTION_DAYS[owned ? "owned" : "anonymous"] * DAY_MS).toISOString();
  const tokenSha = await sha256Hex(token);
  return bucket.put(owned ? ownedObjectKey(id) : objectKey(id), text, {
    ...(conditional ? { onlyIf: new Headers({ 'if-none-match': '*' }) } : {}),
    httpMetadata: { contentType: "application/json; charset=utf-8" },
    customMetadata: {
      token_sha256: tokenSha,
      payload_sha256: await sha256Hex(text),
      schema: "xsnapshot/v1",
      snapshot_id: String(data.snapshot_id).slice(0, 128),
      created_at: now.toISOString(),
      expires_at: expires,
      ...(owned ? { owner } : {}),
    },
  });
}

export async function removeSnapshot(bucket, id) {
  await Promise.all([bucket.delete(ownedObjectKey(id)), bucket.delete(objectKey(id))]);
}

export function metadataHash(object) {
  const meta = object && object.customMetadata ? object.customMetadata : {};
  return meta.token_sha256 || meta.tokensha256 || "";
}

export async function tokenMatches(storedHash, token) {
  if (typeof storedHash !== "string" || storedHash.length !== 64) return false;
  if (typeof token !== "string" || token.length === 0 || token.length > 256) return false;
  const actual = await sha256Hex(token);
  return timingSafeEqual(storedHash, actual);
}

function timingSafeEqual(left, right) {
  if (left.length !== right.length) return false;
  let diff = 0;
  for (let i = 0; i < left.length; i += 1) diff |= left.charCodeAt(i) ^ right.charCodeAt(i);
  return diff === 0;
}

