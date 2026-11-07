# Verification record

## Verified baseline, 2026-11-07

The exact website feature head `58237113a9ff9f6d291f1cd2cd9738e7f25a4468`
(PR #19) passed 218 Node tests, the Functions build, 33 Chromium scenarios and
23 real local Pages/R2 smoke assertions:
https://github.com/VeigaPunk/xsnapshot/actions/runs/42351612679

This is a feature-branch verification record, not a claim that the work is merged
or deployed. Earlier milestones remain in their PR histories. The current branch
must pass its own exact-head checks before integration.

## Browser coverage

The Playwright matrix keeps the full Chromium suite at 1440px desktop, 390px
mobile and 320px narrow viewports. It also runs high-impact workflows in Firefox
at desktop width and WebKit at 390px:

- Landing and native tools, local model-memory changes, keyboard tabs, gaming
  CSV/PresentMon import, snapshot comparison, checklist/report downloads and no
  unexpected external requests.
- Complete-folder import, integrity/report review, consent, exact-byte
  publication, server-rendered HTML, raw JSON and deletion.
- Local GGUF metadata and llama-bench analysis, invalid replacement, state
  clearing, safe report downloads and no file upload.
- Interrupted publication, saved receipt recovery in a fresh page, interrupted
  deletion, repeated actions and Back navigation.
- Explicit browser security headers and blocked inline scripts/event handlers,
  off-origin resources/connections, external forms, base replacement and framing.

Firefox/WebKit are targeted engine checks, not the full Chromium accessibility
and layout audit. Chromium retains inventory pagination/overflow, focused
keyboard/contrast/high-contrast checks and gaming baseline-comparison coverage.
A 390px WebKit run is not real iPhone/iOS Safari verification. The suite uses
Playwright's pinned browser builds on Ubuntu 24.04, not every installed browser
version, GPU or OS. It does not establish WCAG conformance or actual model/game
compatibility. The exact CI run is the record of which checks passed. Consent checkboxes retain native controls, with an explicit visible boundary on dark WebKit and keyboard Space/focus checks across the matrix.

There are no automatic retries: failures remain visible rather than being hidden
by a second attempt. Browser failures retain synthetic traces/screenshots. Private
receipt tokens are synthetic; recovery screenshots avoid displaying them.

## Execution boundaries

The development cloud host cannot start Pages due to interface/socket
restrictions (`uv_interface_addresses` system error). No syscall shim or
security bypass is used. CI runs local Pages and local simulated R2 without
production credentials. Workspace-local Wrangler logs are configured by the dev
wrapper. A browser installation/setup failure is not a passing browser test.

Production deployment, a new real collector capture and actual game/model
execution are not verified. Synthetic fixture success is not evidence of
hardware compatibility, predicted FPS or successful restoration.

## Run on a supported Linux machine

```sh
npm ci
npm test
npm run build:functions
npx playwright install chromium firefox webkit
npm run test:browser
```

To isolate an engine:

```sh
npm run test:browser -- --project=firefox
npm run test:browser -- --project=webkit
npm run test:browser -- --project=desktop --project=mobile --project=narrow
```

The runner starts and stops local Pages itself. It uses only synthetic fixtures
and local simulated R2. On a clean system, browser engines may need system
libraries. Install those through the machine's normal approved package-management
process. CI's ephemeral Ubuntu runner uses Playwright's `--with-deps` setup.

For the API smoke separately, run `npm run dev` in one terminal, then
`npm run smoke` in another. Default URL is loopback `http://127.0.0.1:8788`.
Do not target production without approval: the smoke creates and deletes
synthetic snapshots.

## Remaining release gates

Collector distribution needs an owner-approved license, reviewed version/source
and provenance, a code-only package, and real Linux capture/import validation
(see INSTALLER.md and the collector release runbook). Prepared packaging tooling
is not a release. Production Cloudflare deployment, account/resource creation and
domain/DNS changes remain separately gated.
