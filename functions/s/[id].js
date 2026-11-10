import { acceptsHtml, securityHeaders } from "../_lib/security.js";
import { escapeForScriptJson, isSnapshotId } from "../../public/assets/schema.js";
import { deleteSnapshot } from "../_lib/snapshot-delete.js";
import { json, methodNotAllowed, requireBucket, routeId, storageResponse } from "../_lib/http.js";
import { findSnapshot } from "../_lib/store.js";
import { shareSummary } from "../_lib/share-summary.js";
import { renderSheet } from "../../public/assets/agent-sheet.js";

const MARKDOWN = "text/markdown; charset=utf-8";
const PLAIN = "text/plain; charset=utf-8";

export async function onRequestGet(context) {
  const missing = requireBucket(context.env);
  if (missing) return missing;
  const { id, sheetPath } = sheetTarget(context.params);
  if (!isSnapshotId(id)) return notFound(context, false, sheetPath);

  return storageResponse(async () => {
    const found = await findSnapshot(context.env.SNAPSHOTS, id);
    if (!found) return notFound(context, false, sheetPath);
    const origin = new URL(context.request.url).origin;
    if (sheetPath || wantsSheet(context.request)) return sheetResponse(found, id, origin, { vary: !sheetPath });
    return pageResponse(context, found, id, origin);
  }, {request: context.request});
}

function successHeaders(id, expiresAt = null) {
  return securityHeaders({
    "content-type": "text/html; charset=utf-8",
    "cache-control": "private, no-store",
    "x-content-type-options": "nosniff",
    "x-robots-tag": "noindex, nofollow",
    "referrer-policy": "no-referrer",
    "link": `</api/snapshots/${id}>; rel="alternate"; type="application/json"`,
    ...(expiresAt ? { "x-snapshot-expires": expiresAt } : {}),
    "vary": "Accept",
  });
}

function sheetHeaders(id, expiresAt = null, { vary = false, contentType = MARKDOWN } = {}) {
  return securityHeaders({
    "content-type": contentType,
    "cache-control": "private, no-store",
    "x-content-type-options": "nosniff",
    "x-robots-tag": "noindex, nofollow",
    "referrer-policy": "no-referrer",
    "link": `</api/snapshots/${id}>; rel="alternate"; type="application/json"`,
    ...(expiresAt ? { "x-snapshot-expires": expiresAt } : {}),
    ...(vary ? { "vary": "Accept" } : {}),
  });
}

export function onRequestDelete(context) {
  return deleteSnapshot(context, routeId(context.params));
}

export async function onRequestHead(context) {
  const missing = requireBucket(context.env);
  if (missing) return new Response(null, { status: missing.status, headers: missing.headers });
  const { id, sheetPath } = sheetTarget(context.params);
  if (!isSnapshotId(id)) return notFound(context, true, sheetPath);

  return storageResponse(async () => {
    const found = await findSnapshot(context.env.SNAPSHOTS, id, { head: true });
    if (!found) return notFound(context, true, sheetPath);
    const headers = sheetPath || wantsSheet(context.request)
      ? sheetHeaders(id, found.expiresAt, { vary: !sheetPath })
      : successHeaders(id, found.expiresAt);
    return new Response(null, { status: 200, headers });
  }, { head: true, request: context.request });
}

export function onRequest() {
  return methodNotAllowed("GET, HEAD, DELETE");
}

async function notFound(context, head = false, sheetPath = false) {
  if (!sheetPath && !wantsSheet(context.request) && context.env && context.env.ASSETS && typeof context.env.ASSETS.fetch === "function") {
    if (head) return notFoundHtml();
    for (const path of ["/404.html", "/404"]) {
      try {
        const url = new URL(path, context.request.url);
        const response = await context.env.ASSETS.fetch(new Request(url, {
          method: "GET",
          headers: { accept: "text/html" },
        }));
        if (response.ok) return notFoundHtml(await response.text());
      } catch {
        // Keep non-visual clients usable if the static document is unavailable.
      }
    }
  }
  return text("Snapshot not found.", 404, head, sheetPath ? {} : { vary: "Accept" });
}

function notFoundHtml(body = null) {
  return new Response(body, {
    status: 404,
    headers: securityHeaders({
      "content-type": "text/html; charset=utf-8",
      "cache-control": "private, no-store",
      "vary": "Accept",
    }),
  });
}

/** The raw route segment, split into the snapshot id and the `.md` sheet form. */
function sheetTarget(params) {
  const segment = routeId(params);
  const sheetPath = typeof segment === "string" && segment.endsWith(".md");
  return { id: sheetPath ? segment.slice(0, -3) : segment, sheetPath };
}

/** The sheet goes to a client that does not accept HTML, or that names
 * `text/markdown` at least as strongly as `text/html`. Browsers never name it. */
function wantsSheet(request) {
  if (!acceptsHtml(request)) return true;
  const quality = wanted => {
    let best = -1;
    for (const part of (request.headers.get("accept") || "").split(",")) {
      const [type, ...parameters] = part.trim().toLowerCase().split(";");
      if (type.trim() !== wanted) continue;
      const q = parameters.map(parameter => /^\s*q\s*=\s*([0-9.]+)\s*$/.exec(parameter)).find(Boolean);
      const value = q ? Number(q[1]) : 1;
      if (Number.isFinite(value)) best = Math.max(best, value);
    }
    return best;
  };
  const markdown = quality("text/markdown");
  return markdown > 0 && markdown >= quality("text/html");
}

/** Plain text for clients that asked for the sheet or cannot read HTML. */
async function sheetResponse(found, id, origin, { vary }) {
  const raw = await found.object.text();
  const data = parseRecord(raw);
  if (data) {
    try {
      const body = renderSheet(data, { id, origin, expiresAt: found.expiresAt || "" });
      return new Response(body, { status: 200, headers: sheetHeaders(id, found.expiresAt, { vary }) });
    } catch {
      // A record the renderer rejects still has its JSON behind the link.
    }
  }
  return new Response(`This snapshot could not be rendered as a sheet. The stored JSON is at ${origin}/api/snapshots/${id}\n`, {
    status: 200,
    headers: sheetHeaders(id, found.expiresAt, { vary, contentType: PLAIN }),
  });
}

/** The viewer page, with the brief sheet in its no-JavaScript block. */
async function pageResponse(context, found, id, origin) {
  const raw = await found.object.text();
  const shell = await loadShell(context);
  const embedded = `<script type="application/json" id="xsnapshot-data">${escapeForScriptJson(raw)}</script>`;
  if (!shell.includes("<!--SNAPSHOT-->")) {
    return json({
      error: "viewer_template",
      message: "view.html is missing the snapshot marker.",
    }, 500);
  }
  const content = found.expiresAt
    ? shell.replace(/<main id="xsnapshot-app"([^>]*)>/, (_, attributes) => `<main id="xsnapshot-app" data-expires="${htmlAttribute(found.expiresAt)}"${attributes}>`)
    : shell;
  const html = content.replace("<!--SNAPSHOT-->", () => shareSummary(briefSheet(raw, id, origin, found.expiresAt), id) + embedded);
  return new Response(html, { status: 200, headers: successHeaders(id, found.expiresAt) });
}

/** The stored record as an object, or null when it is not a JSON object. */
function parseRecord(raw) {
  let data;
  try { data = JSON.parse(raw); } catch { return null; }
  return data && typeof data === "object" && !Array.isArray(data) ? data : null;
}

function briefSheet(raw, id, origin, expiresAt) {
  const data = parseRecord(raw);
  if (!data) return null;
  try {
    return renderSheet(data, { id, origin, expiresAt: expiresAt || "", brief: true });
  } catch {
    return null;
  }
}

async function loadShell(context) {
  if (context.env && context.env.ASSETS && typeof context.env.ASSETS.fetch === "function") {
    try {
      const url = new URL("/view.html", context.request.url);
      const response = await context.env.ASSETS.fetch(new Request(url, { method: "GET" }));
      if (response.ok) return response.text();
    } catch {
      // Fall through to the inline shell.
    }
  }
  return fallbackShell();
}

function fallbackShell() {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex">
  <title>Snapshot · xsnapshot</title>
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <link rel="stylesheet" href="/assets/tokens.css">
  <link rel="stylesheet" href="/assets/base.css">
  <link rel="stylesheet" href="/assets/viewer.css">
  <link rel="stylesheet" href="/assets/workbench.css">
</head>
<body>
  <header class="topbar">
    <a class="brand" href="/" aria-label="xsnapshot home" translate="no"><b>x</b>snapshot<i class="brand-cursor" aria-hidden="true"></i></a>
    <nav aria-label="Viewer navigation"><a class="button" href="/#share">Open a snapshot</a></nav>
  </header>
  <section class="wrap viewer-heading" aria-labelledby="viewer-heading-title">
    <div>
      <p class="eyebrow"><span class="signal" aria-hidden="true"></span><span data-viewer-mode>Shared snapshot · unlisted</span></p>
      <h1 id="viewer-heading-title">This setup<span class="tuck">,</span><br> <em>in context<span class="tuck">.</span></em></h1>
    </div>
  </section>
  <main id="xsnapshot-app" class="wrap viewer"></main>
  <!--SNAPSHOT-->
  <script type="module" src="/assets/viewer.js"></script>
</body>
</html>`;
}

function htmlAttribute(value) {
  return String(value).replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
}

function text(message, status, head = false, extra = {}) {
  return new Response(head ? null : message, {
    status,
    headers: securityHeaders({
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "no-store",
      "x-robots-tag": "noindex, nofollow",
      ...extra,
    }),
  });
}

