# Verification record

## Verified 2026-11-07

- `npm test`: **123 passed**, including pure functions, simulated DOM/R2 full
  application contract, installer fixtures and server-rendered summary safety.
- `npm run build:functions`: **passed**, real Wrangler Functions bundle compiled.
- **Six Chromium scenarios passed** against the real local Pages runtime and
  simulated R2, on desktop, 390 px and 320 px viewports.
- Covered local calculations, keyboard tabs, no external requests, CSV import,
  checklist download, complete-folder import, report/consent gate, exact JSON
  publish/read, shared HTML, saved deletion token and confirmed deletion.
- Inspected generated landing and gaming screenshots at all three widths.
  Overflow checks passed. This is not an exhaustive accessibility audit or a
  claim of testing every browser/real PC.
- Evidence: https://github.com/VeigaPunk/xsnapshot/actions/runs/42336633033
  (head `79c10a4a283ec57b69c9dcbcb0a3f5c78280d2d6`).
- The CI runner is pinned to Ubuntu 24.04, supported by the pinned Playwright
  version. An earlier ubuntu-latest run failed during browser installation
  after that alias moved to Ubuntu 26.04; it never reached browser tests.

The final follow-up improves narrow navigation, displays full selected game
labels and includes the API smoke runner in the desktop scenario. Its CI result
must be checked independently before merging.

## Execution boundaries

The development cloud host cannot start Pages due to interface/socket
restrictions (`uv_interface_addresses` system error). No syscall shim or
security bypass was used. The same source ran normally in CI without production
credentials. Workspace-local Wrangler logs are configured by the dev wrapper.

Production deployment, a real collector capture and actual game/model execution
are not verified. Synthetic fixture success is not evidence of hardware
compatibility, predicted FPS or successful restoration.

## Run on a supported Linux machine

```sh
npm ci
npm test
npm run build:functions
npx playwright install chromium
npm run test:browser
```

The browser runner starts and stops local Pages itself. It uses only synthetic
fixtures and local simulated R2. On a clean system, Playwright may require system
libraries; its error identifies missing packages. Install those through the
machine's normal approved package-management process.

For the API smoke separately, run `npm run dev` in one terminal, then
`npm run smoke` in another. Default URL is loopback `http://127.0.0.1:8788`.
Do not target production without approval: the smoke creates and deletes
synthetic snapshots.

## Remaining release gates

Collector distribution needs a legitimate reviewed tag/commit and real Linux
capture validation (see INSTALLER.md). Production Cloudflare deployment,
account/resource creation and domain/DNS changes remain separately gated.
