# xsnapshot.app — v0 plan (Claude / agent handoff)

**Living plan (canonical UI):** [xsnapshot.app v0 project plan](https://cursor.com/canvas/store-e8681dec-b59a-4a06-97cf-e097f1b7c4b7/64fcdab6-842f-40a7-80e9-980c09709ed2)

**Repo state (2026-11-10):** `main` @ `77e5872`; production serves `a9afb0c` (deployment `5d6ab984`, the 2026-11-10 polish release; the previous deployment `6ab943b2` of `2ca8c8d` is the rollback target). PRs #1–#31 are merged on `main`; later commits on `main` record the release and change documents only. Polish round two sits on `ship/polish-2` (base `77e5872`, head `26dde6f`): not merged and not deployed. On 2026-11-09 João approved, for that release only: merging verified PRs once CI is green, deploying to production on xsnapshot.app, releasing the collector under MIT, and the local-file findings policy below. On 2026-11-10 João approved merging and deploying the polish round (PR #30). The standing rule in `AGENTS.md` (no merge / deploy / DNS without João) is unchanged for future work — see `DEPLOY.md`.

This file is the implementable brief. Prefer the canvas for the product narrative; keep this file in sync when milestones move.

---

## North star

A record of a machine, not a disk image. Secrets stay out. Nothing uploads unless the user explicitly publishes after a redaction preview. Domain: **xsnapshot.app**. Product repo: **VeigaPunk/xsnapshot**. Collector truth: **VeigaPunk/xsnapshot-pc** (`schema xsnapshot/v1`).

## Decision snapshot

| | |
|---|---|
| Product | Any-user Deathstart-style PC snapshots |
| Domain | xsnapshot.app (João owns) |
| Product repo | VeigaPunk/xsnapshot (private; old X-archive site gone) |
| Collector | VeigaPunk/xsnapshot-pc — `bin/xsnapshot` + `lib/xsnapshot.py`; MIT, release `v1.0.0` |
| Coord / Deathstart | VeigaPunk/xsnap_PC language only; **deathstart-app is out of v0** |
| Stack | Cloudflare Pages + R2 + Pages Functions; wrangler; client-side render |
| Auth | None in v0 (unlisted id + delete token) |
| Platforms | Linux first → Windows PowerShell → macOS |
| Deploy rule | No deploy / DNS / zone changes without João yes (2026-11-09 release approved) |

## Goals (in v0)

- One-line install that runs the allow-listed Linux collector offline
- Local `snapshot.json` + `REPORT.md` with secrets redacted before write
- Optional drop-to-share with redaction preview → unlisted link + delete token
- Client-side viewer for specs, components, configs, wiring, packages
- Pages + R2 storage only; no accounts
- In-repo wrangler + DNS/domain handoff so a less-integrated agent can go live

## Non-goals (out of v0)

- Snapshot diffs / fleet dashboards
- Accounts, better-auth, Postgres, TanStack Start (deathstart-app path)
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
- API — `POST` publish → unguessable id + delete token; `GET /s/:id`; `DELETE` with token
- Storage — R2 object per snapshot; no Postgres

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
| `public/install.sh` | curl\|bash installer pinned to collector `v1.0.0` (LF via `.gitattributes`); see `INSTALLER.md` |
| `public/og.png`, `public/apple-touch-icon.png` | 1200×630 social card and 180×180 touch icon, generated by `node scripts/og-generate.mjs` |
| `functions/api/snapshots.js` + `snapshots/[id].js` | Publish / get / delete; 405 with `Allow` for other methods |
| `functions/api/[[path]].js` | JSON 404 for any `/api/` path no route handles, for every method |
| `functions/s/[id].js` | HTML viewer for published id; designed 404 for browser clients |
| `functions/_lib/{http,store,snapshot-delete,security,status-page,share-summary}.js` | Shared helpers, header defaults, the 503 document and the no-JS share summary |
| `scripts/{smoke,wrangler-local}.mjs`, `scripts/og-{generate,card.html,card.css,touch-icon.svg}` | Smoke contract, local runtime, social-card generation |
| `test/*.test.mjs`, `e2e/*.spec.mjs` | Unit/DOM tests and the Playwright browser suite |
| `wrangler.toml` | Pages + R2 binding `SNAPSHOTS` → `xsnapshot-snapshots` |
| `DEPLOY.md` | Gated go-live runbook |
| `AGENTS.md` | Agent rules for this repo |

## User flows

1. **Capture locally** — one-line install; writes under `snapshots/<date>/` with redaction. Nothing leaves the machine.
2. **Validate** — `./bin/xsnapshot validate` (+ tests). Structure and artifact hashes must pass before any publish path.
3. **Optional share** — drop the complete `snapshots/<id>/` folder on the site (a single `snapshot.json` is preview-only). Viewer renders locally first. Integrity checks, identifier scan of the JSON, and a list of local-only files with identifier-shaped text. Explicit REPORT review confirm, plus a second acknowledgement when local files are listed → publish.
4. **Unlisted link** — `https://xsnapshot.app/s/<id>` + delete token. No account.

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
| M4 | Install line points at **tagged** xsnapshot-pc release; Linux copy verified | **Done** — collector `v1.0.0` (MIT); `install.sh` pinned to tag and commit (`INSTALLER.md`); real capture verified on Arch Linux |
| M5 | João review → merge site PRs | **Done** — PRs #1–#26 merged; release PR approved to merge once CI is green |
| M6 | Cloudflare Pages + R2 + xsnapshot.app DNS/TLS | **Done 2026-11-09** — live on `xsnapshot.app`; deployment and checks recorded in `VERIFICATION.md` |
| M7 | Windows PowerShell collector port | Post-v0 launch (collector repo) |
| M8 | macOS collector port | Post-v0 launch (collector repo) |

## What remains

Work **in this repo** unless the change belongs in `xsnapshot-pc`. Prefer small PRs. Merge, deploy and DNS still need João.

1. WebKit runs only in CI (Ubuntu 24.04); Playwright's WebKit build does not launch on Arch.
2. Real collector captures have been verified only on Arch Linux.
3. Collector PRs still open in `xsnapshot-pc`: #6 (portable captures) and #7 (Windows, draft).
4. The collector tag `v1.0.0` is unsigned.
5. Optional: redirect `www` → apex (today both are served).
6. Retention policy (open question 4).
7. Keep `npm test` + `npm run smoke` green (Node ≥ 22 for wrangler).

## Open questions (João)

1. **Import unit** — **Resolved:** complete folder to publish; single JSON as preview only (shipped implementation).
2. **Install distribution** — **Resolved 2026-11-09:** public xsnapshot-pc tag `v1.0.0` under MIT; `install.sh` pinned to tag and commit.
3. **www** — **Resolved as current state:** dual-hosted (`www.xsnapshot.app` attached alongside the apex). A redirect remains optional.
4. **Retention** — Open. Today objects stay until deleted with the token.
5. **Publish gate** — **Resolved 2026-11-09:** hard block for the published JSON; acknowledgement for local-only files.
6. **Browser Cache TTL** — Open. The zone's four-hour Browser Cache TTL makes the custom domain serve `/assets/*` with `max-age=14400` even though `public/_headers` asks for `max-age=0, must-revalidate` (observed on production 2026-11-10), so a returning visitor can run new HTML with old CSS and ES modules for up to four hours. The setting is Caching → Configuration → Browser Cache TTL → "Respect Existing Headers"; it has not been changed.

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
