# M3 implementation and M6 handoff

## Scope shipped by this change

- Complete folder selection or folder drop. JSON-only input is a **local preview**, not publishable. No ZIP/tar extraction is added.
- Browser checks exact snapshot text, report availability, every selected file against `ARTIFACTS.sha256`, exact seal/index coverage, artifact byte sizes/SHA-256, config membership/hash/size/redaction counts, privacy config count, package counts, and raw identifier shapes in `etc/` and `applied/`.
- REPORT.md is shown as inert text. Publishing requires the explicit report/excluded-material/privacy-review checkbox. Only original snapshot JSON is sent. Artifact and report bodies never leave the browser.
- Server independently checks the exact JSON submitted and refuses privacy matches, duplicate decoded keys, excessive nesting, invalid UTF-8/BOM and oversized requests. It never echoes suspected secret values in errors. The body is bounded while reading, not after an unbounded allocation.
- Removed publish-anyway. Long fields and object keys are scanned; known digest fields are exempt only when exactly 64 hex characters. Package-version notices are restricted to actual package inventory elements, not arbitrary path prefixes.
- Repeated publish is disabled after success or an uncertain network result; loading a new file cannot replace an in-flight publish. Stale import results cannot replace a newer selection.

## Explicit limits

Regex checks are conservative heuristics, not proof that every secret was removed. Recognized package inventory version strings retain informational four-part-number notices. No network-address exception applies to arbitrary objects under `packages`, `os`, or other metadata.

Browser integrity checking is not cryptographic proof of authorship, and does not reproduce every `xsnapshot validate` behavior. The collector's seed-specific minimum of 100 artifacts/configs is deliberately not imposed on other machines. Run the collector's own validation before sharing. The server receives JSON only, so it cannot independently verify local report/artifact bodies or prove a human actually reviewed them.

## Installer / M4

The collector releases API returned no published releases on 2026-11-05. No existing release tag/commit was verified. `install.sh` therefore exits before download or execution; it no longer follows moving default-branch HEAD. A tag and exact commit must be independently verified and filled in before enabling distribution. An existing destination must match the official origin, pinned commit, and clean worktree. No collector release/tag was created and no collector code was changed.

## Verification

Node v24.22.1 satisfies this repository's Node >=22 requirement. `npm ci` succeeded using a workspace-local npm cache. `npm test` covers the privacy regressions, directory integrity, exact stored bytes and publish/get/view/delete with an explicitly in-memory R2 contract double. It is not a Cloudflare runtime test.

Wrangler 4.158.0 compiled the Functions and parsed the local R2 binding, but local Pages runtime startup failed with `uv_interface_addresses` / sandbox system error. Thus `npm run smoke` against Wrangler remains unverified. Chromium similarly failed at socket creation (`Operation not permitted`), so no browser screenshots or real-browser QA are claimed.

## Remaining for M6 go-live

1. Independent review of the draft PR and a green `npm test` + real `npm run smoke` on a normal Node >=22 environment. Review desktop/mobile folder selection, errors, repeated clicks and back/forward flows in a real browser.
2. Publish/select a legitimate collector release, then verify and pin its tag/commit before enabling the installer. Linux collector execution remains to be verified for that exact pin.
3. João approves merge and separately approves production deployment. Run `DEPLOY.md` with the authorized Cloudflare account and R2 bucket binding, then verify Pages before domain cutover.
4. João chooses `www` handling and authorizes DNS/custom-domain/TLS steps. No such changes have been made.
