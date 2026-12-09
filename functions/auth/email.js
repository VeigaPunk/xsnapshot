import { json, methodNotAllowed, requireBucket } from "../_lib/http.js";
import { storageFailed } from "../_lib/account-request.js";
import { authConfigured, sessionSetCookie, userKeyFor } from "../_lib/session.js";
import {
  CredentialExistsError,
  PasswordPolicyError,
  createCredential,
  verifyCredential,
} from "../_lib/credentials.js";
import { checkAndBump } from "../_lib/ratelimit.js";

// Email + password sign-in: POST /auth/email with { action, email, password }.
// This is a pre-session endpoint, so it cannot use accountMutation (which
// requires a session); it keeps the same posture by hand — exactly this
// origin, a small JSON object body, and generic answers that never say
// whether an email is registered. Registration creates only the credential:
// the user record is created lazily on first use, exactly as for OAuth
// identities (finishSignIn issues the session and nothing else).

const PROVIDER = "email";
const MAX_BODY = 1024;
const MAX_EMAIL = 254;
const RATE_SCOPE = "email-auth";
const RATE_LIMIT = 10;
const RATE_WINDOW_SECS = 15 * 60;
const EMAIL_SHAPE = /^[^\s@]{1,64}@[^\s@]{1,253}\.[^\s@]{1,63}$/;

export async function onRequestPost(context) {
  const { request, env } = context;
  if (request.headers.get("origin") !== new URL(request.url).origin) {
    return json({ error: "origin_not_allowed", message: "Sign in from this site's own pages." }, 403);
  }
  const missing = requireBucket(env);
  if (missing) return missing;
  if (!authConfigured(env)) return authUnavailable();

  const body = await readBody(request);
  if (body.response) return body.response;
  const { action, email, password } = body.data;
  if (action !== "register" && action !== "login") {
    return json({ error: "invalid_action", message: "Send action \"register\" or \"login\"." }, 400);
  }
  if (typeof email !== "string") {
    return json({ error: "invalid_email", message: "Send a valid email address." }, 400);
  }
  const address = normalizeEmail(email);
  const bucket = env.SNAPSHOTS;

  // Throttle before any credential work, per address and per source IP.
  // Both counters bump on every attempt so neither can be probed for free.
  const ip = request.headers.get("cf-connecting-ip") || "unknown";
  const byEmail = await checkAndBump(bucket, RATE_SCOPE, address, RATE_LIMIT, RATE_WINDOW_SECS);
  const byIp = await checkAndBump(bucket, RATE_SCOPE, ip, RATE_LIMIT, RATE_WINDOW_SECS);
  if (!byEmail.allowed || !byIp.allowed) {
    const retry = Math.max(byEmail.retryAfterSecs, byIp.retryAfterSecs);
    return json(
      { error: "rate_limited", message: "Too many attempts. Please wait and try again." },
      429,
      { "retry-after": String(retry) },
    );
  }

  if (!validEmail(address)) {
    return action === "register"
      ? json({ error: "invalid_email", message: "Send a valid email address." }, 400)
      : invalidCredentials();
  }

  const userKey = await userKeyFor(PROVIDER, address);
  try {
    if (action === "register") {
      await createCredential(bucket, userKey, password);
    } else if (!await verifyCredential(bucket, userKey, password)) {
      return invalidCredentials();
    }
  } catch (error) {
    if (error instanceof PasswordPolicyError) {
      return json({ error: "password_policy", message: "Use a password of 12 to 128 characters." }, 400);
    }
    if (error instanceof CredentialExistsError) {
      return json({ error: "email_unavailable", message: "This email cannot be registered." }, 409);
    }
    return storageFailed();
  }

  const cookie = await sessionSetCookie(request, env, { userKey, provider: PROVIDER, label: address });
  if (!cookie) return authUnavailable();
  return json({ signed_in: true, provider: PROVIDER }, 200, { "set-cookie": cookie });
}

export function onRequest() {
  return methodNotAllowed("POST");
}

function authUnavailable() {
  return json({ error: "auth_unavailable", message: "Email sign-in is not available." }, 503);
}

/** Unknown email and wrong password are the same answer, by design. */
function invalidCredentials() {
  return json({ error: "invalid_credentials", message: "Email or password is incorrect." }, 401);
}

function normalizeEmail(value) {
  return value.trim().toLowerCase();
}

function validEmail(address) {
  return address.length >= 3 && address.length <= MAX_EMAIL
    && !/[\u0000-\u001f\u007f]/.test(address)
    && EMAIL_SHAPE.test(address);
}

/** A small JSON object body, read with the same discipline as account-request.js. */
async function readBody(request) {
  const type = (request.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  if (type !== "application/json") {
    return { response: json({ error: "unsupported_media_type", message: "Send application/json." }, 415) };
  }
  const tooLarge = () => ({ response: json({ error: "too_large", message: "The request body is too large." }, 413) });
  if (Number(request.headers.get("content-length") || "0") > MAX_BODY) return tooLarge();
  let bytes;
  try { bytes = await readCapped(request); } catch {
    return { response: json({ error: "body_read", message: "Request body could not be read." }, 400) };
  }
  if (bytes === null) return tooLarge();
  let data;
  try {
    data = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    return { response: json({ error: "invalid_json", message: "Body is not JSON." }, 400) };
  }
  if (data === null || typeof data !== "object" || Array.isArray(data)) {
    return { response: json({ error: "invalid_json", message: "Send a JSON object." }, 400) };
  }
  return { data };
}

/** The body's bytes, or null as soon as it passes MAX_BODY. */
async function readCapped(request) {
  const reader = request.body?.getReader();
  if (!reader) return new Uint8Array(0);
  const chunks = [];
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > MAX_BODY) {
      try { await reader.cancel(); } catch { /* already closed */ }
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return bytes;
}
