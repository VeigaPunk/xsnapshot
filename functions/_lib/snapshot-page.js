import { acceptsHtml, securityHeaders } from "./security.js";
import { escapeForScriptJson } from "../../public/assets/schema.js";
import { json } from "./http.js";
import { shareSummary } from "./share-summary.js";
import { renderSheet } from "../../public/assets/agent-sheet.js";

const MARKDOWN = "text/markdown; charset=utf-8";
const PLAIN = "text/plain; charset=utf-8";

/** One stored snapshot served at `path`: `/s/<id>` or a username address.
 * Page or sheet by `.md` or `Accept`, with the same headers on every path. */
export async function serveSnapshot(context, found, id, { path, sheetPath, head = false }) {
  const sheet = sheetPath || wantsSheet(context.request);
  if (head) {
    const headers = sheet ? sheetHeaders(id, found.expiresAt, { vary: !sheetPath }) : successHeaders(id, found.expiresAt);
    return new Response(null, { status: 200, headers });
  }
  const origin = new URL(context.request.url).origin;
  if (sheet) return sheetResponse(found, id, origin, path, { vary: !sheetPath });
  return pageResponse(context, found, id, origin, path);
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

/** The designed 404 for browsers, a short text answer for everyone else. */
export async function notFound(context, head = false, sheetPath = false) {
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

/** The sheet goes to a client that does not accept HTML, or that names
 * `text/markdown` at least as strongly as `text/html`. Browsers never name it. */
export function wantsSheet(request) {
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
async function sheetResponse(found, id, origin, path, { vary }) {
  const raw = await found.object.text();
  const data = parseRecord(raw);
  if (data) {
    try {
      const body = renderSheet(data, { id, origin, path, expiresAt: found.expiresAt || "" });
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

/** The viewer page, with the brief sheet in its no-JavaScript block. The
 * address it was asked for travels on the app root for the viewer to show. */
async function pageResponse(context, found, id, origin, path) {
  const raw = await found.object.text();
  const shell = await loadShell(context);
  const embedded = `<script type="application/json" id="xsnapshot-data">${escapeForScriptJson(raw)}</script>`;
  if (!shell.includes("<!--SNAPSHOT-->")) {
    return json({
      error: "viewer_template",
      message: "view.html is missing the snapshot marker.",
    }, 500);
  }
  const attributes = [
    ...(found.expiresAt ? [`data-expires="${htmlAttribute(found.expiresAt)}"`] : []),
    `data-share-id="${htmlAttribute(id)}"`,
    `data-share-path="${htmlAttribute(path)}"`,
  ].join(" ");
  const content = shell.replace(/<main id="xsnapshot-app"([^>]*)>/, (_, rest) => `<main id="xsnapshot-app" ${attributes}${rest}>`);
  const html = content.replace("<!--SNAPSHOT-->", () => shareSummary(briefSheet(raw, id, origin, path, found.expiresAt), id, path) + embedded);
  return new Response(html, { status: 200, headers: successHeaders(id, found.expiresAt) });
}

/** The stored record as an object, or null when it is not a JSON object. */
function parseRecord(raw) {
  let data;
  try { data = JSON.parse(raw); } catch { return null; }
  return data && typeof data === "object" && !Array.isArray(data) ? data : null;
}

function briefSheet(raw, id, origin, path, expiresAt) {
  const data = parseRecord(raw);
  if (!data) return null;
  try {
    return renderSheet(data, { id, origin, path, expiresAt: expiresAt || "", brief: true });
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

export function text(message, status, head = false, extra = {}) {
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
