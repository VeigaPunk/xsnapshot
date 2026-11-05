# xsnapshot.app — v0 plan (Claude / agent handoff)

**Living plan (canonical UI):** [xsnapshot.app v0 project plan](https://cursor.com/canvas/store-e8681dec-b59a-4a06-97cf-e097f1b7c4b7/64fcdab6-842f-40a7-80e9-980c09709ed2)

**Repo state:** `main` @ post–PR #2 (`PLAN.md` / `DEPLOY.md` / `AGENTS.md` + Windows-safe `bash -n`). Site scaffold + Functions + tests shipped in PR #1. **Do not deploy or touch DNS until João says so** — see `DEPLOY.md`.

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
| Collector | VeigaPunk/xsnapshot-pc — `bin/xsnapshot` + `lib/xsnapshot.py` |
| Coord / Deathstart | VeigaPunk/xsnap_PC language only; **deathstart-app is out of v0** |
| Stack | Cloudflare Pages + R2 + Pages Functions; wrangler; client-side render |
| Auth | None in v0 (unlisted id + delete token) |
| Platforms | Linux first → Windows PowerShell → macOS |
| Deploy rule | No deploy / DNS / zone changes without João yes |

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

Contract: `xsnapshot-pc/docs/WEBSITE.md` (requirements, not shipped code). Align the product to it. Known tension: João originally briefed `snapshot.json` drop; WEBSITE.md prefers full `snapshots/<id>/` directory import — see Open questions.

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
| `public/index.html` | Landing: install, drop zone, sample |
| `public/view.html` | Viewer shell; `<!--SNAPSHOT-->` for Functions |
| `public/assets/{home,viewer,schema,app.css}.js` | Ingest, render, shared validate/scan |
| `public/install.sh` | curl\|bash → clone xsnapshot-pc, collect (LF via `.gitattributes`) |
| `functions/api/snapshots.js` + `[id].js` | Publish / get / delete |
| `functions/s/[id].js` | HTML viewer for published id |
| `functions/_lib/{http,store,snapshot-delete}.js` | Shared helpers |
| `scripts/smoke.mjs`, `test/schema.test.mjs` | Contract + unit tests |
| `wrangler.toml` | Pages + R2 binding `SNAPSHOTS` → `xsnapshot-snapshots` |
| `DEPLOY.md` | Gated go-live runbook |
| `AGENTS.md` | Agent rules for this repo |

## User flows

1. **Capture locally** — one-line install; writes under `snapshots/<date>/` with redaction. Nothing leaves the machine.
2. **Validate** — `./bin/xsnapshot validate` (+ tests). Structure and artifact hashes must pass before any publish path.
3. **Optional share** — drop `snapshot.json` (or directory — open Q) on the site. Viewer renders locally first. Redaction / identifier scan preview. Explicit confirm → publish.
4. **Unlisted link** — `https://xsnapshot.app/s/<id>` + delete token. No account.

## Privacy gate (from WEBSITE.md + PRIVACY.md)

Publishing should require all of:

- [ ] Structure + artifact hash validation passes
- [ ] Raw-identifier scan (UUID, MAC, IPv4, machine/boot-ID, literal secrets) clean
- [ ] Human confirmation of REPORT.md privacy section + excluded-material list
- [ ] Gate runs on the exact bytes being published

**Implemented in the current proposal:** directory selection/drop with local seal/index/config hash review and inert REPORT.md display; JSON-only stays preview-only. Explicit human review is required in the browser, identifier matches hard-block without override, and the server independently scans the exact JSON. See `IMPLEMENTATION.md` for deliberate collector-validation differences and outstanding runtime QA.

## Domain and Cloudflare

Wire everything possible in-repo; live DNS / account changes wait for João. Checklist lives in `DEPLOY.md` (wrangler login → R2 → Pages project → deploy → custom domain → verify curls → rollback).

## Milestones

| ID | Item | Status |
|---|---|---|
| M0 | Plan (this file + canvas Page) | **Done** |
| M1 | Scaffold: landing, viewer shell, sample JSON, wrangler | **Done** (PR #1) |
| M2 | Functions: publish / get / delete + R2; local `wrangler pages dev` smoke | **Done** (PR #1) |
| M3 | Privacy gate UI + identifier scan aligned to xsnapshot-pc tests | **Implemented for review** — hard-block, exact-byte gate, directory seal/report checks; real Pages/browser QA pending |
| M4 | Install line points at **tagged** xsnapshot-pc release; Linux copy verified | **Blocked** — no verified tagged release; installer fails closed rather than running default-branch HEAD |
| M5 | João review → merge site PRs | **Done** for scaffold + handoff docs (PR #1, #2). Further feature PRs still need his yes for deploy |
| M6 | Cloudflare Pages + R2 + xsnapshot.app DNS/TLS | **Blocked** — wait for João; run `DEPLOY.md` |
| M7 | Windows PowerShell collector port | Post-v0 launch (collector repo) |
| M8 | macOS collector port | Post-v0 launch (collector repo) |

## What Claude / next agent should implement next

Work **in this repo** unless the change belongs in `xsnapshot-pc`. Prefer small PRs. Do not deploy or edit DNS.

1. **Decide with João (or implement the preferred path):** import unit — full `snapshots/<id>/` directory (canvas preference for fidelity) vs stay JSON-only MVP. If directory: folder/zip pick, client-side `data/snapshot.json` read, optional `ARTIFACTS.sha256` verify, REPORT.md privacy review UI — without uploading artifact bodies unless product says so.
2. **Tighten M3 privacy gate** to match WEBSITE.md: hard-block on scan hits (or make override an explicit João-approved UX); run gate on exact publish bytes; surface REPORT.md when available.
3. **M4:** pin `install.sh` to a tagged xsnapshot-pc release (byte-identical), keep Linux verified.
4. Keep `npm test` + `npm run smoke` green (Node ≥ 22 for wrangler).
5. When João says go-live: execute `DEPLOY.md` only — paste verification curls back.

## Open questions (João)

1. **Import unit** — Prefer directory for fidelity; JSON-only as MVP if needed.
2. **Install distribution** — public xsnapshot-pc tag vs thin wrapper in product repo.
3. **www** — redirect www → apex or dual-host.
4. **Retention** — unlisted forever vs idle TTL (later).
5. **Publish gate** — hard-block on identifier hits vs confirm-and-publish-anyway.

## Verify

```bash
npm ci          # Node >= 22 recommended
npm test
npm run dev     # http://127.0.0.1:8788
npm run smoke
```

Deploy remains gated on João — `DEPLOY.md`.


## Current implementation receipt

See `IMPLEMENTATION.md` for the directory-import choice, exact checks, test evidence and M6 blockers. Feature work remains in a draft PR; no merge, deployment or DNS action is implied.
