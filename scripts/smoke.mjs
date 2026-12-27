/**
 * Contract check against a running `wrangler pages dev`.
 *   npm run dev
 *   npm run smoke
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { localOrigin } from "../test-support/local-origin.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const base = (process.env.XSNAPSHOT_BASE || localOrigin()).replace(/\/$/, "");
const fixturePath = join(root, "public/fixtures/sample-snapshot.json");
const fixtureText = readFileSync(fixturePath, "utf8");
const fixture = JSON.parse(fixtureText);

let failed = 0;

function check(name, ok, detail = "") {
  if (ok) {
    console.log(`ok  ${name}`);
    return;
  }
  failed += 1;
  console.error(`FAIL ${name}${detail ? `: ${detail}` : ""}`);
}

async function request(path, options = {}) {
  const response = await fetch(`${base}${path}`, options);
  const text = await response.text();
  let json = null;
  try { json = JSON.parse(text); } catch { json = null; }
  return { response, text, json };
}

const index = await request("/");
check("landing install line", index.response.ok && index.text.includes("curl -fsSL https://xsnapshot.app/install.sh | bash"));
check("landing names the collector", index.text.includes("github.com/VeigaPunk/xsnapshot-pc"));

const demo = await request("/view.html?demo=1");
check("demo shell", demo.response.ok && demo.text.includes('id="xsnapshot-app"') && demo.text.includes("/fixtures/sample-snapshot.json") === false);
check("demo does not embed the fixture", !demo.text.includes('"hostname": "checkpoint"'));

const sample = await request("/fixtures/sample-snapshot.json");
check("fixture is served", sample.response.ok && sample.json && sample.json.schema === "xsnapshot/v1");

const install = await request("/install.sh");
check("install.sh is served", install.response.ok && install.text.includes("xsnapshot-pc") && install.text.includes("Nothing was uploaded."));

for (const [path, status, type] of [
  ["/", 200, "text/html"],
  ["/view.html", 308, null],
  ["/view?demo=1", 200, "text/html"],
  ["/recover", 200, "text/html"],
  ["/recover.html", 308, null],
  ["/install.sh", 200, "text/plain"],
  ["/robots.txt", 200, "text/plain"],
  ["/llms.txt", 200, "text/plain"],
  ["/api/openapi.json", 200, "application/json"],
  ["/favicon.svg", 200, "image/svg+xml"],
  ["/assets/base.css", 200, "text/css"],
  ["/fixtures/sample-snapshot.json", 200, "application/json"],
]) {
  const result = await request(path, { redirect: "manual" });
  check(`route ${path}`, result.response.status === status && (type === null || (result.response.headers.get("content-type") || "").includes(type)));
}

// Without SESSION_SECRET, as in plain local dev, there is no sign-in for assistants either.
const discovery = await request("/.well-known/oauth-protected-resource/api/mcp");
const assistant = await request("/api/mcp", { method: "POST", body: "{}" });
check("assistants are pointed at the sign-in", discovery.response.status === 200
  ? discovery.json?.resource === `${base}/api/mcp` && assistant.response.status === 401 && (assistant.response.headers.get("www-authenticate") || "").includes("resource_metadata=")
  : discovery.response.status === 503 && assistant.response.status === 503);

// A shared link is useless to an agent that honours robots.txt if the paths are disallowed.
const robots = await request("/robots.txt");
check("robots.txt lets agents fetch shared links and the raw JSON", !/^\s*Disallow:\s*\/(s|api)(\/|\s|$)/mi.test(robots.text));

const missingId = "0".repeat(32);
const unknownPath = "/nope";
const missingPage = await request(`/s/${missingId}`, {headers: {accept: "text/html"}});
check("browser missing share is designed 404", missingPage.response.status === 404
  && missingPage.text.includes('id="status-content"')
  && missingPage.response.headers.get("content-type") === "text/html; charset=utf-8"
  && !missingPage.text.includes(missingId)
  && (missingPage.response.headers.get("cache-control") || "").includes("no-store")
  && (missingPage.response.headers.get("x-robots-tag") || "").includes("noindex")
  && missingPage.response.headers.get("x-content-type-options") === "nosniff");
const nonHtmlMissing = await request(`/s/${missingId}`, {headers: {accept: "*/*"}});
check("non-html missing share retains plain representation", nonHtmlMissing.response.status === 404 && nonHtmlMissing.text === "Snapshot not found.");
const notFound = await request(unknownPath, {headers: {accept: "text/html"}});
check("unknown route is a real designed 404", notFound.response.status === 404
  && notFound.text.includes('id="status-content"')
  && !notFound.text.includes(unknownPath)
  && notFound.text.includes('<meta name="robots" content="noindex, nofollow">')
  && Boolean(notFound.response.headers.get("content-security-policy"))
  && (notFound.response.headers.get("content-type") || "").includes("text/html"));

for (const href of ["/view?demo=1", "/recover"]) {
  check(`designed 404 links to clean URL ${href}`, notFound.text.includes(`href="${href}"`));
}

for (const method of ["GET", "HEAD", "POST", "DELETE", "PUT", "PATCH", "OPTIONS"]) {
  for (const path of ["/api/", "/api/nope", "/api/nope/deeper", `/api/snapshots/${missingId}/x`]) {
    const result = await request(path, { method, headers: { accept: "text/html" } });
    check(`${method} ${path} is a protected JSON 404`, result.response.status === 404
      && result.response.headers.get("content-type") === "application/json; charset=utf-8"
      && result.response.headers.get("cache-control") === "no-store"
      && (result.response.headers.get("x-robots-tag") || "").includes("noindex")
      && Boolean(result.response.headers.get("content-security-policy"))
      && (method === "HEAD" ? result.text === "" : result.json?.error === "not_found"
        && typeof result.json?.message === "string" && result.json.message.length > 0));
  }
}

for (const [path, method, allow] of [
  ["/api/snapshots", "PATCH", "POST"],
  [`/api/snapshots/${missingId}`, "PUT", "GET, HEAD, DELETE"],
  [`/s/${missingId}`, "POST", "GET, HEAD, DELETE"],
]) {
  const result = await request(path, { method });
  check(`${method} ${path} rejects with Allow`, result.response.status === 405
    && result.response.headers.get("allow") === allow
    && result.json?.error === "method_not_allowed"
    && typeof result.json?.message === "string" && result.json.message.length > 0);
}
for (const [path, expected] of [["/api/snapshots", 405], [`/api/snapshots/${missingId}`, 404]]) {
  const result = await request(path);
  check(`JSON error includes code and message ${path}`, result.response.status === expected
    && typeof result.json?.error === "string"
    && typeof result.json?.message === "string" && result.json.message.length > 0);
}

const collection = await request("/api/snapshots");
check("no public index", collection.response.status === 405);

const foreign = await request("/api/snapshots", {
  method: "POST", headers: {"content-type": "application/json", origin: "https://elsewhere.invalid"}, body: fixtureText,
});
check("foreign browser publication rejected", foreign.response.status === 403 && foreign.json.error === "origin_not_allowed");
const plain = await request("/api/snapshots", {
  method: "POST", headers: {"content-type": "text/plain"}, body: fixtureText,
});
check("publication requires JSON", plain.response.status === 415 && plain.json.error === "unsupported_media_type");
const foreignDelete = await request(`/api/snapshots/${"ab".repeat(16)}`, {
  method: "DELETE", headers: {origin: "https://elsewhere.invalid"},
});
check("foreign browser deletion rejected", foreignDelete.response.status === 403 && foreignDelete.json.error === "origin_not_allowed");

const badSchema = await request("/api/snapshots", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ ...fixture, schema: "xsnapshot/v2" }),
});
check("unknown schema rejected", badSchema.response.status === 400 && badSchema.json.error === "schema_mismatch");

const pem = JSON.stringify({
  ...fixture,
  notes: ["-----BEGIN OPENSSH PRIVATE KEY-----\nabc\n-----END OPENSSH PRIVATE KEY-----"],
});
const leaked = await request("/api/snapshots", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: pem,
});
check("private key rejected", leaked.response.status === 400 && leaked.json.error === "private_key");

const me = await request("/api/me");
check("account endpoint reports signed out", me.response.status === 200
 && me.json?.signed_in === false && Array.isArray(me.json.providers)
 && (me.response.headers.get("cache-control") || "").includes("no-store"));
const account = await request("/account");
check("account page is served", account.response.status === 200
 && (account.response.headers.get("content-type") || "").includes("text/html"));

const published = await request("/api/snapshots", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: fixtureText,
});
check("anonymous publication carries owner flag", published.json.owner === false && !("rotated_id" in published.json));
check("publish returns id and token", published.response.status === 201
  && /^[0-9a-f]{32}$/.test(published.json.id)
  && typeof published.json.delete_token === "string"
  && published.json.delete_token.length >= 40
  && published.json.path === `/s/${published.json.id}`);
check("publish returns a 30-day expiry", typeof published.json.expires_at === "string"
  && new Date(published.json.expires_at).getTime() - Date.now() >= 29 * 24 * 60 * 60 * 1000
  && new Date(published.json.expires_at).getTime() - Date.now() <= 30 * 24 * 60 * 60 * 1000);

const id = published.json.id;
const token = published.json.delete_token;
const stored = await request(`/api/snapshots/${id}`);
check("stored bytes match the upload", stored.response.status === 200 && stored.text === fixtureText);
check("stored response is unlisted", (stored.response.headers.get("x-robots-tag") || "").includes("noindex"));
check("raw JSON returns its expiry", stored.response.headers.get("x-snapshot-expires") === published.json.expires_at);
const sheet = await request(`/s/${id}`, { headers: { accept: "*/*" } });
check("non-html share is the markdown sheet", sheet.response.status === 200
  && sheet.response.headers.get("content-type") === "text/markdown; charset=utf-8"
  && sheet.text.startsWith("# xsnapshot of")
  && (sheet.response.headers.get("vary") || "").toLowerCase().includes("accept")
  && sheet.response.headers.get("x-snapshot-expires") === published.json.expires_at);
const sheetFile = await request(`/s/${id}.md`);
check(".md share is the markdown sheet", sheetFile.response.status === 200
  && sheetFile.response.headers.get("content-type") === "text/markdown; charset=utf-8"
  && sheetFile.text.startsWith("# xsnapshot of")
  && sheetFile.response.headers.get("x-snapshot-expires") === published.json.expires_at);

const page = await request(`/s/${id}`, { headers: { accept: "text/html" } });
check("viewer contains the snapshot", page.response.status === 200
  && page.response.headers.get("content-type").includes("text/html")
  && page.text.includes("checkpoint")
  && page.text.includes("xsnapshot/v1")
  && page.text.includes('id="xsnapshot-data"'));
check("delete token is not in the page", !page.text.includes(token));
check("shared page exposes its expiry", page.response.headers.get("x-snapshot-expires") === published.json.expires_at
  && page.text.includes(`id="xsnapshot-app" data-expires="${published.json.expires_at}"`));

const hostile = JSON.parse(fixtureText);
hostile.notes = ["</script><b>owned</b>"];
const hostileBody = JSON.stringify(hostile);
const hostilePost = await request("/api/snapshots", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: hostileBody,
});
check("hostile snapshot stored", hostilePost.response.status === 201);
const hostilePage = await request(`/s/${hostilePost.json.id}`, { headers: { accept: "text/html" } });
check("script payload cannot break out", hostilePage.text.includes("\\u003c/script") && !hostilePage.text.includes("<b>owned"));

const missing = await request(`/api/snapshots/${"ab".repeat(16)}`);
check("missing id is 404", missing.response.status === 404);
const badId = await request("/api/snapshots/not-an-id");
check("unguessable id shape", badId.response.status === 404);

const noToken = await request(`/api/snapshots/${id}`, { method: "DELETE" });
check("delete without token is 401", noToken.response.status === 401);
const wrong = await request(`/api/snapshots/${id}`, {
  method: "DELETE",
  headers: { authorization: "Bearer not-the-token" },
});
check("wrong token is 401", wrong.response.status === 401);
const removed = await request(`/s/${id}`, {
  method: "DELETE",
  headers: { "x-delete-token": token },
});
check("delete with token", removed.response.status === 200 && removed.json.deleted === true);
const gone = await request(`/s/${id}`);
check("deleted snapshot is gone", gone.response.status === 404);
const rawGone = await request(`/api/snapshots/${id}`);
check("deleted json is gone", rawGone.response.status === 404);
const sheetGone = await request(`/s/${id}`, { headers: { accept: "*/*" } });
check("deleted sheet is gone", sheetGone.response.status === 404);
const mdGone = await request(`/s/${id}.md`);
check("deleted .md sheet is gone", mdGone.response.status === 404);

if (hostilePost.json && hostilePost.json.delete_token) {
  await request(`/api/snapshots/${hostilePost.json.id}`, {
    method: "DELETE",
    headers: { authorization: `Bearer ${hostilePost.json.delete_token}` },
  });
}

if (failed) {
  console.error(`${failed} failed`);
  process.exit(1);
}
console.log("smoke ok");
