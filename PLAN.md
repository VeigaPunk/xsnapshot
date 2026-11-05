# xsnapshot.app — v0 plan and handoff notes

Status: **v0 shipped to `main`** (PR #1). This file is the handoff brief for the
next agent. Read it together with `README.md` (user-facing contract) and
`DEPLOY.md` (go-live steps, gated on Joao).

## What v0 is

A Cloudflare Pages site at `xsnapshot.app` with three jobs:

1. Distribute the collector: one-line `curl | bash` install that clones
   `VeigaPunk/xsnapshot-pc` and runs `./bin/xsnapshot collect` locally.
2. Render `xsnapshot/v1` `snapshot.json` files in the browser — from a dropped
   file, the bundled demo fixture, or a published `/s/:id` link.
3. Publish a snapshot as an **unlisted** link: `POST /api/snapshots` stores the
   exact JSON bytes in R2 and returns a 128-bit id plus a delete token (only its
   SHA-256 is stored). No accounts, no index, no listing.

## Goals

- Landing page that explains the collector and the privacy model.
- Browser viewer for every `xsnapshot/v1` field the collector writes.
- Redaction preview (identifier/secret shape scan) before any publish.
- Unlisted publish + delete-by-token over Pages Functions + R2.
- Fail closed on unknown schema versions; tolerate unknown keys.
- Zero secrets in the repo; no DNS or zone changes from code.

## Non-goals (v0)

- No accounts, snapshot diffs, fleet dashboard, or public index.
- No Windows/macOS collectors (collector repo is Linux-first).
- No upload of the full `snapshots/<id>/` directory — see open questions.
- No artifact-body hosting; config file bodies and command output stay local.
- No analytics or visitor identity.
- No automatic publish: loading a snapshot locally never uploads it.

## Architecture

Static assets in `public/` are served by Cloudflare Pages. `functions/` holds
Pages Functions (Workers runtime) for the small JSON API. One R2 bucket,
`xsnapshot-snapshots`, bound as `SNAPSHOTS`, stores one object per published
snapshot at `snapshots/<id>.json` where `<id>` is 32 lowercase hex chars
(128 random bits).

Request flows:

- `POST /api/snapshots` — body is `snapshot.json` (`application/json`, ≤ 8 MiB).
  `functions/_lib/http.js` enforces media type, byte cap, UTF-8, private-key
  block rejection, then `validateSnapshot` from `public/assets/schema.js`.
  On success `functions/_lib/store.js` writes the **raw request text** (not a
  re-serialization) with `token_sha256` in custom metadata. Returns
  `{ id, path, delete_token, delete_path }`.
- `GET /s/:id` — `functions/s/[id].js` fetches the R2 object, embeds the raw
  JSON into `view.html` at `<!--SNAPSHOT-->` inside
  `<script type="application/json" id="xsnapshot-data">` (escaped via
  `escapeForScriptJson`), and serves it `noindex`. `viewer.js` parses and
  renders. Delete token is never embedded.
- `GET /api/snapshots/:id` — raw stored JSON, `noindex`.
- `DELETE /api/snapshots/:id` and `DELETE /s/:id` — bearer or
  `X-Delete-Token`; compared timing-safe against the stored SHA-256.
- `GET /api/snapshots` — `405`; there is deliberately no index.

The browser path never touches the server until publish: `home.js` reads the
dropped file with `FileReader`, `viewer.js` renders it, `schema.js` scans it.
`/view.html?demo=1` loads `public/fixtures/sample-snapshot.json` (synthetic).

## File map

| Path | Role |
|---|---|
| `public/index.html` | Landing page: install lines, drop zone, sample loader. |
| `public/view.html` | Viewer shell; `<!--SNAPSHOT-->` marker replaced by the Function. |
| `public/assets/home.js` | Drop/file ingest, render, publish panel, delete-token UX. |
| `public/assets/viewer.js` | Renders every known `xsnapshot/v1` section; inert DOM only (no `innerHTML`/`eval`). |
| `public/assets/schema.js` | **Shared** module: `SCHEMA`, `REQUIRED_KEYS`, `validateSnapshot`, `scanSnapshot`, `escapeForScriptJson`, `sha256Hex`. Imported by both browser and `functions/`. |
| `public/assets/app.css` | Styles. |
| `public/install.sh` | curl\|bash installer → clones xsnapshot-pc, runs collect. LF-only (`.gitattributes`). |
| `public/fixtures/sample-snapshot.json` | Synthetic demo fixture. |
| `public/_headers`, `public/robots.txt` | Security headers; disallow `/s/` `/api/`. |
| `functions/api/snapshots.js` | `POST` publish, `GET`/`DELETE` → 405. |
| `functions/api/snapshots/[id].js` | `GET` JSON, `DELETE` with token. |
| `functions/s/[id].js` | `GET` viewer HTML, `DELETE`. Falls back to an inline shell if `view.html` is unreachable via `ASSETS`. |
| `functions/_lib/http.js` | JSON responses, body reader/validator, token header parsing. |
| `functions/_lib/store.js` | R2 key layout, id/token generation, token hash compare. |
| `functions/_lib/snapshot-delete.js` | Shared delete handler. |
| `scripts/smoke.mjs` | End-to-end contract check against `wrangler pages dev`. |
| `test/schema.test.mjs` | Node test-runner unit tests (schema, scanner, escaping, install.sh syntax). |
| `wrangler.toml` | Pages config: `pages_build_output_dir = "public"`, R2 binding `SNAPSHOTS` → `xsnapshot-snapshots`. Source of truth for deploy config. |
| `package.json` | `dev` = `wrangler pages dev --ip 127.0.0.1 --port 8788`; `deploy` = `wrangler pages deploy --project-name xsnapshot`; `test` = `node --test`; `smoke` = `node scripts/smoke.mjs`. |

## What v0 ships vs the collector contract

Contract source: `VeigaPunk/xsnapshot-pc` → `docs/WEBSITE.md` (itself marked
"not shipped" from the collector side — it fixes requirements, not code).

| Contract item | v0 status |
|---|---|
| §1 Distribute collector, run locally | **Shipped.** `install.sh` clones `xsnapshot-pc` and runs `./bin/xsnapshot collect`. Gap: contract wants a *tagged, byte-identical* build; `install.sh` clones default-branch HEAD with `--depth 1`, no tag pin. |
| §2 Import `snapshots/<id>/` directory | **Not shipped — the big open question.** v0 accepts only `data/snapshot.json` as a single file (drop or publish). No folder picker, no zip/tar, no client-side directory read. REPORT.md, `applied/`, `etc/`, `packages/`, `system/`, `ARTIFACTS.sha256` never leave the machine. |
| §3 Static viewer over `data/snapshot.json` | **Mostly shipped.** Renders all known fields, inert DOM, tolerates unknown keys (`KNOWN_KEYS` + "Other fields" + `extraFields`). Gaps: artifact SHA-256 **verification** impossible (files not uploaded — viewer shows hash prefixes only); offline viewing works for dropped files except the Bunny Fonts CDN fetch. |
| §4 Privacy gate before publish | **Partial.** Browser `scanSnapshot` preview + required checkboxes; server hard-rejects private-key blocks and schema violations. Gaps vs contract: contract says *any* identifier-scan hit **blocks** publish until corrected — v0 allows "publish anyway" after confirm; contract wants human review of `REPORT.md`'s privacy section — REPORT.md is never uploaded, so the site cannot show it; contract wants `xsnapshot validate` (incl. artifact hashes) to pass — v0 cannot run that check server-side because it never receives the directory. |
| §5 Schema versioning | **Shipped.** `schema !== "xsnapshot/v1"` fails closed in both browser and Functions; unknown keys ignored. |

## Done vs left

Done in v0: landing, install path, JSON drop → render → redaction preview →
unlisted publish → `/s/:id` viewer → delete-by-token → smoke + unit tests.
Encoding is clean UTF-8 (verified across the tree; `João` renders correctly).
`install.sh` stays LF via `.gitattributes`; the `bash -n` unit test pipes the
script on stdin so Windows paths never reach bash.

Left for later (needs Joao's call):

- Directory import (`snapshots/<id>/` pick/drop, zip/tar) — changes what the
  site can verify (artifact hashes, REPORT.md review) and what R2 stores.
- Publish-gate strictness: hard-block on scan hits vs current override.
- Collector release pinning (tag vs HEAD) in `install.sh`.
- `www.xsnapshot.app` handling (redirect vs serve).
- Retention/expiry policy for R2 objects (currently: kept until token delete).
- Node engine note: repo wants Node ≥ 22 (`engines`); `npm test` also runs on
  Node 20, but `wrangler` (dev/deploy/smoke) requires ≥ 22.

## Open questions

1. **JSON-only vs directory import.** Does v0 stay JSON-only (simple, privacy
   boundary = one file the user chose) or grow the contract's primary path —
   folder pick/drop of `snapshots/<id>/`, client-side read of
   `data/snapshot.json`, optional artifact-hash verification? A directory
   import would also let the site render REPORT.md and verify
   `ARTIFACTS.sha256` client-side without uploading anything.
2. **www.** Serve `www.xsnapshot.app` too, or 301 → apex? Needs a DNS/custom-
   domain decision in Cloudflare (see DEPLOY.md).
3. **Retention.** Objects persist until deleted by token; there is no TTL,
   listing, or quota. Is indefinite-unlisted acceptable, or should R2
   lifecycle rules / an expiry be added later?
4. **Publish gate.** Should review-severity scan hits hard-block like the
   contract's identifier scan, or is confirm-and-publish-anyway the intended
   UX?
5. **Collector pinning.** Should `install.sh` fetch a tagged release of
   xsnapshot-pc instead of default-branch HEAD?

## Verify

```bash
npm ci          # Node >= 22 recommended (engines); npm test also runs on Node 20
npm test        # unit tests: schema, scanner, escaping, install.sh bash -n
npm run dev     # wrangler pages dev on http://127.0.0.1:8788 (simulates SNAPSHOTS locally)
npm run smoke   # 22-check contract test against the dev server
```

Browser check: open `http://127.0.0.1:8788/`, drop
`public/fixtures/sample-snapshot.json` (or use "Load sample"), confirm the
redaction preview and publish panel render; `/view.html?demo=1` shows the
fixture through the viewer path.

Deploy is documented in `DEPLOY.md` and is **gated on Joao** — do not merge,
deploy, or touch DNS/zone settings until he says so.
