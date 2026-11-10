# M3 implementation and M6 handoff

## Scope shipped by this change

- Complete folder selection or folder drop. JSON-only input is a **local preview**, not publishable. No ZIP/tar extraction is added.
- Browser checks exact snapshot text, report availability, every selected file against `ARTIFACTS.sha256`, exact seal/index coverage, artifact byte sizes/SHA-256, config membership/hash/size/redaction counts, privacy config count, package counts, and raw identifier shapes in `etc/` and `applied/`. *(Superseded 2026-11-09: identifier shapes in local `etc/`/`applied/` files are listed for acknowledgement instead of blocking; see the 2026-11-09 section.)*
- REPORT.md is shown as inert text. Publishing requires the explicit report/excluded-material/privacy-review checkbox. Only original snapshot JSON is sent. Artifact and report bodies never leave the browser.
- Server independently checks the exact JSON submitted and refuses privacy matches, duplicate decoded keys, excessive nesting, invalid UTF-8/BOM and oversized requests. It never echoes suspected secret values in errors. The body is bounded while reading, not after an unbounded allocation.
- Removed publish-anyway. Long fields and object keys are scanned; known digest fields are exempt only when exactly 64 hex characters. Package-version notices are restricted to actual package inventory elements, not arbitrary path prefixes.
- Repeated publish is disabled after success or an uncertain network result; loading a new file cannot replace an in-flight publish. Stale import results cannot replace a newer selection.

## Explicit limits

Regex checks are conservative heuristics, not proof that every secret was removed. Recognized package inventory version strings retain informational four-part-number notices. No network-address exception applies to arbitrary objects under `packages`, `os`, or other metadata. *(Superseded 2026-11-09: canonical loopback `127.0.0.0/8` and exactly `0.0.0.0` are informational at every path, and `packages.largest` lines get version handling; see `PRIVACY_SCAN.md`.)*

Browser integrity checking is not cryptographic proof of authorship, and does not reproduce every `xsnapshot validate` behavior. The collector's seed-specific minimum of 100 artifacts/configs is deliberately not imposed on other machines. Run the collector's own validation before sharing. The server receives JSON only, so it cannot independently verify local report/artifact bodies or prove a human actually reviewed them.

## Installer / M4

The collector releases API returned no published releases on 2026-11-05. No existing release tag/commit was verified. `install.sh` therefore exits before download or execution; it no longer follows moving default-branch HEAD. A tag and exact commit must be independently verified and filled in before enabling distribution. An existing destination must match the official origin, pinned commit, and clean worktree. No collector release/tag was created and no collector code was changed. *(Superseded 2026-11-09: collector `v1.0.0` was released and `install.sh` is pinned to it; see the 2026-11-09 section and `INSTALLER.md`.)*

## Verification

Node v24.22.1 satisfies this repository's Node >=22 requirement. `npm ci` succeeded using a workspace-local npm cache. `npm test` covers the privacy regressions, directory integrity, exact stored bytes and publish/get/view/delete with an explicitly in-memory R2 contract double. It is not a Cloudflare runtime test.

Wrangler 4.158.0 compiled the Functions and parsed the local R2 binding, but local Pages runtime startup failed with `uv_interface_addresses` / sandbox system error. Thus `npm run smoke` against Wrangler remains unverified. Chromium similarly failed at socket creation (`Operation not permitted`), so no browser screenshots or real-browser QA are claimed. *(Superseded 2026-11-09: the failure was specific to that cloud sandbox; on a real Arch host the runtime started, smoke and real-browser runs passed — see `VERIFICATION.md`.)*

## Remaining for M6 go-live (as of 2026-11-05; status 2026-11-09 in the dated section below)

1. Independent review of the draft PR and a green `npm test` + real `npm run smoke` on a normal Node >=22 environment. Review desktop/mobile folder selection, errors, repeated clicks and back/forward flows in a real browser.
2. Publish/select a legitimate collector release, then verify and pin its tag/commit before enabling the installer. Linux collector execution remains to be verified for that exact pin.
3. João approves merge and separately approves production deployment. Run `DEPLOY.md` with the authorized Cloudflare account and R2 bucket binding, then verify Pages before domain cutover.
4. João chooses `www` handling and authorizes DNS/custom-domain/TLS steps. No such changes have been made.


## Reliability follow-on (2026-11-07)

- Config index membership must now exactly match selected copied `etc/` and `applied/` configs. The collector-generated `etc/locale.gen.active` is deliberately excluded from config membership but remains sealed, hash-verified and privacy-scanned. This matches `xsnapshot-pc/lib/xsnapshot.py` blob `6d14186e55257cfdee77fccebd1b2de0719a0096`, whose `collect_configs()` uses `write()` for that artifact rather than `copy_file()`. A valid seal no longer permits an omitted config or a non-config artifact substituted into the config index.
- Folder drops are bounded by 4096 files, 8192 total traversal entries and 32 nested levels. Empty directories count toward the traversal budget. All browser directory batches are read.
- A newer selection aborts pending sample fetches and stops further directory/file reads and hashing by the previous import after its current operation returns. Nothing new is uploaded.
- A publish remains locked after server/intermediary errors, network failure or a malformed/non-201 receipt. Only explicit pre-write API validation rejections permit a deliberate retry. Success requires the expected id, delete-token and relative URL shapes.
- Delete is single-flight. Confirmed deletion or a missing object clears the local token and disables repeated submission. An uncertain delete retains the token and explains that a same-token retry is safe.
- `npm test` now includes committed jsdom lifecycle tests, directory traversal boundaries, cancellation and exact config membership. jsdom is a pinned test-only dependency; there is no new production dependency.

Verification: 83/83 tests passed on Node 24.22.1, including 16 DOM-flow tests. JavaScript syntax checks and `git diff --check` passed. A fresh local `npm run dev` compiled the Worker and parsed the R2 binding, then failed at `uv_interface_addresses` with system error 1. Thus `npm run smoke` against a running Pages runtime remains blocked, and real-browser/mobile visual QA remains unverified. No remote runtime, merge, deployment, DNS, Cloudflare account or collector changes were attempted. *(Superseded 2026-11-09: sandbox-specific; see `VERIFICATION.md`.)*

The collector releases API still returned an empty list on 2026-11-07; no legitimate release pin was verified. M4 and the M6 authorization/QA gates above remain open. *(Superseded 2026-11-09: M4 done via collector `v1.0.0`.)*


## Native tools and release preparation (2026-11-07)

The latest direction removes AI handoff UI. Native model-memory, sourced game
requirements, local frame-time analysis, troubleshooting and rebuild-checklist
tools now accompany the inventory. See NATIVE_TOOLS.md and DESIGN.md. Shared
pages include a server-rendered summary and raw JSON link; untrusted strings
are escaped, including literal replacement tokens in embedded JSON. Installer
verification and same-day failure recovery are hardened without enabling its
unset release pin. *(Superseded 2026-11-09: the pin is set to collector `v1.0.0`.)*

The current combined suite passes 123 tests; real Functions compilation passes.
A six-scenario Playwright suite and CI workflow are included, but discovery is
not an execution pass. VERIFICATION.md tracks the current runtime/QA results.
The user's latest direction permits pushing and merging verified quality work.
It does not authorize production deployment, DNS changes or new credentials. *(Superseded for the 2026-11-09 release only: Joao approved production deployment; see below.)*


## Real capture and release (2026-11-09)

A real no-sudo capture of an Arch Linux workstation by collector `v1.0.0`
(684 artifacts, 228 redactions, `xsnapshot validate` passed) was rejected by
the site with `privacy_blocked`, in the browser and from `POST /api/snapshots`
(HTTP 400). Every hit was a false positive: systemd unit instance names such as
`user@1000.service` matched the e-mail rule, a loopback URL in a unit
description matched IPv4, and version strings in `packages.largest` matched
IPv4. In addition 9 of 684 local `etc/`/`applied/` files contained
identifier-shaped text (an upstream example hex value in a config comment, a
firewall tool's hex-encoded rule comment, md5-like strings and an `API_KEY`
placeholder in documentation files).

Changes, approved by Joao on 2026-11-09:

1. **Publish-gate precision** (`public/assets/schema.js`, shared by browser and
   server; details in `PRIVACY_SCAN.md`). Systemd unit names directly under
   `services.*` with type `service`, `socket`, `timer` or `path` are not treated
   as e-mail addresses; canonical IPv4 in `127.0.0.0/8` and exactly `0.0.0.0`
   are informational; `packages.largest` lines get the same version handling as
   the other package lists, and in every package line only the version token
   may be IPv4-shaped. The JSON gate remains a hard block with no override.
2. **Local-file findings.** Identifier-shaped text in local-only
   `etc/`/`applied/` files no longer blocks. Such files are listed in the
   publish panel by path, rule kind and count (never the matched text), and
   publishing requires a second explicit acknowledgement in addition to the
   REPORT review checkbox. Integrity failures (seal, index, config coverage,
   counts, missing report) still block. Only the exact `data/snapshot.json` text
   is uploaded.
3. **Collector release and installer.** `VeigaPunk/xsnapshot-pc` has an MIT
   `LICENSE` and release `v1.0.0`
   (https://github.com/VeigaPunk/xsnapshot-pc/releases/tag/v1.0.0); the
   annotated tag peels to `022c6f91eaf0e84b55b2c53e92218e6c7ef39e4f`; code-only
   source package SHA-256
   `80cd90db40af7af66023ab39c63cd218c235f1a00806ee3d2c15b76f41bd76a2`.
   `public/install.sh` is pinned to that tag and commit (`INSTALLER.md`). The
   tag is unsigned.

After these changes the importer reports the capture as integrity-verified, the
JSON gate passes with zero review findings, and 9 local files are listed for
acknowledgement. Test and runtime evidence: `VERIFICATION.md`. Production
deployment follows `DEPLOY.md`.

Status of the 2026-11-05 M6 list: (1) `npm test`, real `npm run smoke` and
real Chromium/Firefox runs passed on an Arch host (`VERIFICATION.md`); (2) done
via collector `v1.0.0`, Linux execution verified on Arch only; (3) Joao approved
merging the release PR once CI is green and the production deployment;
(4) `xsnapshot.app` and `www.xsnapshot.app` were already attached to the Pages
project, so `www` is dual-hosted and no DNS change is needed.

## Polish round: request outcomes and response contracts (2026-11-10)

Functions and static-asset changes from branch `ship/polish` (base `5943c41`),
merged in PR #30 and deployed on 2026-11-10 (see `VERIFICATION.md`).

1. **Designed status pages.** `public/404.html` + `public/assets/status.css`
   are one script-free not-found document: top bar, eyebrow "HTTP 404 · Not
   found", heading "This address is off the record.", a lede, two
   hairline-separated facts, "Return to xsnapshot" (primary) and "Open a
   snapshot" (ghost), and the site footer. It never contains request-derived
   text and states that it does not confirm whether a shared link ever
   existed. Unknown paths returned HTTP 200 with the landing page before,
   because no `404.html` existed; they now return 404 with this document.
2. **Missing shares.** `GET /s/<id>` for an invalid, unknown or deleted id
   serves that same document through `env.ASSETS` with status 404,
   `Cache-Control: private, no-store`, `X-Robots-Tag: noindex, nofollow` and
   the full security headers, when `Accept` lists `text/html` with a non-zero
   q. Other clients keep `404 text/plain` "Snapshot not found."; the plain
   text is also the fallback when `ASSETS` is unavailable.
3. **Storage failures.** `functions/_lib/status-page.js` holds a designed
   "temporarily unavailable" document for browsers. `storageResponse()` serves
   it with the existing 503 and `Retry-After: 30`; it states that this is not a
   report that the snapshot is missing or deleted. Non-HTML clients keep the
   JSON body, and `HEAD` still strips the body.
4. **Method answers.** `methodNotAllowed()` produces 405 JSON
   `{error:"method_not_allowed", message}` with an `Allow` header on
   `/api/snapshots` (`POST`), `/api/snapshots/<id>` and `/s/<id>`
   (`GET, HEAD, DELETE`). `HEAD /s/<id>` answers with GET's status and headers
   from object metadata, without reading the object. These routes previously
   returned an empty 405.
5. **Header defaults.** `securityHeaders()` now sets `Cache-Control: no-store`
   and `X-Robots-Tag: noindex, nofollow` when the caller sets neither; a
   caller that needs `private, no-store` still sets it. Every JSON error body
   carries `error` and `message`; `not_found` gained
   `"message":"Snapshot not found."`. No error code or status changed.
6. **`_headers`.** New rules for `/404.html` and `/404` (`X-Robots-Tag:
   noindex, nofollow`, `Cache-Control: private, no-store`). Locally,
   `/404.html` answers 308 to `/404`, and `/404` answers 200 with both headers.
   An arbitrary unknown path such as `/nope` receives the global security
   headers but no `X-Robots-Tag`, because `_headers` matches the request URL
   rather than the served document; those responses rely on the 404 status and
   the document's robots meta. The `no-store` seen on `/nope` locally is
   Wrangler development behaviour, not a statement about production caching.
7. **Smoke script.** `scripts/smoke.mjs` additionally asserts a route table
   (status and content type for `/`, `/view.html` 308, `/view?demo=1`,
   `/recover`, `/recover.html` 308, `/install.sh`, `/robots.txt`,
   `/favicon.svg`, `/assets/base.css`, `/fixtures/sample-snapshot.json`), the
   designed 404 for a browser `Accept` on a missing share, the plain 404 for
   other clients, a real 404 for an unknown path, 405 + `Allow` on three
   routes, and `error` + `message` on JSON errors. It still ends with
   `smoke ok` and still creates and deletes only its synthetic snapshots.

Test and runtime evidence for this round is recorded in `VERIFICATION.md`.

## Polish round two: edge answers, cache policy and gate tests (2026-11-10)

Functions, headers, tests and mutation probes from branch `ship/polish-2` (base
`77e5872`, tested head `fd45c79`). Merged as PR #32 and deployed on 2026-11-10
with the accounts work (PR #33); see `VERIFICATION.md`, `## Production release
record`.

1. **Unknown API paths.** `functions/api/[[path]].js` answers any path under
   `/api/` that no route handles with `404` JSON
   `{error:"not_found", message:"API route not found."}`, the full security
   headers, `Cache-Control: no-store` and `X-Robots-Tag`, for every method;
   `HEAD` has no body. Before, the static 404 page answered with HTML. A path
   with an empty segment such as `/api//nope` still gets the HTML 404.
2. **Asset cache policy.** `public/_headers` sends `/assets/*` as
   `Cache-Control: public, max-age=0, must-revalidate` and keeps
   `/assets/fonts/*` at `public, max-age=31536000, immutable`; each rule
   detaches the inherited value first (`! Cache-Control`) so exactly one value
   is sent. Until 2026-11-10 the custom domain served `/assets/*.css`,
   `/assets/*.js` and `/og.png` with `max-age=14400, must-revalidate` while
   HTML was `max-age=0` and the same files on `*.pages.dev` were `max-age=0`;
   the four hours came from the zone's Browser Cache TTL. That setting was
   changed to "Respect Existing Headers" on 2026-11-10 and the custom domain
   now sends the `_headers` value.
3. **Smoke script.** `scripts/smoke.mjs` additionally asserts the JSON 404 for
   seven methods on four unknown API paths and the clean links on the served
   404 document. It still ends with `smoke ok`.
4. **Mutation probes.** Probes on 2026-11-10 changed one point of gate code at
   a time in disposable copies. Most mutants were caught; the uncaught ones
   were missing tests, not wrong gate code, and the shipped gate code was
   correct throughout. Tests were added so those mutants are caught and two
   boundaries are pinned: a finite body one byte over the limit answers 413 and
   cancels the stream; invalid UTF-8 posted to the server answers 400
   `invalid_utf8` with nothing stored; an encrypted private key block fails the
   browser-side scan; the script-embedding escape leaves no raw `&`, U+2028 or
   U+2029; a `null` or unparseable `Origin` is refused on both delete handlers;
   `0.255.255.255` still blocks.

Test and runtime evidence for this round is recorded in `VERIFICATION.md`.

## Accounts, retention and assistant-readable records (2026-11-10)

Optional accounts use OAuth authorization-code flow with PKCE S256 and signed
HMAC cookies, WebCrypto only. Google, GitHub and X have configured client
pairs; Kimi relies on five generic-provider URL/client variables whose real
endpoints are not yet known. Sessions last 30 days; the one-attempt flow
cookie lasts ten minutes. There is no server-side session store, so sign-out
clears only the requesting browser; rotating `SESSION_SECRET` revokes all
signed cookies. Provider answers are limited and error text is not forwarded.
A missing stable id fails sign-in; a usable neutral provider label handles a
missing display name. Unverified Google e-mail is not shown.

Anonymous objects are stored as `snapshots/<id>.json` for 30 days and owned
objects as `owned/<id>.json` for 180 days. The snapshot text is unchanged;
metadata records expiry and optionally the hashed owner key. An object at or
past its instant expire is not found on any read path and is deleted
best-effort; a legacy object with no expiry does not expire. `/api/me` is the
only per-user listing. Its user records hold the provider, hashed key in the
object key, timestamps and the bounded capture/host metadata. Raw provider
identifiers, account e-mail/name and cookie label are not stored in those
records. ETag conditional updates retry conflicts and rotate the oldest
entry above ten. A failed owned-list commit removes the new object. Best-effort
rotation removes only an object whose current stored owner equals the session:
a stale list id pointing to an anonymous or another user's object cannot delete
it. A recovery replay cannot rotate itself out of its own list; a genuinely
different own object rotated by a replay is still deleted best-effort.

R2 delete has no conditional variant. `DELETE /api/me` writes an empty
`users/<key>.json` conditionally on the version it read, then deletes the key
and clears the cookie. A pre-commit concurrent list change keeps both its
entry and object and yields 503 after attempts at the original conditional
write. The request does not re-read and delete the new objects. The key is
physically removed on success. A publication landing after the clear and before
the delete may lose its list entry in the residual window accepted by the
owner; its object still has its unlisted link, token and original expiry.

The reported snapshot count only includes unexpired listed entries in the
deleted version. Token delete works separately from the session on both owned
and anonymous snapshots. If its owner-list update fails after deleting the
object, a stale list entry can remain, without granting cross-user access.
Session-authorised deletion requires matching stored ownership and an exactly
same-origin Origin. Malformed stored owner metadata does not select an
arbitrary user record to rewrite.

Rendering and browser credentials: provider labels and snapshot-derived text
are text nodes, not markup. Home sends a cookie only for an explicitly
account-selected publish and otherwise requests `credentials: omit`. Intent
checks (`GET /api/me`) own same-origin cookies, token deletes omit them.
SessionStorage retains tab-scoped token keys and a limit of ten safe publication
notices with id/path/expiry/owner/published timestamp, never token/snapshot
body. A completed publish leaves the prepared receipt open; the reload notice
survives but is dismissable. Account-page deletion clears the matching tab
token; sign-out does not.

`public/assets/agent-sheet.js` and helpers produce a deterministic full or
brief UTF-8 Markdown record using no clock. Known sections describe the
machine and unknown keys render generically. Scalar/control text is bounded
and fenced values use a fence longer than their longest backtick run. The
HTML no-JavaScript block uses the escaped brief sheet with direct sheet/JSON
links. `functions/s/[id].js` serves `.md` and non-HTML variants with `Vary:
Accept`, expiry headers and the same existing security/cache/robots policy;
HEAD returns the same status/headers without a body. Robots no longer
disallows `/s/` or `/api/` but noindex stays an indexing directive, not a
privacy guarantee.

The account release remains deployment-gated: at least one provider must
work, the owner must verify real-size publish on the actual Cloudflare plan,
and the frontend/protocol documentation must agree with the code. Details and
required manual checks are in `DEPLOY.md`, `ACCOUNTS.md`, `README.md` and the
dated frontend/accessibility entries. Test and runtime measurements are
recorded in `VERIFICATION.md`.
