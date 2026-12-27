import { securityHeaders } from "./security.js";
import {
  PROVIDER_IDS,
  authConfigured,
  base64urlDecodeText,
  base64urlEncode,
  cleanLabel,
  clearedCookie,
  cookiesAllowed,
  readSignedCookie,
  sessionSetCookie,
  signedCookie,
  timingSafeEqual,
  userKeyFor,
} from "./session.js";

const FLOW_COOKIE = "xs_oauth";
const FLOW_SECONDS = 10 * 60;
const PROVIDER_TIMEOUT_MS = 10_000;
const MAX_PROVIDER_BODY = 64 * 1024;
/** `/oauth/authorize` continues the request of an assistant that waits in a cookie (agent-auth.js). */
export const CONNECT_PATH = "/oauth/authorize";
const RETURN_PATHS = ["/", "/account", CONNECT_PATH];
const RANDOM_TOKEN = /^[A-Za-z0-9_-]{43}$/;
const GOOGLE_ISSUERS = ["https://accounts.google.com", "accounts.google.com"];
const NEUTRAL_LABELS = Object.freeze({ google: "Google account", github: "GitHub account", x: "X account", kimi: "Kimi account" });

class ProviderFailure extends Error {}

const PROVIDERS = {
  google: {
    required: ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"],
    settings: env => ({
      clientId: env.GOOGLE_CLIENT_ID,
      clientSecret: env.GOOGLE_CLIENT_SECRET,
      authorizeUrl: "https://accounts.google.com/o/oauth2/v2/auth",
      tokenUrl: "https://oauth2.googleapis.com/token",
      scope: "openid email",
    }),
    identity: async (settings, token) => googleIdentity(settings, token),
  },
  github: {
    required: ["GITHUB_CLIENT_ID", "GITHUB_CLIENT_SECRET"],
    settings: env => ({
      clientId: env.GITHUB_CLIENT_ID,
      clientSecret: env.GITHUB_CLIENT_SECRET,
      authorizeUrl: "https://github.com/login/oauth/authorize",
      tokenUrl: "https://github.com/login/oauth/access_token",
      scope: "",
    }),
    async identity(settings, token) {
      const user = await userInfo("https://api.github.com/user", token, {
        accept: "application/vnd.github+json",
        "user-agent": "xsnapshot.app",
      });
      const login = cleanLabel(user.login);
      return { subject: stableId(user.id), label: login ? `@${login}` : "" };
    },
  },
  x: {
    required: ["X_CLIENT_ID", "X_CLIENT_SECRET"],
    settings: env => ({
      clientId: env.X_CLIENT_ID,
      clientSecret: env.X_CLIENT_SECRET,
      authorizeUrl: "https://x.com/i/oauth2/authorize",
      tokenUrl: "https://api.x.com/2/oauth2/token",
      scope: "users.read tweet.read",
      basicAuth: true,
    }),
    async identity(settings, token) {
      const body = await userInfo("https://api.x.com/2/users/me", token);
      const data = isObject(body.data) ? body.data : {};
      const username = cleanLabel(data.username);
      return { subject: stableId(data.id), label: username ? `@${username}` : "" };
    },
  },
  kimi: {
    required: ["KIMI_CLIENT_ID", "KIMI_CLIENT_SECRET", "KIMI_AUTHORIZE_URL", "KIMI_TOKEN_URL", "KIMI_USERINFO_URL"],
    settings(env) {
      const urls = [env.KIMI_AUTHORIZE_URL, env.KIMI_TOKEN_URL, env.KIMI_USERINFO_URL];
      if (!urls.every(allowedProviderUrl)) return null;
      return {
        clientId: env.KIMI_CLIENT_ID,
        clientSecret: env.KIMI_CLIENT_SECRET,
        authorizeUrl: env.KIMI_AUTHORIZE_URL,
        tokenUrl: env.KIMI_TOKEN_URL,
        userinfoUrl: env.KIMI_USERINFO_URL,
        scope: nonEmpty(env.KIMI_SCOPE) ? env.KIMI_SCOPE : "",
        subjectField: nonEmpty(env.KIMI_SUBJECT_FIELD) ? env.KIMI_SUBJECT_FIELD : "sub",
        labelField: nonEmpty(env.KIMI_LABEL_FIELD) ? env.KIMI_LABEL_FIELD : "name",
      };
    },
    async identity(settings, token) {
      const user = await userInfo(settings.userinfoUrl, token);
      const field = name => (Object.hasOwn(user, name) ? user[name] : undefined);
      const label = field(settings.labelField);
      return { subject: stableId(field(settings.subjectField)), label: typeof label === "string" ? label : "" };
    },
  },
};

export function enabledProviders(env) {
  return PROVIDER_IDS.filter(provider => providerSettings(env, provider) !== null);
}

function providerSettings(env, provider) {
  if (!authConfigured(env) || !PROVIDER_IDS.includes(provider)) return null;
  const definition = PROVIDERS[provider];
  if (!definition) return null;
  if (!definition.required.every(name => nonEmpty(env[name]))) return null;
  return definition.settings(env);
}

/** `GET /auth/:provider` */
export async function startSignIn(request, env, provider) {
  const settings = providerSettings(env, provider);
  if (!settings || !cookiesAllowed(request)) return redirect("/account?auth=unavailable");
  const requested = new URL(request.url).searchParams.get("return");
  const returnPath = RETURN_PATHS.includes(requested) ? requested : "/account";
  const state = randomToken();
  const verifier = randomToken();
  const flow = await signedCookie(request, env, FLOW_COOKIE, { s: state, v: verifier, p: provider, r: returnPath }, FLOW_SECONDS);
  const target = new URL(settings.authorizeUrl);
  const query = target.searchParams;
  query.set("response_type", "code");
  query.set("client_id", settings.clientId);
  query.set("redirect_uri", redirectUri(request, provider));
  query.set("state", state);
  query.set("code_challenge", await challengeFor(verifier));
  query.set("code_challenge_method", "S256");
  if (settings.scope) query.set("scope", settings.scope);
  // RFC 3986 query separators use %20; URLSearchParams emits form-style '+' instead.
  target.search = target.search.replace(/\+/g, "%20");
  return redirect(target.href, [flow]);
}

/** `GET /auth/:provider/callback` */
export async function finishSignIn(request, env, provider) {
  const clearFlow = clearedCookie(request, FLOW_COOKIE);
  let connecting = "";
  const fail = (outcome = "failed") => redirect(`/account?${connecting}auth=${outcome}`, [clearFlow]);
  try {
    const settings = providerSettings(env, provider);
    if (!settings) return fail();
    const flow = await readFlow(request, env);
    if (!flow || flow.p !== provider) return fail();
    if (flow.r === CONNECT_PATH) connecting = "connect=1&";
    const query = new URL(request.url).searchParams;
    if (!timingSafeEqual(query.get("state"), flow.s)) return fail();
    const error = query.get("error");
    if (error !== null) return fail(error === "access_denied" ? "denied" : "failed");
    const code = query.get("code");
    if (!code || code.length > 2048) return fail();

    const token = await exchangeCode(settings, code, flow.v, redirectUri(request, provider));
    const { subject, label } = await PROVIDERS[provider].identity(settings, token);
    if (!subject) return fail();
    const clean = cleanLabel(label) || NEUTRAL_LABELS[provider];
    const session = await sessionSetCookie(request, env, { userKey: await userKeyFor(provider, subject), provider, label: clean });
    if (!session) return fail();
    return redirect(flow.r, [session, clearFlow]);
  } catch {
    // Provider answers and errors are never logged or echoed.
    return fail();
  }
}

async function readFlow(request, env) {
  const flow = await readSignedCookie(request, env, FLOW_COOKIE);
  if (!flow || !RANDOM_TOKEN.test(flow.s) || !RANDOM_TOKEN.test(flow.v)) return null;
  if (!PROVIDER_IDS.includes(flow.p) || !RETURN_PATHS.includes(flow.r)) return null;
  return flow;
}

async function exchangeCode(settings, code, verifier, redirect) {
  const form = new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: redirect, code_verifier: verifier });
  const headers = { accept: "application/json", "content-type": "application/x-www-form-urlencoded" };
  if (settings.basicAuth) {
    headers.authorization = `Basic ${btoa(`${settings.clientId}:${settings.clientSecret}`)}`;
  } else {
    form.set("client_id", settings.clientId);
    form.set("client_secret", settings.clientSecret);
  }
  return providerJson(settings.tokenUrl, { method: "POST", headers, body: form.toString() });
}

async function userInfo(url, token, headers = {}) {
  if (!nonEmpty(token.access_token)) throw new ProviderFailure();
  return providerJson(url, { method: "GET", headers: { accept: "application/json", ...headers, authorization: `Bearer ${token.access_token}` } });
}

async function googleIdentity(settings, token) {
  if (typeof token.id_token !== "string") throw new ProviderFailure();
  const parts = token.id_token.split(".");
  if (parts.length !== 3) throw new ProviderFailure();
  const header = JSON.parse(base64urlDecodeText(parts[0]));
  if (!isObject(header) || header.alg !== "RS256") throw new ProviderFailure();
  const claims = JSON.parse(base64urlDecodeText(parts[1]));
  if (!isObject(claims) || !GOOGLE_ISSUERS.includes(claims.iss)) throw new ProviderFailure();
  const audience = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (audience.length !== 1 || audience[0] !== settings.clientId) throw new ProviderFailure();
  if (claims.azp !== undefined && claims.azp !== settings.clientId) throw new ProviderFailure();
  if (typeof claims.exp !== "number" || claims.exp <= Date.now() / 1000) throw new ProviderFailure();
  // OIDC Core 3.1.3.7(6): the direct TLS token response authenticates Google; do not forward this token elsewhere.
  return { subject: stableId(claims.sub), label: claims.email_verified === true && typeof claims.email === "string" ? claims.email : "" };
}

/** Any non-success, redirect, oversized or non-object JSON answer is a failure. */
async function providerJson(url, init) {
  const response = await fetch(url, { ...init, redirect: "manual", signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS) });
  if (!response.ok) throw new ProviderFailure();
  const declared = Number(response.headers.get("content-length"));
  if (declared > MAX_PROVIDER_BODY) {
    await response.body?.cancel();
    throw new ProviderFailure();
  }
  if (!response.body) throw new ProviderFailure();
  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let length = 0, text = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > MAX_PROVIDER_BODY) { await reader.cancel(); throw new ProviderFailure(); }
    // Decode only after the byte limit has been checked for this chunk.
    text += decoder.decode(value, { stream: true });
  }
  text += decoder.decode();
  const body = JSON.parse(text);
  if (!isObject(body) || Object.hasOwn(body, "error")) throw new ProviderFailure();
  return body;
}

function redirect(location, cookies = []) {
  const headers = securityHeaders({ location });
  for (const cookie of cookies) if (cookie) headers.append("set-cookie", cookie);
  return new Response(null, { status: 302, headers });
}

function redirectUri(request, provider) {
  return `${new URL(request.url).origin}/auth/${provider}/callback`;
}

function randomToken() {
  return base64urlEncode(crypto.getRandomValues(new Uint8Array(32)));
}

async function challengeFor(verifier) {
  return base64urlEncode(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
}

function allowedProviderUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || (url.protocol === "http:" && (url.hostname === "127.0.0.1" || url.hostname === "localhost"));
  } catch {
    return false;
  }
}

function stableId(value) {
  if (typeof value === "string" && value.length > 0 && value.length <= 256) return value;
  if (Number.isSafeInteger(value) && value >= 0) return String(value);
  return "";
}

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function nonEmpty(value) {
  return typeof value === "string" && value.length > 0;
}
