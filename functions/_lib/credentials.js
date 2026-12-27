import { base64urlEncode, timingSafeEqual } from "./session.js";
import { isUserKey } from "./users.js";

// Password credentials for the "email" provider, stored beside the user
// records in the same bucket. A credential is keyed by the same userKey the
// session carries, so nothing here knows the email address itself beyond
// what the caller derived the key from. Only a PBKDF2 digest is stored:
// the password never reaches storage, and neither does a reversible form.

const ITERATIONS = 100_000;
const MIN_ITERATIONS = 1;
const MAX_ITERATIONS = 1_000_000; // a tampered record must not become a CPU trap
const SALT_BYTES = 16;
const HASH_BYTES = 32;
const MIN_PASSWORD = 12;
const MAX_PASSWORD = 128;
const encoder = new TextEncoder();

/** The password does not meet the length policy. */
export class PasswordPolicyError extends Error {
  constructor() {
    super("password does not meet the length policy");
    this.name = "PasswordPolicyError";
    this.code = "password_policy";
  }
}

/** A credential already exists for this userKey; creation never overwrites. */
export class CredentialExistsError extends Error {
  constructor() {
    super("credential already exists");
    this.name = "CredentialExistsError";
    this.code = "credential_exists";
  }
}

export function credentialKey(userKey) {
  if (!isUserKey(userKey)) throw new Error("unsafe user key");
  return `credentials/${userKey}.json`;
}

export async function credentialExists(bucket, userKey) {
  const object = await bucket.get(credentialKey(userKey));
  return object !== null;
}

/**
 * Stores a fresh credential for `userKey`. Throws PasswordPolicyError when
 * the password is outside the length policy and CredentialExistsError when
 * one is already stored (checked, then re-checked by the conditional put,
 * so a racing registration cannot overwrite the first credential).
 */
export async function createCredential(bucket, userKey, password) {
  checkPassword(password);
  const key = credentialKey(userKey);
  if (await credentialExists(bucket, userKey)) throw new CredentialExistsError();
  const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  const hash = await derive(password, salt, ITERATIONS);
  const record = {
    v: 1,
    algo: "PBKDF2-SHA256",
    iterations: ITERATIONS,
    salt: base64urlEncode(salt),
    hash: base64urlEncode(hash),
    created_at: new Date().toISOString(),
  };
  const written = await bucket.put(key, JSON.stringify(record), {
    onlyIf: new Headers({ "if-none-match": "*" }),
    httpMetadata: { contentType: "application/json; charset=utf-8" },
  });
  if (written === null) throw new CredentialExistsError();
  return record;
}

/**
 * True only when `password` reproduces the stored digest. Unknown accounts,
 * malformed records and wrong passwords all answer false; an unknown account
 * still pays the derivation cost against a fixed salt, so the timing of the
 * answer does not say whether the account exists.
 */
export async function verifyCredential(bucket, userKey, password) {
  if (typeof password !== "string" || password.length === 0 || password.length > MAX_PASSWORD) return false;
  const record = await readRecord(bucket, userKey);
  if (!record) {
    await derive(password, new Uint8Array(SALT_BYTES), ITERATIONS);
    return false;
  }
  const candidate = await derive(password, record.salt, record.iterations);
  return timingSafeEqual(base64urlEncode(candidate), base64urlEncode(record.hash));
}

function checkPassword(password) {
  if (typeof password !== "string" || password.length < MIN_PASSWORD || password.length > MAX_PASSWORD) {
    throw new PasswordPolicyError();
  }
}

/** The stored record with decoded bytes, or null when absent or malformed. */
async function readRecord(bucket, userKey) {
  const object = await bucket.get(credentialKey(userKey));
  if (!object) return null;
  let data;
  try { data = JSON.parse(await object.text()); } catch { return null; }
  if (data === null || typeof data !== "object" || Array.isArray(data)) return null;
  if (data.v !== 1 || data.algo !== "PBKDF2-SHA256") return null;
  if (!Number.isSafeInteger(data.iterations) || data.iterations < MIN_ITERATIONS || data.iterations > MAX_ITERATIONS) return null;
  const salt = base64urlDecodeBytes(data.salt);
  const hash = base64urlDecodeBytes(data.hash);
  if (!salt || salt.length !== SALT_BYTES || !hash || hash.length !== HASH_BYTES) return null;
  return { iterations: data.iterations, salt, hash };
}

async function derive(password, salt, iterations) {
  const key = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations },
    key,
    HASH_BYTES * 8,
  );
  return new Uint8Array(bits);
}

/** Decoded bytes, or null on malformed base64url. */
function base64urlDecodeBytes(text) {
  if (typeof text !== "string" || !/^[A-Za-z0-9_-]*$/.test(text)) return null;
  try {
    const binary = atob(text.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (text.length % 4)) % 4));
    return Uint8Array.from(binary, char => char.charCodeAt(0));
  } catch {
    return null;
  }
}

/** For account deletion. A provider account has no credential, and then this does nothing. */
export async function deleteCredential(bucket, userKey) {
  await bucket.delete(credentialKey(userKey));
}
