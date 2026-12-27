import { agentsPage, consentPage, problemPage } from "./agent-pages.js";
import { CORS, preflight } from "./agent-http.js";
import { createGrant, endGrant, listGrants, readGrant, replaceGrant } from "./agent-grants.js";
import { json, methodNotAllowed, readBounded, requireBucket } from "./http.js";
import { CONNECT_PATH } from "./oauth.js";
import { securityHeaders } from "./security.js";
import { authConfigured, base64urlEncode, clearedCookie, openAs, readSession, readSignedCookie, sealAs, signedCookie } from "./session.js";
import { heldUsername } from "./usernames.js";
import { readUserRecord } from "./users.js";

/** Sign-in for assistants: xsnapshot as the OAuth 2.1 authorization server of its own MCP
 * endpoint. An app sends the person here, they sign in to their xsnapshot account as they
 * always do, and choose what the app may do with their own snapshots. The provider's tokens
 * play no part: the codes and tokens below are xsnapshot's and only name a stored grant.
 * The same design as VeigaPunk/xsnap `apps/worker/src/agent-auth.ts`, on R2.
 *
 * Sources: https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization
 *          https://claude.com/docs/connectors/building/authentication */
export const VIEW_SCOPE = "snapshots:read";
export const EDIT_SCOPE = "snapshots:edit";
const SCOPES = [VIEW_SCOPE, EDIT_SCOPE];

const CODE_MS = 60_000;
const ACCESS_MS = 60 * 60_000;
const REFRESH_MS = 90 * 24 * 60 * 60_000;
const CONSENT_MS = 10 * 60_000;
/** A client whose answer got lost, or that renews twice at once, may repeat the last renewal this long. */
const ROTATION_GRACE_MS = 60_000;
/** The request waits in a cookie during the sign-in, and a cookie holds about 4 KB. */
const REQUEST_COOKIE = "xs_connect";
const MAX_REQUEST_CHARS = 2_600;
const MAX_FORM_BYTES = 16 * 1024;
const MAX_REGISTRATION_BYTES = 8 * 1024;
const MAX_CLIENT_ID_CHARS = 1_200;
const CLIENT_DOCUMENT_MAX_BYTES = 16 * 1024;
const CLIENT_DOCUMENT_TIMEOUT_MS = 4_000;
const MAX_REDIRECT_URIS = 10;
const MAX_NAME_CHARS = 60;

const MCP_PATH = "/api/mcp";
export const RESOURCE_METADATA_PATH = "/.well-known/oauth-protected-resource";

const issuerOf = request => new URL(request.url).origin;
const resourceOf = request => `${issuerOf(request)}${MCP_PATH}`;

const answer = (body, status = 200) => json(body, status, CORS);
const refuse = (error, error_description, status = 400) => answer({ error, error_description }, status);

function open(context, methods) {
  const { request, env } = context;
  if (request.method === "OPTIONS") return preflight(methods.join(", "));
  if (!methods.includes(request.method)) return methodNotAllowed([...methods, "OPTIONS"].join(", "));
  if (!authConfigured(env)) return refuse("temporarily_unavailable", "Sign-in is not configured on this site.", 503);
  return requireBucket(env);
}

const unavailable = () => refuse("temporarily_unavailable", "Account storage is temporarily unavailable. Please try again.", 503);

// ---------- discovery ----------

/** `/.well-known/oauth-protected-resource[/api/mcp]` and `/.well-known/oauth-authorization-server`. */
export function metadata(context, server) {
  const refused = open(context, ["GET", "HEAD"]);
  if (refused) return refused;
  const issuer = issuerOf(context.request);
  return json(server ? {
    issuer,
    authorization_endpoint: `${issuer}${CONNECT_PATH}`, token_endpoint: `${issuer}/oauth/token`,
    registration_endpoint: `${issuer}/oauth/register`, revocation_endpoint: `${issuer}/oauth/revoke`,
    scopes_supported: SCOPES, response_types_supported: ["code"], response_modes_supported: ["query"],
    grant_types_supported: ["authorization_code", "refresh_token"], code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none"], revocation_endpoint_auth_methods_supported: ["none"],
    client_id_metadata_document_supported: true, authorization_response_iss_parameter_supported: true,
  } : {
    resource: resourceOf(context.request), authorization_servers: [issuer], scopes_supported: SCOPES,
    bearer_methods_supported: ["header"], resource_name: "xsnapshot",
  }, 200, { ...CORS, "cache-control": "public, max-age=3600" });
}

/** The header that makes an MCP client start the sign-in. */
export function challenge(request, problem) {
  return `Bearer ${problem ? `error="${problem}", ` : ""}resource_metadata="${issuerOf(request)}${RESOURCE_METADATA_PATH}${MCP_PATH}", scope="${SCOPES.join(" ")}"`;
}

// ---------- apps ----------

/** https anywhere, or http on the person's own computer, as the MCP specification requires. */
function readRedirect(value) {
  if (typeof value !== "string" || value.length > 500 || /[\s#\\]/.test(value)) return null;
  let url;
  try { url = new URL(value); } catch { return null; }
  // The host goes into a header and onto the consent page, so only plain host names pass.
  if (url.username || url.password || !/^[a-z0-9.-]+$/.test(url.hostname)) return null;
  return url.protocol === "https:" || (url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname)) ? url : null;
}

/** An exact match, except that an app on the person's computer may listen on any port (RFC 8252 7.3). */
function redirectAllowed(asked, registered) {
  if (registered.includes(asked)) return true;
  const portless = value => {
    const url = readRedirect(value);
    if (url?.protocol !== "http:") return null;
    url.port = "";
    return url.href;
  };
  const wanted = portless(asked);
  return wanted !== null && registered.some(uri => portless(uri) === wanted);
}

/** What an app calls itself, without characters that could disguise the text around it. */
function readName(value) {
  return typeof value === "string" ? [...value.replace(/\p{C}/gu, "").replace(/\s+/g, " ").trim()].slice(0, MAX_NAME_CHARS).join("") : "";
}

/** `POST /oauth/register` (RFC 7591). Nothing is stored: the client id itself holds what was registered. */
export async function register(context) {
  const refused = open(context, ["POST"]);
  if (refused) return refused;
  let body = null;
  try {
    const bytes = await readBounded(context.request.body, MAX_REGISTRATION_BYTES);
    if (bytes === null) return refuse("invalid_client_metadata", "The registration is larger than 8 KiB.", 413);
    body = JSON.parse(new TextDecoder().decode(bytes));
  } catch { /* refused below */ }
  if (!body || typeof body !== "object" || Array.isArray(body)) return refuse("invalid_client_metadata", "Send a JSON object.");
  const uris = Array.isArray(body.redirect_uris) ? body.redirect_uris : [];
  if (!uris.length || uris.length > MAX_REDIRECT_URIS || !uris.every(readRedirect)) {
    return refuse("invalid_redirect_uri", `Give 1 to ${MAX_REDIRECT_URIS} redirect_uris. Each must use https, or http on localhost or 127.0.0.1.`);
  }
  const name = readName(body.client_name);
  const clientId = await sealAs(context.env, "agent-client", { name, uris });
  if (clientId.length > MAX_CLIENT_ID_CHARS) return refuse("invalid_client_metadata", "The redirect_uris are too long together.");
  return answer({
    client_id: clientId, client_id_issued_at: Math.floor(Date.now() / 1000), ...(name ? { client_name: name } : {}), redirect_uris: uris,
    grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], token_endpoint_auth_method: "none",
  }, 201);
}

/** An app that names itself by the https address of its own description (Client ID Metadata Document). */
function readClientAddress(clientId, request) {
  if (!clientId.startsWith("https://") || clientId.length > 500 || /[\s#\\]/.test(clientId)) return null;
  let url;
  try { url = new URL(clientId); } catch { return null; }
  // A public host name only: no address, no port, no credentials, and not this site.
  if (url.href !== clientId || url.pathname === "/" || url.port || url.username || url.password) return null;
  if (!/^(?:[a-z0-9-]+\.)+[a-z][a-z0-9-]*$/.test(url.hostname) || /\.(?:local|localhost|internal|test|invalid)$/.test(url.hostname)) return null;
  return url.hostname === new URL(request.url).hostname || /(?:^|\.)xsnapshot\.app$/.test(url.hostname) ? null : url;
}

async function fetchClient(address) {
  try {
    const response = await fetch(address.href, { headers: { accept: "application/json" }, redirect: "manual", signal: AbortSignal.timeout(CLIENT_DOCUMENT_TIMEOUT_MS) });
    if (response.status !== 200) {
      await response.body?.cancel();
      return null;
    }
    const bytes = await readBounded(response.body, CLIENT_DOCUMENT_MAX_BYTES);
    const found = bytes && JSON.parse(new TextDecoder().decode(bytes));
    const method = found?.token_endpoint_auth_method;
    if (found?.client_id !== address.href || !Array.isArray(found.redirect_uris) || (method !== undefined && method !== "none")) return null;
    return { name: readName(found.client_name), redirectUris: found.redirect_uris.filter(readRedirect) };
  } catch {
    return null;
  }
}

async function findClient(clientId, { request, env }) {
  const address = readClientAddress(clientId, request);
  if (address) return fetchClient(address);
  const sealed = clientId.length <= MAX_CLIENT_ID_CHARS ? await openAs(env, "agent-client", clientId) : null;
  return Array.isArray(sealed?.uris) ? { name: readName(sealed.name), redirectUris: sealed.uris } : null;
}

// ---------- the person's decision ----------

/** A mistake in an authorization request, shown to the person because the app cannot be trusted yet. */
class RequestProblem extends Error {}

/** `GET|POST /oauth/authorize` */
export async function authorizeRoute(context) {
  const { request, env } = context;
  if (!["GET", "POST"].includes(request.method)) return methodNotAllowed("GET, POST");
  if (!authConfigured(env)) return problemPage("Sign-in is not configured on this site.", 503);
  const missing = requireBucket(env);
  if (missing) return missing;
  try {
    return request.method === "GET" ? await authorize(context) : await decide(context);
  } catch (error) {
    if (error instanceof RequestProblem) return problemPage(error.message);
    return problemPage("Account storage is temporarily unavailable. Please try again.", 503);
  }
}

/** Checks the request, signs the person in when needed, and asks them. Without a query it
 * continues the request that waited in the cookie while they signed in. */
async function authorize({ request, env }) {
  const own = new URL(request.url).search;
  const search = own || (await readSignedCookie(request, env, REQUEST_COOKIE))?.q;
  if (typeof search !== "string" || search === "") throw new RequestProblem("The request has expired. Start again from the app.");
  if (search.length > MAX_REQUEST_CHARS) throw new RequestProblem("The request is too long.");
  const params = new URLSearchParams(search);
  const once = name => {
    const values = params.getAll(name);
    if (values.length > 1) throw new RequestProblem(`${name} was sent twice.`);
    return values[0] ?? null;
  };
  const clientId = once("client_id") ?? "", redirectUri = once("redirect_uri") ?? "", redirect = readRedirect(redirectUri);
  const challengeValue = once("code_challenge") ?? "", resource = once("resource"), state = once("state");
  if (once("response_type") !== "code") throw new RequestProblem("response_type must be code.");
  if (!/^[A-Za-z0-9_-]{43}$/.test(challengeValue) || once("code_challenge_method") !== "S256") throw new RequestProblem("PKCE with S256 is required.");
  if (resource !== null && resource !== resourceOf(request)) throw new RequestProblem(`resource must be ${resourceOf(request)}.`);
  if (!redirect) throw new RequestProblem("redirect_uri must use https, or http on localhost or 127.0.0.1.");
  const asked = (once("scope") ?? SCOPES.join(" ")).split(" ");
  // Scopes this server does not know are left out; the token answer names what was granted.
  if (!SCOPES.some(scope => asked.includes(scope))) throw new RequestProblem(`scope must be ${SCOPES.join(" or ")}.`);

  // An app's description is fetched only for someone who is signed in, so this is no open fetcher.
  const session = await readSession(request, env);
  if (!session) {
    const cookie = await signedCookie(request, env, REQUEST_COOKIE, { q: search }, CONSENT_MS / 1000);
    if (!cookie) throw new RequestProblem("Sign-in needs https.");
    return redirectTo("/account?connect=1", cookie);
  }

  const client = await findClient(clientId, { request, env });
  if (!client) throw new RequestProblem("The app could not be identified. Remove xsnapshot from the app and add it again.");
  if (!redirectAllowed(redirectUri, client.redirectUris)) throw new RequestProblem("The app asked to return to an address it did not register.");
  const name = client.name || redirect.hostname;
  const canEdit = asked.includes(EDIT_SCOPE);
  const ticket = await sealAs(env, "agent-consent", {
    u: session.userKey, exp: Date.now() + CONSENT_MS, key: await hash(clientId), name, uri: redirectUri, state, challenge: challengeValue, canEdit,
  });
  const record = (await readUserRecord(env.SNAPSHOTS, session.userKey))?.record;
  return consentPage({
    ticket, name, canEdit, label: session.label, username: await heldUsername(env.SNAPSHOTS, session.userKey, record),
    host: redirect.hostname, returnOrigin: redirect.origin, local: redirect.protocol === "http:",
    publisher: readClientAddress(clientId, request)?.hostname ?? null,
  });
}

/** Forms are accepted from this site's own pages only; a missing Origin is refused too. */
const fromOwnPage = request => request.headers.get("origin") === issuerOf(request);

/** The answer of the consent page. */
async function decide({ request, env }) {
  const form = await readForm(request);
  const session = await readSession(request, env);
  const ticket = await openAs(env, "agent-consent", form?.get("request"));
  if (!fromOwnPage(request) || !session || !ticket || ticket.u !== session.userKey || !(ticket.exp > Date.now())) {
    throw new RequestProblem("This page has expired. Start again from the app.");
  }
  const back = new URL(ticket.uri);
  if (typeof ticket.state === "string") back.searchParams.set("state", ticket.state);
  back.searchParams.set("iss", issuerOf(request));
  const done = () => redirectTo(back.href, clearedCookie(request, REQUEST_COOKIE));
  const access = form.get("access");
  if (form.get("decision") !== "connect" || !["view", "edit"].includes(access)) {
    back.searchParams.set("error", "access_denied");
    return done();
  }
  const now = Date.now(), id = base64urlEncode(crypto.getRandomValues(new Uint8Array(16)));
  await createGrant(env.SNAPSHOTS, session.userKey, id, {
    client_key: ticket.key, client_name: ticket.name, redirect_host: back.hostname,
    scope: access === "edit" && ticket.canEdit === true ? SCOPES.join(" ") : VIEW_SCOPE,
    generation: 0, created_at: now, rotated_at: now, expires_at: now + CODE_MS,
  });
  back.searchParams.set("code", await sealAs(env, "agent-code", {
    u: session.userKey, id, exp: now + CODE_MS, key: ticket.key, uri: ticket.uri, challenge: ticket.challenge,
  }));
  return done();
}

function redirectTo(location, cookie) {
  const headers = securityHeaders({ location });
  if (cookie) headers.append("set-cookie", cookie);
  return new Response(null, { status: 303, headers });
}

// ---------- tokens ----------

async function hash(text) {
  return base64urlEncode(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))));
}

/** A small form body with no repeated field, or null. */
async function readForm(request) {
  if (!/^application\/x-www-form-urlencoded\s*(?:;|$)/i.test(request.headers.get("content-type") ?? "")) return null;
  const bytes = await readBounded(request.body, MAX_FORM_BYTES);
  if (bytes === null) return null;
  const form = new URLSearchParams(new TextDecoder().decode(bytes));
  const names = [...form.keys()];
  return new Set(names).size === names.length ? form : null;
}

async function tokenAnswer({ request, env }, u, id, { generation, scope }) {
  return answer({
    access_token: await sealAs(env, "agent-access", { u, id, exp: Date.now() + ACCESS_MS, aud: resourceOf(request) }),
    token_type: "Bearer", expires_in: ACCESS_MS / 1000,
    refresh_token: await sealAs(env, "agent-refresh", { u, id, generation }), scope,
  });
}

/** `POST /oauth/token`: a one-time code, or a refresh token, for the next pair of tokens. */
export async function token(context) {
  const refused = open(context, ["POST"]);
  if (refused) return refused;
  try { return await issue(context); } catch { return unavailable(); }
}

async function issue(context) {
  const { request, env } = context, bucket = env.SNAPSHOTS;
  const form = await readForm(request);
  if (!form) return refuse("invalid_request", "Send each field once, as application/x-www-form-urlencoded.");
  const key = await hash(form.get("client_id") ?? ""), resource = form.get("resource");
  if (resource !== null && resource !== resourceOf(request)) return refuse("invalid_target", `resource must be ${resourceOf(request)}.`);
  const now = Date.now();
  const renewed = grant => ({ ...grant, generation: grant.generation + 1, rotated_at: now, expires_at: now + REFRESH_MS });

  if (form.get("grant_type") === "authorization_code") {
    const code = await openAs(env, "agent-code", form.get("code"));
    if (!code || !(code.exp > now) || code.key !== key || code.uri !== form.get("redirect_uri")
      || code.challenge !== await hash(form.get("code_verifier") ?? "")) return refuse("invalid_grant", "The code is not valid. Connect again.");
    const current = await readGrant(bucket, code.u, code.id, now);
    if (current?.grant.generation === 0) {
      const next = renewed(current.grant);
      if (await replaceGrant(bucket, code.u, code.id, next, current.etag)) return tokenAnswer(context, code.u, code.id, next);
    }
    // A code that comes back was copied: end what it opened (OAuth 2.1 4.1.3).
    await endGrant(bucket, code.u, code.id);
    return refuse("invalid_grant", "The code was used before. Connect again.");
  }

  if (form.get("grant_type") === "refresh_token") {
    const refresh = await openAs(env, "agent-refresh", form.get("refresh_token"));
    if (!refresh) return refuse("invalid_grant", "The refresh token is not valid. Connect again.");
    let current = await readGrant(bucket, refresh.u, refresh.id, now);
    if (!current || current.grant.client_key !== key) return refuse("invalid_grant", "The connection has ended. Connect again.");
    if (current.grant.generation === refresh.generation) {
      const next = renewed(current.grant);
      if (await replaceGrant(bucket, refresh.u, refresh.id, next, current.etag)) return tokenAnswer(context, refresh.u, refresh.id, next);
      // The same client renewed twice at once: the other request won, so answer as for a repeat.
      current = await readGrant(bucket, refresh.u, refresh.id, now);
    }
    if (current && refresh.generation === current.grant.generation - 1 && now - current.grant.rotated_at < ROTATION_GRACE_MS) {
      return tokenAnswer(context, refresh.u, refresh.id, current.grant);
    }
    // An older token that comes back was copied, and nobody can tell by whom: end the connection.
    if (current) await endGrant(bucket, refresh.u, refresh.id);
    return refuse("invalid_grant", "The connection has ended. Connect again.");
  }
  return refuse("unsupported_grant_type", "grant_type must be authorization_code or refresh_token.");
}

/** `POST /oauth/revoke` (RFC 7009): either token ends the whole connection. Unknown tokens are no error. */
export async function revoke(context) {
  const refused = open(context, ["POST"]);
  if (refused) return refused;
  try {
    const value = (await readForm(context.request))?.get("token");
    if (!value) return refuse("invalid_request", "Send token as application/x-www-form-urlencoded.");
    const opened = await openAs(context.env, "agent-refresh", value) ?? await openAs(context.env, "agent-access", value);
    if (opened) await endGrant(context.env.SNAPSHOTS, opened.u, opened.id);
    return answer({});
  } catch { return unavailable(); }
}

/** Who an MCP request acts for, or null when its token is missing, foreign, expired or
 * disconnected: `{ userKey, canEdit, username, record }`. Throws on storage failure. */
export async function authenticate(request, env) {
  const value = /^Bearer +([A-Za-z0-9._-]{1,1000}) *$/i.exec(request.headers.get("authorization") ?? "")?.[1];
  const access = await openAs(env, "agent-access", value);
  if (!access || access.aud !== resourceOf(request) || !(access.exp > Date.now())) return null;
  const current = await readGrant(env.SNAPSHOTS, access.u, access.id);
  if (!current || current.grant.generation < 1) return null;
  const record = (await readUserRecord(env.SNAPSHOTS, access.u))?.record ?? { username: null, pins: { lkg: null, front: null }, snapshots: [] };
  return { userKey: access.u, canEdit: current.grant.scope.split(" ").includes(EDIT_SCOPE), record, username: await heldUsername(env.SNAPSHOTS, access.u, record) };
}

// ---------- the person's connections ----------

/** `/oauth/agents`: GET lists the connected apps and says how to connect one; POST disconnects one. */
export async function agentsRoute({ request, env }) {
  if (!["GET", "POST"].includes(request.method)) return methodNotAllowed("GET, POST");
  const missing = requireBucket(env);
  if (missing) return missing;
  try {
    const session = await readSession(request, env);
    if (request.method === "POST") {
      const form = await readForm(request);
      if (!fromOwnPage(request)) return json({ error: "origin_not_allowed", message: "Disconnect from this site's own page." }, 403);
      if (session && form?.get("id")) await endGrant(env.SNAPSHOTS, session.userKey, form.get("id"));
      return redirectTo("/oauth/agents");
    }
    return agentsPage({ resource: resourceOf(request), label: session?.label ?? null, grants: session ? await listGrants(env.SNAPSHOTS, session.userKey) : [] });
  } catch {
    return problemPage("Account storage is temporarily unavailable. Please try again.", 503);
  }
}
