import { acceptsHtml, securityHeaders } from "../_lib/security.js";
import { escapeForScriptJson, isSnapshotId } from "../../public/assets/schema.js";
import { deleteSnapshot } from "../_lib/snapshot-delete.js";
import { json, methodNotAllowed, requireBucket, routeId, storageResponse } from "../_lib/http.js";
import { findSnapshot } from "../_lib/store.js";
import { shareSummary } from "../_lib/share-summary.js";

export async function onRequestGet(context) {
  const missing = requireBucket(context.env);
  if (missing) return missing;
  const id = routeId(context.params);
  if (!isSnapshotId(id)) return notFound(context);

  return storageResponse(async () => {
    const found = await findSnapshot(context.env.SNAPSHOTS, id);
    if (!found) return notFound(context);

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
    const html = content.replace("<!--SNAPSHOT-->", () => shareSummary(raw, id) + embedded);
    return new Response(html, { status: 200, headers: successHeaders(id, found.expiresAt) });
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
  });
}

export function onRequestDelete(context) {
  return deleteSnapshot(context, routeId(context.params));
}

export async function onRequestHead(context) {
  const missing = requireBucket(context.env);
  if (missing) return new Response(null, { status: missing.status, headers: missing.headers });
  const id = routeId(context.params);
  if (!isSnapshotId(id)) return notFound(context, true);

  return storageResponse(async () => {
    const found = await findSnapshot(context.env.SNAPSHOTS, id, { head: true });
    return found
      ? new Response(null, { status: 200, headers: successHeaders(id, found.expiresAt) })
      : notFound(context, true);
  }, { head: true, request: context.request });
}

export function onRequest() {
  return methodNotAllowed("GET, HEAD, DELETE");
}

async function notFound(context, head = false) {
  if (acceptsHtml(context.request) && context.env && context.env.ASSETS && typeof context.env.ASSETS.fetch === "function") {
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
  return text("Snapshot not found.", 404, head);
}

function notFoundHtml(body = null) {
  return new Response(body, {
    status: 404,
    headers: securityHeaders({
      "content-type": "text/html; charset=utf-8",
      "cache-control": "private, no-store",
    }),
  });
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

function text(message, status, head = false) {
  return new Response(head ? null : message, {
    status,
    headers: securityHeaders({
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "no-store",
      "x-robots-tag": "noindex, nofollow",
    }),
  });
}

