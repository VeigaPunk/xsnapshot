# xsnapshot

A last-known-good checkpoint of a PC: hardware, packages, config paths, and wiring. A record, not a disk image. Collection and validation are designed to exclude sensitive identifiers; review every capture before sharing.

Linux first. The collector lives in [VeigaPunk/xsnapshot-pc](https://github.com/VeigaPunk/xsnapshot-pc) (schema `xsnapshot/v1`). It writes `snapshot.json` and `REPORT.md` on the machine and uploads nothing. This repo is the website: a landing page, a browser viewer, and an optional unlisted share.

Publishing does not require an account. Signing in is optional: it keeps a personal history of the last 10 owned snapshots for 180 days each. Without an account a published link lasts 30 days. There is no fleet dashboard. Before/after comparison runs locally in the browser. Details: [ACCOUNTS.md](ACCOUNTS.md).

## Built-in workbench

Open a local capture or the synthetic sample to use model-memory calculations,
bounded local GGUF metadata inspection, imported llama-bench measurements, sourced game requirements, local frame-time/PresentMon CSV analysis, before/after
snapshot comparison, troubleshooting and an inventory-based rebuild checklist. These tools run in the
browser without a chatbot or external AI handoff. They show their assumptions
and sources rather than inventing compatibility or FPS predictions. See
[NATIVE_TOOLS.md](NATIVE_TOOLS.md) for the exact scope. Keyboard, validation and
high-contrast behavior are documented in [ACCESSIBILITY.md](ACCESSIBILITY.md),
including the limits of automated checks. [GGUF.md](GGUF.md) explains the model-file inspector's strict limits: no model upload, execution or compatibility claim. [MODEL_BENCHMARKS.md](MODEL_BENCHMARKS.md) documents imported prompt/generation measurements and a local test command.

## Install the collector

```bash
curl -fsSL https://xsnapshot.app/install.sh | bash
```

The same script is `public/install.sh`. It is pinned to collector release [v1.0.0](https://github.com/VeigaPunk/xsnapshot-pc/releases/tag/v1.0.0) at commit `022c6f91eaf0e84b55b2c53e92218e6c7ef39e4f`, and it refuses to run anything unless the checkout's tag, commit, clean worktree and collector bytes match that pin; no environment variable can change it. It needs Linux, `git` and Python 3.10 or newer, captures locally into `./xsnapshot-data/snapshots/<date>/`, and uploads nothing. Package inventory is Arch/pacman-specific today; Windows and macOS collectors are not in this version. Read `REPORT.md` in that folder before sharing anything, then open the complete folder on the site; see [INSTALLER.md](INSTALLER.md) for the release evidence and its limits.

## Share a snapshot

The browser prepares a private link/delete-token recovery receipt before uploading. Save it so an interrupted response cannot strand you without the prepared address or deletion capability. A prepared link is not confirmation that publication succeeded. See [PUBLISH_RECOVERY.md](PUBLISH_RECOVERY.md) for the protocol, privacy limits and safe recovery behavior.

Choose or drop a complete `snapshots/<id>/` folder. The browser verifies the seal, artifact/config hashes and byte sizes, report, counts and identifier scan locally. Read REPORT.md and the excluded-material list, then explicitly confirm to enable publish. Only the exact original snapshot JSON is sent to `POST /api/snapshots`; report and artifact bodies remain local. A single JSON file is preview-only. The check has two levels. An identifier or secret match in the snapshot JSON blocks publishing, with no override; the server independently rejects the same matches and stores the delete token only as a SHA-256 hash. Identifier-shaped text in local-only `etc/` and `applied/` files does not block: each such file is listed by path, rule kind and count (never the matched text), and publishing then needs a second explicit acknowledgement. Integrity failures always block. IPv6 address forms are checked alongside IPv4, including compressed, scoped and embedded-IPv4 forms. The scan is best-effort, not a proof of anonymity; see [PRIVACY_SCAN.md](PRIVACY_SCAN.md).

Local rejections are announced as alerts. Each has its own sentence and a machine-readable `error.reason` (for example `missing_json`, `schema_mismatch`, `invalid_utf8`, `file_read_failed`). What is rejected did not change.

The viewer renders the `xsnapshot/v1` fields the collector writes: host, OS, hardware, storage, network, boot, desktop, services, packages, dev tools, docker, agents, config index, artifacts, privacy, and commands. Config file bodies stay in the local snapshot directory. They are not in `snapshot.json` and are not uploaded. An unknown `schema` is refused and not half-rendered.

`/view?demo=1` renders `public/fixtures/sample-snapshot.json`, a synthetic fixture, not a real machine. Internal links use the clean form (`/view?demo=1`, `/view`, `/recover`, `/#share`); Pages answers `/view.html` and `/recover.html` with a 308, which cost about 790 ms per click on a throttled phone (Lighthouse on production, 2026-11-10). The files keep their names.

## Local dev

Node 22 or newer.

```bash
npm ci
npm test
npm run dev
```

Open http://127.0.0.1:8788. `wrangler pages dev` simulates the `SNAPSHOTS` R2 binding on this machine. It does not need a Cloudflare login and it does not create a remote bucket. If port 8788 is taken, set `XSNAPSHOT_PORT` (integer 1024–65535) for `npm run dev`, `npm run smoke` and `npm run test:browser`, e.g. `XSNAPSHOT_PORT=8811 npm run test:browser`. Invalid values fail. `XSNAPSHOT_BASE` overrides the smoke target URL.

`npm test` includes schema/privacy/in-memory R2 tests and jsdom import/publish/delete lifecycle regressions. DOM simulation does not replace real-browser layout or Cloudflare runtime testing.

With the dev server running:

```bash
npm run smoke
```

`npm run smoke` checks the route table (status and content type for `/`, `/view.html` 308, `/view?demo=1`, `/recover`, `/recover.html` 308, `/install.sh`, `/robots.txt`, `/favicon.svg`, `/assets/base.css`, `/fixtures/sample-snapshot.json`), the designed 404 for a browser `Accept` on a missing share, the plain 404 for other clients, a real 404 for an unknown path, the JSON 404 for seven methods on four unknown `/api/` paths, the clean links on the served 404 document, 405 + `Allow` on three routes, `error` + `message` on JSON errors, and a synthetic publish/get/delete round trip. It ends with `smoke ok`.

For real-browser tests and screenshots, install Chromium with `npx playwright install chromium`, then run `npm run test:browser`. The runner starts local Pages itself. `npm run build:functions` compiles without starting the runtime. See [VERIFICATION.md](VERIFICATION.md) for actual results and limits.

## Deploy

The production hostname is **xsnapshot.app** (João owns the domain). The Cloudflare Pages project `xsnapshot` exists with `xsnapshot.app` and `www.xsnapshot.app` attached, and the R2 bucket `xsnapshot-snapshots` exists; no DNS change is needed. Deploys follow [DEPLOY.md](DEPLOY.md) and need João's approval each time. This repo does not change DNS or Cloudflare zone settings.

```bash
npx wrangler whoami
npm run deploy
```

`wrangler.toml` binds the bucket as `SNAPSHOTS`. No secrets belong in the repo. `npm run deploy` is `wrangler pages deploy --project-name xsnapshot`.

Anonymous objects live under `snapshots/<id>.json` and owned objects under `owned/<id>.json` in the `SNAPSHOTS` R2 binding. Each new object carries `expires_at` in custom metadata (ISO 8601); owned objects also carry `owner` (the session `userKey`). An expired object is treated as missing on every read path and deleted best-effort. Objects without `expires_at` (stored before expiry existed) never expire. There is still no anonymous listing endpoint: `GET /api/snapshots` answers `405`. A signed-in owner reads their own list from `GET /api/me`. Delete still works with the per-snapshot delete token for any snapshot, or with a same-origin session for an owned snapshot. Operator sign-in and provider secrets are documented in [DEPLOY.md](DEPLOY.md#accounts-gated--do-not-ship-until-configured-and-verified) and [ACCOUNTS.md](ACCOUNTS.md).

### Account environment

Sign-in is off unless `SESSION_SECRET` is at least 32 characters. Providers are enabled only when that secret is usable and every required variable for the provider is set:

| Variable | Meaning |
|---|---|
| `SESSION_SECRET` | HMAC key for session and OAuth flow cookies |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | GitHub |
| `X_CLIENT_ID`, `X_CLIENT_SECRET` | X |
| `KIMI_CLIENT_ID`, `KIMI_CLIENT_SECRET`, `KIMI_AUTHORIZE_URL`, `KIMI_TOKEN_URL`, `KIMI_USERINFO_URL` | Kimi as a generic OAuth 2.0 provider (all five required; endpoints are not known yet) |
| `KIMI_SCOPE`, `KIMI_SUBJECT_FIELD` (default `sub`), `KIMI_LABEL_FIELD` (default `name`) | Generic provider, optional |

Generic authorize/token/userinfo URLs must be `https:` (`http:` only for `127.0.0.1` and `localhost` in tests). Provider order is `google`, `github`, `x`, `kimi`. With no provider enabled, publish/get/delete remains the anonymous product.

## HTTP contract

| Request | Result |
|---|---|
| `GET /auth/:provider` | Starts OAuth: `302` to the provider authorize URL with `state` and PKCE `S256`; sets the short-lived flow cookie. Optional `?return=` accepts only `/` and `/account` (default `/account`). Unknown or disabled provider: `302` to `/account?auth=unavailable`. |
| `GET /auth/:provider/callback` | Checks the flow cookie, `state` and provider; exchanges the code; sets the session cookie, clears the flow cookie and redirects to the return path. Failure redirects to `/account?auth=failed` (`denied` when the provider reports refusal). Provider error text is never echoed. |
| `POST /auth/logout` | Same-origin `Origin` required (missing also refused). Clears the session cookie. `204`. |
| `GET /api/me` | Signed out: `{ signed_in: false, providers }`. Signed in: provider, label, `limit: 10`, `retention_days: 180`, providers, and the own list newest first with entries `{ id, path: /s/<id>, published_at, expires_at, snapshot_id, host }`; expired list entries are dropped. |
| `DELETE /api/me` | Same-origin `Origin` required. Deletes unexpired listed objects whose stored owner matches this session, conditionally clears the read ETag and then deletes the user-record key and session cookie. A pre-commit list conflict answers `503` after retries and deletes nothing further, preserving the concurrent entry. R2 has no conditional physical delete: a publication landing between the clear and key removal can lose its list entry, but its object remains accessible by link/token until its original expiry (the owner accepts that limit). `200 { deleted: true, snapshots: n }` counts unexpired listed entries. No session: `401`; an absent list succeeds with `n: 0`. |
| `POST /api/snapshots` | Body is `snapshot.json` (`application/json`, max 8 MiB). Without a session: anonymous object with 30-day expiry and `"owner": false`. With a valid session: owned object with 180-day expiry, ordered in the user's list by publication time; an eleventh publication removes the oldest list entry and deletes that object best-effort only when its stored owner matches this session. Responses gain `expires_at` and `owner`; owned responses also have `rotated_id` (id or null). A replay never rotates the object it confirms out of its own list. If the user record cannot be written, the new object is removed and the answer is `503 store_failed`. A new publication returns `201`; a replay with matching recovery headers returns `200` and `replayed: true`. Mismatched bytes/token return `409 publication_conflict` and replace nothing. |
| `GET /s/:id` | A client whose `Accept` names `text/html` (non-zero q) and does not name `text/markdown` at least as strongly gets the HTML viewer with the embedded JSON and a brief no-JavaScript sheet: that is every browser. Every other client (no `Accept`, `*/*`, or `text/markdown` ahead of or level with `text/html`) gets the full sheet as `text/markdown; charset=utf-8`. Unlisted, `noindex`, `Vary: Accept`; a missing, deleted or expired id gives the designed HTML 404 or plain text by the same rule. |
| `GET /s/:id.md` | The full sheet, `text/markdown; charset=utf-8`, with the same cache/security/robots/expiry headers as the page. |
| `HEAD /s/:id` and `HEAD /s/:id.md` | Same status and headers as the matching GET, without a body. |
| `GET /api/snapshots/:id` | The stored JSON, plus `X-Snapshot-Expires: <ISO>` when expiry is known. |
| `HEAD /api/snapshots/:id` | `200` or `404` with the same headers, without a body. |
| `DELETE /api/snapshots/:id` | `Authorization: Bearer <delete_token>` or `X-Delete-Token`, or a same-origin session matching the object's owner. `200 { deleted: true, id }`; removes an owned id from its owner's list. |
| `DELETE /s/:id` | Same delete. |
| `GET /api/snapshots` | `405 { error: "method_not_allowed", message }` with `Allow: POST`. There is no anonymous index. |
| Other methods | `405` with the same JSON shape and an `Allow` header (`POST`; `GET, HEAD, DELETE` on id routes; `GET` on auth routes; `GET, DELETE` on `/api/me`). |
| Unknown `/api/` path | `404 JSON { error: "not_found", message: "API route not found." }` with the full security headers, `Cache-Control: no-store` and `X-Robots-Tag`, for every method; `HEAD` has no body. A path with an empty segment such as `/api//nope` still gets the HTML 404. |

`id` is 32 hex characters (128 random bits). A wrong or missing token is `401`. An unknown or expired id is `404`. Every JSON error body carries `error` and `message`. Any unknown path is `404` with `public/404.html`. A storage outage is `503` with `Retry-After: 30`; browsers get a designed "temporarily unavailable" page instead of JSON, which says it is not a report that the snapshot is missing. GET and HEAD on shared pages and JSON send `X-Snapshot-Expires: <ISO>` when the object has an expiry.

The sheet is deterministic Markdown with `\n` endings and no clock access. Every top-level snapshot key is rendered, including unknown keys through the generic renderer; brief mode omits the long tails by count and links to the full sheet. Multi-line values use fences longer than their backtick runs, and the HTML brief sheet is escaped into a `<pre>`. Unknown generic display paths are bounded to 512 characters and point to the complete JSON when truncated; nested malformed values use generic rendering rather than object-to-primitive coercion. `public/robots.txt` no longer disallows `/s/` or `/api/`, so any client may fetch those routes; `noindex` remains a request not to index the unlisted page, not access control.

`public/_headers` sends `/assets/*` as `Cache-Control: public, max-age=0, must-revalidate` and keeps `/assets/fonts/*` at `public, max-age=31536000, immutable`; each rule detaches the inherited value first (`! Cache-Control`). Observed on production on 2026-11-10: the custom domain serves `/assets/*.css`, `/assets/*.js` and `/og.png` with `Cache-Control: public, max-age=14400, must-revalidate`, while HTML is `max-age=0` and the same files on `*.pages.dev` are `max-age=0`. The four hours come from the zone's Browser Cache TTL, so after a deploy a returning visitor can run new HTML with old CSS and old ES modules for up to four hours. The setting that would make the edge honour `_headers` is Caching, Configuration, Browser Cache TTL, "Respect Existing Headers"; it is the owner's decision and has not been changed.

Rejected publishes: invalid UTF-8/JSON, a BOM, schema other than `xsnapshot/v1`, missing required keys, duplicate decoded keys, excessive nesting or complexity, identifier/secret matches, or a body over 8 MiB. The 8 MiB cap is a single-request limit, not a quota. The required keys match the collector's JSON check: `schema`, `snapshot_id`, `captured_at`, `host`, `os`, `hardware`, `storage`, `desktop`, `packages`, `config_index`, `artifacts`, `privacy`.

`xsnapshot validate` in the collector repo remains required. The browser checks supplied file hashes without uploading them; the server cannot attest to local files or human review. These checks are not a complete reproduction of the collector CLI. The importer limits local input to 4096 files / 64 MiB; directory drops also stop at 8192 traversal entries / 32 levels; snapshot JSON is capped at 8 MiB / 200,000 JSON tokens / nesting depth 64. See `IMPLEMENTATION.md` for validation scope and runtime verification limits.

## Handoff

`PLAN.md` is the v0 plan, milestones, what remains, and the open questions. `DEPLOY.md` is the go-live runbook. `VERIFICATION.md` records test, runtime and release results. Merging, production deployment and DNS changes need João's approval; on 2026-11-09 he approved merging the verified release work and deploying it to production. `AGENTS.md` records agent rules for this repo.

## License

MIT. See [LICENSE](LICENSE).



Saved private publishing receipts can be reopened on `/recover`. Import stays local; availability checks never send the token, and deletion requires a separate explicit confirmation. See `PUBLISH_RECOVERY.md` for validation, same-origin safeguards and interrupted-request limitations.


Docker inventory shows collector-reported section status, including missing/failed queries and legacy captures without endpoint information. Empty arrays are described as empty only when that query was reported successful; missing data never proves there are no containers. The local-transport marker is a claim in the snapshot, not verification of daemon identity or location. See [collector local-only inventory](https://github.com/VeigaPunk/xsnapshot-pc/pull/3) for the corresponding collector change.
