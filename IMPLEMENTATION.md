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
