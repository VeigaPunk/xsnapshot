# Verification record

## Cloud checks, 2026-11-07

- `npm test`: **123 passed**, including pure functions, simulated DOM/R2 full
  application contract, installer fixtures and server-rendered summary safety.
- `npm run build:functions`: **passed**, real Wrangler Functions bundle compiled.
- `npx playwright test --list`: six browser scenarios discovered across desktop,
  390 px and 320 px. Discovery alone is not a browser test pass.
- Cloud Pages dev startup is blocked by the host's interface/socket restrictions
  (`uv_interface_addresses` system error). No syscall shim or security bypass
  was used. Workspace-local Wrangler log output is configured by the dev wrapper.
- Real Pages runtime, screenshots and live deployment are not yet verified.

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
libraries; its error identifies the missing packages. Install those through the
machine's normal approved package-management process.

For the API contract smoke separately, run `npm run dev` in one terminal, then
`npm run smoke` in another. Default URL is loopback `http://127.0.0.1:8788`.
Do not point the smoke runner at a production service without approval: it
creates and deletes synthetic snapshots.

## Remaining release gates

Collector distribution needs a legitimate reviewed tag/commit and real Linux
capture validation (see INSTALLER.md). Production Cloudflare deployment,
account/resource creation and domain/DNS changes remain separate gated actions.
