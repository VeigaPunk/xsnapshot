# xsnapshot.app — v0 plan (Claude / agent handoff)

**Living plan (canonical UI):** [xsnapshot.app v0 project plan](https://cursor.com/canvas/store-e8681dec-b59a-4a06-97cf-e097f1b7c4b7/64fcdab6-842f-40a7-80e9-980c09709ed2)


## Accounts, retention and readable links (2026-11-10)

The product now allows an optional account history; publishing without one is unchanged in purpose and gives a 30-day link. A signed-in owner has a 10-entry list, 180 days per owned snapshot, and oldest-first rotation when another is published beyond the limit. Sign-in providers are Google, GitHub, X and a generic OAuth provider for Kimi once its endpoints are known. This uses signed stateless cookies and R2 user records, not a fleet dashboard, account linking, a session database or an external identity SDK.

Expiry is stored on new objects, checked on reads and best-effort deleted then; a pre-release object with no expiry never expires unless the owner separately chooses a lifecycle rule. Deleting with the original token works for either owned or anonymous storage; owner-session deletion additionally needs an exactly same-origin Origin. Signed-in users may delete their listed account with the same-origin session. Owner secrets remain outside the repository. Setup, optional lifecycle effects and the release's required real-provider/real-size verification are in `DEPLOY.md`.

The link itself is now useful to a client that does not run JavaScript: a complete Markdown sheet renders every known section and generic unknown keys without parsing recorded data as markup. HTML pages retain the viewer and an escaped brief sheet; no third-party request, analytics beacon, never-expiring lifetime or config-body publication is promised. Retention, storage and the exact cookies are in `ACCOUNTS.md`; the route contract and environment variables are in `README.md`; the reader and credential rules are in `SECURITY_HEADERS.md`. This direction was released on 2026-11-10 with GitHub as the first configured provider; the checks are in `VERIFICATION.md`.

**Repo state (2026-11-10):** `main` @ `52347ca`; production deployment `ead96330` of 2026-11-10 has usernames and public addresses. PRs #1–#36 are merged on `main`: #32 is polish round two, #33 is accounts, the readable sheet and the new landing page, #34 is the shorter landing page and the cross-tab sign-in notice, #36 is usernames and public addresses. GitHub sign-in is configured on production; Google, X and Kimi are not. On 2026-11-09 João approved, for that release only: merging verified PRs once CI is green, deploying to production on xsnapshot.app, releasing the collector under MIT, and the local-file findings policy below. On 2026-11-10 João approved merging and deploying the polish round (PR #30), and later that day asked for the accounts release to be deployed. The standing rule in `AGENTS.md` (no merge / deploy / DNS without João) is unchanged for future work — see `DEPLOY.md`.

This file is the implementable brief. Prefer the canvas for the product narrative; keep this file in sync when milestones move.

---

## Usernames and public addresses (2026-11-10, merged in PR #36)

Owner's words: "ideally, should be xsnapshot.app/veigapunk/latest", "use my snapshot as example; not a mock one". A signed-in account can claim one username; the account page asks for it after sign-in (prefilled from the provider handle, skippable) and later shows the addresses, Change and Remove. The snapshots kept in the account are then public at `/<name>` (the one the owner shows there, default newest), `/<name>/latest`, `/<name>/lkg` (marked last known good, default newest) and `/<name>/<YYYY-MM-DD>`, each also as a `.md` sheet, served like `/s/<id>` and still `noindex`. Uniqueness is one R2 object per name created with `If-None-Match: *`; the remaining races are in `ACCOUNTS.md`. `public/_routes.json` keeps every static path out of the Functions worker. The landing's example is the owner's real snapshot at `/veigapunk/2026-11-10`; the three example links open that public address. The synthetic fixture stays for tests, `?demo=1`, the five tools and "Load sample".

---

## North star

A record of a machine, not a disk image. Secrets stay out. Nothing uploads unless the user explicitly publishes after a redaction preview. Domain: **xsnapshot.app**. Product repo: **VeigaPunk/xsnapshot**. Collector truth: **VeigaPunk/xsnapshot-pc** (`schema xsnapshot/v1`).

## Decision snapshot

| | |
|---|---|
| Product | Any-user Deathstart-style PC snapshots |
| Domain | xsnapshot.app (João owns) |
| Product repo | VeigaPunk/xsnapshot (private; old X-archive site gone) |
| Collector | VeigaPunk/xsnapshot-pc — `bin/xsnapshot` + `lib/xsnapshot.py`, plus optional `bin/xsnapshot-repo` + `lib/xsnapshot_repo.py`; MIT, release `v1.1.0` |
| Coord / Deathstart | VeigaPunk/xsnap_PC language only; **deathstart-app is out of v0** |
| Stack | Cloudflare Pages + R2 + Pages Functions; wrangler; client-side render |
| Auth | Optional account history (Google, GitHub, X and generic Kimi when configured) alongside unlisted id + delete token; publishing needs no account |
| Platforms | Linux first → Windows PowerShell → macOS |
| Deploy rule | No deploy / DNS / zone changes without João yes (2026-11-09 release approved) |

## Goals (current release)

- One-line install that runs the allow-listed Linux collector offline
- Local `snapshot.json` + `REPORT.md` with secrets redacted before write
- Optional drop-to-share with redaction preview → unlisted link + delete token
- Client-side viewer for specs, components, configs, wiring, packages
- Pages + R2 storage only; optional accounts using signed cookies and user records, no session database
- In-repo wrangler + DNS/domain handoff so a less-integrated agent can go live

## Non-goals

- Snapshot diffs / fleet dashboards
- Fleet dashboards, account linking and a session database (the integrated OAuth account history follows the accounts contract)
- Server-side collection or reading the visitor machine
- Analytics identity or auto-publish
- Invented quotas or metrics

## Repos and contracts

| Repo | Role | v0 use |
|---|---|---|
| VeigaPunk/xsnapshot | Product site + Functions + docs | Build here |
| VeigaPunk/xsnapshot-pc | Collector + plazir27 example + PRIVACY/WEBSITE | Format + install line source of truth |
| VeigaPunk/xsnap_PC | Deathstart coordination | Product language only |
| VeigaPunk/deathstart-app | Auth/Postgres/upload API | **Out of v0 — do not pull in** |

Contract: `xsnapshot-pc/docs/WEBSITE.md` (requirements, not shipped code). Align the product to it. The earlier tension between a `snapshot.json` drop and full `snapshots/<id>/` directory import is settled: the complete folder is the publish unit; a single JSON file is preview-only.

## Capture format

Schema `xsnapshot/v1`. Example tree (`snapshots/2026-10-19/`): `REPORT.md`, `ARTIFACTS.sha256`, `data/snapshot.json`, `applied/`, `etc/`, `packages/`, `system/`. Collector: Python stdlib only, read-only, no network. Allow-list primary; redactor defense-in-depth.

- **data/snapshot.json** — machine-readable source of truth (`schema` + collector metadata)
- **REPORT.md** — human inventory; privacy section must be reviewable before publish
- **ARTIFACTS.sha256** — seals artifact files; viewer verifies when bodies present
- **applied/ etc/ packages/ system/** — allow-listed configs; never execute as HTML/JS in the viewer

Unknown keys: ignore (additive). Unknown schema major (`xsnapshot/vN`): **fail closed** — never half-render.

## Architecture

```
User PC → Collector (xsnapshot-pc) → local snapshot.json + REPORT.md
                ↓ (opt-in drop)
         xsnapshot.app (Pages + viewer) → Pages Functions → R2 (JSON)
```

- Landing `/` — install command, local-first copy, share CTA
- Viewer — client-side from JSON; inert text rendering only
- API — `POST` publish → unguessable id + delete token; optional account history via `/api/me`; `GET /s/:id`; `DELETE` with token or matching owner session and Origin
- Storage — R2 object per snapshot, separate owned/owned-by-session and anonymous keys with expiry; user records in the same bucket, no Postgres

### File map (shipped)

| Path | Role |
|---|---|
| `public/index.html` | Landing: install, drop zone, sample; link-preview metadata, canonical URL and touch icon |
| `public/favicon.ico` | 32×32 PNG-in-ICO fallback icon, generated from `public/favicon.svg` by `node scripts/og-generate.mjs`; the SVG stays the primary icon link |
| `public/sitemap.xml` | Sitemap listing only `https://xsnapshot.app/`, referenced by the `Sitemap:` line in `public/robots.txt` |
| `public/view.html` | Viewer shell; `<!--SNAPSHOT-->` for Functions |
| `public/404.html`, `public/assets/status.css` | Designed, script-free not-found document (unknown paths; a missing or deleted share for browser clients) |
| `public/assets/{home,viewer,schema,import}.js` | Ingest, render, empty/failure states, shared validate/scan and the import rejections |
| `public/assets/{tokens,base,viewer,workbench,landing,status}.css` + `fonts/` | Design system (see `DESIGN.md`): tokens and self-hosted JetBrains Mono NL; shared chrome, controls and publication components; the rendered record; the local tools; the landing; the status pages |
| `public/recover.html` | Private recovery receipt: check or delete a prepared publication |
| `public/install.sh` | curl\|bash installer pinned to collector `v1.1.0` (LF via `.gitattributes`); names the optional private-repository command; see `INSTALLER.md` |
| `public/og.png`, `public/apple-touch-icon.png` | 1200×630 social card and 180×180 touch icon, generated by `node scripts/og-generate.mjs` |
| `functions/api/snapshots.js` + `snapshots/[id].js` | Publish / get / delete; 405 with `Allow` for other methods |
| `functions/api/[[path]].js` | JSON 404 for any `/api/` path no route handles, for every method |
| `public/assets/{account,account-state,username}.js` + `public/account.html` + `public/assets/account.css` | Account history, the username block and addresses, address pointers, provider choices, owner/session deletion, cookie-aware publish destination and accessible confirmation flows; `username.js` holds the name rules and reserved list shared with the server |
| `public/assets/agent-sheet*.js` | Deterministic full/brief Markdown sheet with known sections, generic unknown keys and data-safe fences/inline text |
| `functions/auth/[provider].js`, `functions/auth/[provider]/callback.js`, `functions/auth/logout.js` | Generic + built-in provider sign-in redirects/session clear with origin checking |
| `functions/api/me.js`, `functions/api/me/{username,pins}.js` | Own-account history, username, pointers and account deletion; no anonymous index |
| `functions/_lib/{session,oauth,users,usernames}.js` | Signed cookies, provider clients/identity, conditional own-list writes, rotation, pointers and username claims |
| `functions/s/[id].js`, `functions/[username]/{index,[address]}.js` | HTML viewer or sheet for a published id and for the username addresses; designed 404 for browser clients |
| `functions/_lib/{http,store,snapshot-delete,snapshot-page,addresses,address-route,account-request,security,status-page,share-summary}.js` | Shared helpers, header defaults, page/sheet serving, address resolution, the 503 document and the no-JS share summary |
| `public/_routes.json`, `scripts/function-routes.mjs` | Which requests invoke a Function, and the local check that lists them |
| `scripts/{smoke,wrangler-local}.mjs`, `scripts/og-{generate,card.html,card.css,touch-icon.svg}` | Smoke contract, local runtime, social-card generation |
| `test/*.test.mjs`, `e2e/*.spec.mjs` | Unit/DOM tests and the Playwright browser suite |
| `wrangler.toml` | Pages + R2 binding `SNAPSHOTS` → `xsnapshot-snapshots` |
| `DEPLOY.md` | Gated go-live runbook |
| `AGENTS.md` | Agent rules for this repo |

## User flows

1. **Capture locally** — one-line install; writes under `snapshots/<date>/` with redaction. Nothing leaves the machine.
2. **Validate** — `./bin/xsnapshot validate` (+ tests). Structure and artifact hashes must pass before any publish path.
3. **Optional share** — drop the complete `snapshots/<id>/` folder on the site (a single `snapshot.json` is preview-only). Viewer renders locally first. Integrity checks, identifier scan of the JSON, and a list of local-only files with identifier-shaped text. Explicit REPORT review confirm, plus a second acknowledgement when local files are listed → publish.
4. **Unlisted link** — `https://xsnapshot.app/s/<id>` + delete token. No account is required; without one it lives 30 days.
5. **Optional account history** — with a configured provider, publication adds an own 10-entry list and a 180-day lifetime. Anonymous remains available with 30 days. Owned objects are `owned/<id>.json`; anonymous objects use `snapshots/<id>.json`, each with an expiry checked on reads.
6. **A readable link** — `/s/<id>.md` and non-HTML `Accept` clients get the full Markdown sheet. HTML retains the viewer and a brief no-JavaScript sheet; unlisted shared responses stay noindex.

## Privacy gate (from WEBSITE.md + PRIVACY.md)

Publishing requires all of:

- [x] Structure + artifact hash validation passes (seal, index, config coverage, counts, report present; failures block)
- [x] Raw-identifier scan (UUID, MAC, IPv4, IPv6, machine/boot-ID, literal secrets) of the published JSON clean — hard block, no override, enforced in the browser and again by the server
- [x] Human confirmation of REPORT.md privacy section + excluded-material list
- [x] Gate runs on the exact bytes being published (only the exact `data/snapshot.json` text is uploaded)

Two levels (owner decision, 2026-11-09): identifier-shaped text in the published JSON is a hard block; identifier-shaped text in local-only `etc/` / `applied/` files does not block, but each such file is listed by path, rule kind and count (never the matched text) and publishing requires a second explicit acknowledgement. Scan precision for real captures (systemd unit names, loopback IPv4, package versions) is documented in `PRIVACY_SCAN.md`. See `IMPLEMENTATION.md` for deliberate collector-validation differences.

## Domain and Cloudflare

The Pages project `xsnapshot` exists with `xsnapshot.app`, `www.xsnapshot.app` and `xsnapshot.pages.dev` attached; the zone is on Cloudflare and no DNS change is needed. The R2 bucket `xsnapshot-snapshots` was created on 2026-11-09. Runbook: `DEPLOY.md` (verify → preview deploy → production deploy → verify curls → rollback).

## Milestones

| ID | Item | Status |
|---|---|---|
| M0 | Plan (this file + canvas Page) | **Done** |
| M1 | Scaffold: landing, viewer shell, sample JSON, wrangler | **Done** (PR #1) |
| M2 | Functions: publish / get / delete + R2; local `wrangler pages dev` smoke | **Done** (PR #1) |
| M3 | Privacy gate UI + identifier scan aligned to xsnapshot-pc tests | **Done** — verified in real Chromium and Firefox and against the real local Pages runtime on 2026-11-09 (`VERIFICATION.md`) |
| M4 | Install line points at **tagged** xsnapshot-pc release; Linux copy verified | **Done** — collector `v1.1.0` (MIT, commit `f85db153`, adds the optional `xsnapshot-repo`); `install.sh` pinned to tag and commit (`INSTALLER.md`); real install run verified on Arch Linux for `v1.0.0` (2026-11-09) and `v1.1.0` (2026-11-10) |
| M5 | João review → merge site PRs | **Done** — PRs #1–#26 merged; release PR approved to merge once CI is green |
| M6 | Cloudflare Pages + R2 + xsnapshot.app DNS/TLS | **Done 2026-11-09** — live on `xsnapshot.app`; deployment and checks recorded in `VERIFICATION.md` |
| M7 | Windows PowerShell collector port | Post-v0 launch (collector repo) |
| M8 | macOS collector port | Post-v0 launch (collector repo) |

## What remains

Work **in this repo** unless the change belongs in `xsnapshot-pc`. Prefer small PRs. Merge, deploy and DNS still need João.

1. WebKit runs only in CI (Ubuntu 24.04); Playwright's WebKit build does not launch on Arch.
2. Real collector captures have been verified only on Arch Linux.
3. Collector PRs still open in `xsnapshot-pc`: #6 (portable captures) and #7 (Windows, draft).
4. The collector tag `v1.1.0` is unsigned.
5. Optional: redirect `www` → apex (today both are served).
6. Real sign-in for Google, X and Kimi once each is configured (GitHub sign-in and a real-size publish were checked on production on 2026-11-10); the optional anonymous lifecycle rule is João's decision.
7. Keep `npm test` + `npm run smoke` green (Node ≥ 22 for wrangler).

## Open questions (João)

1. **Import unit** — **Resolved:** complete folder to publish; single JSON as preview only (shipped implementation).
2. **Install distribution** — **Resolved 2026-11-10:** public xsnapshot-pc tag `v1.1.0` under MIT; `install.sh` pinned to tag and commit, with an optional private-repository command in the same release.
3. **www** — **Resolved as current state:** dual-hosted (`www.xsnapshot.app` attached alongside the apex). A redirect remains optional.
4. **Retention** — **Resolved 2026-11-10:** new anonymous objects live 30 days, owned snapshots 180 days; expiry is read-enforced and best-effort deleted. Each user keeps 10 and a newer publication rotates the oldest. Historic objects without expiry never expire except if João explicitly chooses an anonymous-prefix R2 lifecycle rule.
5. **Publish gate** — **Resolved 2026-11-09:** hard block for the published JSON; acknowledgement for local-only files.
6. **Browser Cache TTL** — **Resolved 2026-11-10:** the zone's four-hour Browser Cache TTL made the custom domain serve `/assets/*` with `max-age=14400` even though `public/_headers` asks for `max-age=0, must-revalidate`, so a returning visitor could run new HTML with old CSS and ES modules for up to four hours. The setting (Caching → Configuration → Browser Cache TTL) is now "Respect Existing Headers" and the custom domain sends the `_headers` value.

## Verify

```bash
npm ci          # Node >= 22 recommended
npm test
npm run dev     # http://127.0.0.1:8788 (override with XSNAPSHOT_PORT)
npm run smoke
```

Deploy follows `DEPLOY.md`; future deploys remain gated on João.


## Current implementation receipt

See `IMPLEMENTATION.md` for the dated implementation receipts and `VERIFICATION.md` for test and runtime evidence.
