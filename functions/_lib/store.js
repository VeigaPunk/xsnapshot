import { isSnapshotId, sha256Hex } from "../../public/assets/schema.js";

export function objectKey(id) {
  if (!isSnapshotId(id)) throw new Error("unsafe snapshot id");
  return `snapshots/${id}.json`;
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

export async function putSnapshot(bucket, id, text, data, token, conditional = false) {
  const tokenSha = await sha256Hex(token);
  return bucket.put(objectKey(id), text, {
    ...(conditional ? { onlyIf: new Headers({ 'if-none-match': '*' }) } : {}),
    httpMetadata: { contentType: "application/json; charset=utf-8" },
    customMetadata: {
      token_sha256: tokenSha,
      payload_sha256: await sha256Hex(text),
      schema: "xsnapshot/v1",
      snapshot_id: String(data.snapshot_id).slice(0, 128),
      created_at: new Date().toISOString(),
    },
  });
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

