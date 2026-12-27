import { sha256Hex } from "../../public/assets/schema.js";

// Provider order everywhere: google, github, x, kimi.
export const PROVIDER_IDS = Object.freeze(["google", "github", "x", "kimi", "email"]);

const SESSION_COOKIE = "xs_session";
const SESSION_SECONDS = 30 * 24 * 60 * 60;
const MAX_COOKIE_VALUE = 4096;
const MAX_LABEL = 64;
const COOKIE_VALUE = /^v1\.([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]{43})$/;
const encoder = new TextEncoder();

export function authConfigured(env) {
  return typeof env?.SESSION_SECRET === "string" && env.SESSION_SECRET.length >= 32;
}

export async function readSession(request, env) {
  const payload = await readSignedCookie(request, env, SESSION_COOKIE);
  if (!payload || typeof payload.u !== "string" || !/^[0-9a-f]{64}$/.test(payload.u)) return null;
  if (!PROVIDER_IDS.includes(payload.p) || !isCleanLabel(payload.n)) return null;
  return { userKey: payload.u, provider: payload.p, label: payload.n };
}

export async function sessionSetCookie(request, env, { userKey, provider, label }) {
  const clean = cleanLabel(label);
  if (typeof userKey !== "string" || !/^[0-9a-f]{64}$/.test(userKey) || !PROVIDER_IDS.includes(provider) || !clean) {
    throw new TypeError("invalid session identity");
  }
  return signedCookie(request, env, SESSION_COOKIE, { u: userKey, p: provider, n: clean }, SESSION_SECONDS);
}

export function sessionClearCookie(request) {
  return clearedCookie(request, SESSION_COOKIE);
}

export function userKeyFor(provider, subject) {
  return sha256Hex(`${provider}:${subject}`);
}

/** At most 64 characters, control characters removed; empty when unusable. */
export function cleanLabel(value) {
  if (typeof value !== "string") return "";
  return Array.from(value.replace(/[\u0000-\u001f\u007f-\u009f]/g, "")).slice(0, MAX_LABEL).join("");
}

function isCleanLabel(value) {
  return typeof value === "string" && value.length > 0 && cleanLabel(value) === value;
}

/** `__Host-` and Secure on https; the plain name only for http on loopback; otherwise no cookie. */
function cookieTarget(request, name) {
  const url = new URL(request.url);
  if (url.protocol === "https:") return { name: `__Host-${name}`, secure: true };
  if (url.protocol === "http:" && (url.hostname === "127.0.0.1" || url.hostname === "localhost")) return { name, secure: false };
  return null;
}

export function cookiesAllowed(request) {
  return cookieTarget(request, SESSION_COOKIE) !== null;
}

function serialize(target, value, maxAge) {
  return `${target.name}=${value}; Max-Age=${maxAge}; Path=/; HttpOnly; SameSite=Lax${target.secure ? "; Secure" : ""}`;
}

/** Signs `payload` plus an `exp` claim; null when this request may not carry cookies. */
export async function signedCookie(request, env, name, payload, lifetimeSeconds) {
  const target = cookieTarget(request, name);
  if (!target) return null;
  if (!authConfigured(env)) throw new Error("SESSION_SECRET is not configured");
  const exp = Math.floor(Date.now() / 1000) + lifetimeSeconds;
  const body = `v1.${base64urlEncode(encoder.encode(JSON.stringify({ ...payload, exp })))}`;
  return serialize(target, `${body}.${await sign(env.SESSION_SECRET, body)}`, lifetimeSeconds);
}

export function clearedCookie(request, name) {
  const target = cookieTarget(request, name);
  return target ? serialize(target, "", 0) : null;
}

/** Verified, unexpired payload object or null. Never throws. */
export async function readSignedCookie(request, env, name) {
  try {
    if (!authConfigured(env)) return null;
    const target = cookieTarget(request, name);
    if (!target) return null;
    const value = cookieValue(request.headers.get("cookie"), target.name);
    if (value === null || value.length > MAX_COOKIE_VALUE) return null;
    const parts = COOKIE_VALUE.exec(value);
    if (!parts) return null;
    const expected = await sign(env.SESSION_SECRET, `v1.${parts[1]}`);
    if (!timingSafeEqual(expected, parts[2])) return null;
    const payload = JSON.parse(base64urlDecodeText(parts[1]));
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) return null;
    if (!Number.isSafeInteger(payload.exp) || payload.exp <= Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}

function cookieValue(header, name) {
  if (!header) return null;
  for (const part of header.split(";")) {
    const at = part.indexOf("=");
    if (at !== -1 && part.slice(0, at).trim() === name) return part.slice(at + 1).trim();
  }
  return null;
}

/** A sealed value for one purpose. `label` is part of the signature, so a value sealed
 * for one use never opens as another, nor as one of the cookies above. */
export async function sealAs(env, label, payload) {
  if (!authConfigured(env)) throw new Error("SESSION_SECRET is not configured");
  const body = base64urlEncode(encoder.encode(JSON.stringify(payload)));
  return `${body}.${await sign(env.SESSION_SECRET, `xsnapshot:${label}:${body}`)}`;
}

/** The payload of `sealAs`, or null. Never throws. */
export async function openAs(env, label, value) {
  try {
    const parts = typeof value === "string" && value.length <= 4096 && /^([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]{43})$/.exec(value);
    if (!parts || !authConfigured(env)) return null;
    if (!timingSafeEqual(await sign(env.SESSION_SECRET, `xsnapshot:${label}:${parts[1]}`), parts[2])) return null;
    const payload = JSON.parse(base64urlDecodeText(parts[1]));
    return payload && typeof payload === "object" && !Array.isArray(payload) ? payload : null;
  } catch {
    return null;
  }
}

async function sign(secret, body) {
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return base64urlEncode(new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(body))));
}

export function timingSafeEqual(left, right) {
  if (typeof left !== "string" || typeof right !== "string" || left.length !== right.length) return false;
  let diff = 0;
  for (let i = 0; i < left.length; i += 1) diff |= left.charCodeAt(i) ^ right.charCodeAt(i);
  return diff === 0;
}

export function base64urlEncode(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Throws on malformed base64url or invalid UTF-8. */
export function base64urlDecodeText(text) {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) throw new Error("malformed base64url");
  const binary = atob(text.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (text.length % 4)) % 4));
  return new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(binary, char => char.charCodeAt(0)));
}
