# Verification record

## Verified on a real host, 2026-11-09

Host: Arch Linux workstation, Node v24.21.0, Wrangler 4.158.0.

- `npm test`: 273 passing on `9e65c0e`. Today's changes add more tests; the
  final count is recorded by CI on the release PR.
- `npm run build:functions` compiles.
- Real local Pages runtime with simulated R2 started normally on this host.
  `npm run smoke`: 26/26 assertions passed against it.
- Real browsers: Chromium desktop/mobile/narrow 51 passed, 0 failed; Firefox 14
  passed, 0 failed. Both runs predate the local-file-findings spec added today;
  that spec's result is recorded by CI on the release PR.
- WebKit cannot launch natively on Arch: Playwright's WebKit build needs Ubuntu
  libraries (libicu 66, `libxml2.so.2`, `libwebp.so.6`, `libffi.so.7`). It does
  run on this host inside the official Playwright image:
  `docker run --rm --ipc=host -v "$PWD":/work -w /work mcr.microsoft.com/playwright:v1.56.1-noble npx playwright test`.
  Two full runs of all five projects passed there (82 of 82 each), plus four
  repeats of the folder-import specs in WebKit.
- Directory-upload flake on CI: in three CI runs on 2026-11-09, one
  folder-import scenario timed out (WebKit twice, Firefox once,
  a different scenario each time). Both traces inspected show Playwright's
  `setInputFiles(directory)` / `fileChooser.setFiles` call never returning
  although the page had already imported and rendered the folder. A likely
  cause, from reading Playwright 1.56.1: it attaches its `input` listener
  concurrently with the directory upload, so the event can be missed on a slow
  runner. This is not proven. Reruns of the same commits passed, and it was
  not reproduced locally.

Real collector capture:

- Collector `VeigaPunk/xsnapshot-pc` at the release commit
  (`v1.0.0`, `022c6f91eaf0e84b55b2c53e92218e6c7ef39e4f`) collected a no-sudo
  capture of this workstation: 684 artifacts, 228 redactions.
  `xsnapshot validate` passed. A same-day rerun refused to overwrite; `--force`
  recaptured.
- The viewer rendered that capture (JSON about 496 KB) with no page errors and
  no horizontal overflow.
- Before today's fixes the site rejected that capture with `privacy_blocked`,
  in the browser and from `POST /api/snapshots` (HTTP 400). Every hit was a
  false positive: systemd unit instance names such as `user@1000.service`
  matched the e-mail rule, a loopback URL in a unit description matched IPv4,
  and version strings in `packages.largest` matched IPv4. Separately, 9 of 684
  local `etc/`/`applied/` files contained identifier-shaped text (an upstream
  example hex value in a config comment, a firewall tool's hex-encoded rule
  comment, md5-like strings and an `API_KEY` placeholder in documentation
  files).
- After today's changes the importer reports the capture as integrity-verified,
  the JSON gate passes with zero review findings, and 9 local files are listed
  for acknowledgement. See `PRIVACY_SCAN.md` for the scan rules.

Only Arch Linux has been captured for real. Production deployment is not part
of this section; see `## Production release record`.

## Polish round, 2026-11-10

Tree: branch `ship/polish` at `7b7a11b` (base `5943c41`), before the release.
Commits after it on the branch change documents only. Host: the Arch Linux
workstation above. These runs did not touch production.

- `npm test`: 372 passed, 0 failed.
- `npm run build:functions` compiles.
- Chromium desktop/mobile/narrow and Firefox, run on the host with no retries:
  78 passed, 0 failed. The folder-import scenario's own `npm run smoke` run
  against the local Pages runtime ended `smoke ok`.
- WebKit, in the official Playwright 1.56.1 container
  (`docker run --rm --ipc=host -u "$(id -u):$(id -g)" -e HOME=/tmp -v "$PWD":/work -w /work mcr.microsoft.com/playwright:v1.56.1-noble npx playwright test --project=webkit`):
  15 passed, 0 failed, including the new section-navigation scenario.

Checked by hand against the local Pages runtime, in headless Chromium and in
a desktop Chrome session. The request checks were made on `7b7a11b`; the
browser checks were made on `9062016` or earlier commits of this branch, and
nothing under `public/` changed between `9062016` and `7b7a11b`.

- `/nope` answers 404 with the designed document and the CSP, and no
  `X-Robots-Tag` (the document carries the robots meta). `/s/<unknown id>`
  with `Accept: text/html` answers 404 with the same document,
  `Cache-Control: private, no-store` and `X-Robots-Tag: noindex, nofollow`;
  with a non-HTML `Accept` it answers `404 text/plain` "Snapshot not found.".
- `HEAD /s/<unknown id>` with `Accept: text/html` answers 404 with the HTML
  content type and no body. For a locally published synthetic snapshot,
  `HEAD /s/<id>` answers 200 with no body and GET answers 200 with the page;
  the snapshot was deleted afterwards. `PATCH /api/snapshots` answers 405 JSON
  with `Allow: POST`.
- `/view.html` with no data shows the empty state with both actions.
  `/view.html?demo=1#%` renders all 18 sections.
- Scroll marker: wheel steps of 60px over the sample, comparing the marked
  link with the documented rule. 0 disagreements in 223 steps at 1440px
  (sidenav) and in 276 steps at 390px (section menu).
- Section history in Chrome: a jump to Storage sets `#storage` and focuses the
  heading 163px from the top; Back restores the earlier position and an empty
  hash; Forward returns to the section; activating the same link again adds no
  history entry.
- Import rejection in Chrome: the progress text is set on the status region
  that already existed, then cleared, then exactly one alert is inserted. The
  empty status region computes `display: block` with zero height.
- Keyboard focus in Chrome: pill links keep their pill radius, inline links
  take the 4px ring corner.
- `node scripts/og-generate.mjs` reproduced the committed `og.png` and
  `apple-touch-icon.png` byte for byte; the card was inspected at 1200px and
  at 300px.

CI on PR #30 at `fa5d0ff`: 372 Node tests passed; across all five browser
projects 92 scenarios passed and 1 was flaky. The flaky one was WebKit's
interrupted-publication scenario (`e2e/publication-recovery.spec.mjs`): it
timed out in `setInputFiles(folder)` and passed on retry, the same call as the
directory-upload flake described above. Its trace was not inspected.
https://github.com/VeigaPunk/xsnapshot/actions/runs/42755927217

Not verified by these runs: real iOS Safari, WebKit outside the container and
CI, and a screen reader speaking the announcements (only the order of DOM
changes was observed). Production behaviour, including the custom 404 on
Cloudflare's edge, was checked at release; see `## Production release record`.

## Polish round two, 2026-11-10 (merged and deployed 2026-11-10)

Tree: branch `ship/polish-2` at `fd45c79` (base `77e5872`), then at `6b93c81`
after three later changes (below). Host: the Arch Linux workstation above. These
runs did not touch production, which served `a9afb0c` at the time.

- `npm test`: 389 passed, 0 failed.
- `npm run build:functions` compiles.
- Chromium desktop/mobile/narrow and Firefox, run on the host with no retries:
  88 passed, 0 failed, and the folder-import scenario's `npm run smoke` run
  ended `smoke ok`.
- WebKit, in the official Playwright 1.56.1 container (the command above with
  `-e CI=`): 16 passed, 0 failed.

Changes after `fd45c79`, re-verified on `6b93c81`: `robots.txt` no longer
disallows `/s/` and `/api/` (an assistant that honours it could not open a
shared link; the pages keep their `noindex` header), a rejected comparison file
is explained instead of showing an internal code, and printed spec labels no
longer break inside a word. On `6b93c81`: `npm test` 389 passed, 0 failed;
Chromium desktop/mobile/narrow and Firefox on the host 88 passed, `smoke ok`;
WebKit in the container 16 passed. A4 and Letter PDFs of the sample were
checked for whole labels. Observed on production the same day, before this
change: `/`, `/view?demo=1` and the sample JSON answered 200 to the user agents
of GPTBot, ChatGPT-User, ClaudeBot, Claude-User, PerplexityBot, Googlebot,
Bytespider, headless Chrome, python-requests and curl. The zone's settings were
read in the dashboard later the same day and not changed: Bot fight mode off,
AI Labyrinth off, and the AI crawler policies for search, training and agents
all set to "Allow (do not block)".

Checked by hand on `fd45c79` against the local Pages runtime, in headless
Chromium:

- Layout shift, measured with a `layout-shift` observer from navigation until
  1.5 seconds after the record rendered: 0.0011 at 412px and 0.0005 at 1440px
  on `/view?demo=1` and on `/view`; 0.0011 at 390px and 0.0005 at 1440px on a
  locally published sample page. Lighthouse had measured 0.322 on production's
  sample viewer before this round.
- Shared page with JavaScript disabled: `main.viewer` computes `display: none`
  and the machine-readable summary starts 130px below the heading at 390px and
  90px below it at 1440px, with the footer in the first viewport. The sample
  was published to the local runtime (201) and deleted afterwards (200, then
  404).
- Print: `/view?demo=1` produces a 15-page A4 and a 16-page Letter PDF. With
  two folds closed beforehand, all 39 folds are open at `beforeprint` and the
  same two are closed again afterwards; the screen background is black again.
  The landing page with no record prints 7 A4 pages.
- The wording changes, checked on `5576665`: no horizontal overflow at 390px
  and 1440px on `/`, `/view?demo=1` and `/nope`; the sample shows 18 sections.

Measured by the lanes and reviewers of this round, on the commits they worked
on, and not repeated on `fd45c79`:

- Print geometry on a private real capture (695 files) and on the sample, A4
  and Letter: no text block past the right margin or the page edge after the
  fold-wrapping change. The review had measured four blocks ending past the
  Letter page edge before it. Two successive prints of that capture restored
  its 28 closed folds, three filters and four inventory pages. PDFs came from
  Chromium only.
- Scroll marker against the documented rule: 0 disagreements in 448 wheel
  steps at 1440px and in 594 at 390px.
- The CSS removals: computed styles of 5,946 elements on six pages at
  1440x900 and 390x844 were identical before and after.
- Mutation probes: 24 mutants, 18 killed, 5 survived and 1 equivalent. Seven
  tests were added for the survivors.
- axe-core 4.14.0 on seven pages and states at 1440x900 and 390x844: no
  violation of impact serious or critical.

CI on PR #32 at `a306c66`: 389 Node tests passed; across all five browser
projects 103 scenarios passed and 1 was flaky. The flaky one was WebKit's
redirect-refusal scenario (`e2e/snapshot-actions.spec.mjs:25`): after the click
on "Publish unlisted link" the status paragraph stayed empty for the 5-second
assertion, and the scenario passed on retry. The failure snapshot shows the
review checkbox checked and the button focused and enabled, so the click
handler, whose first statement sets that text, either did not run or returned
at its guard. The cause is not established. The same scenario repeated 30
times in the WebKit container passed 30 times on this branch and 30 times on
`main` at `77e5872`, so the failure was not reproduced on either tree.
https://github.com/VeigaPunk/xsnapshot/actions/runs/42842514672

Observed on production on 2026-11-10, before this round and not changed by it:
the custom domain serves `/assets/*.css`, `/assets/*.js` and `/og.png` with
`Cache-Control: public, max-age=14400, must-revalidate`, while HTML and the same
files on `*.pages.dev` are `max-age=0`. `/view.html?demo=1` answers 308 to
`/view?demo=1`; the links now point at the clean paths.

Not verified by these runs: a screen reader speaking the announcements, real
iOS Safari, WebKit outside the container, printing from Firefox or WebKit,
and anything on production, because the round was not deployed when they ran. Two audits
were not done: `DESIGN.md` against the stylesheets, and whether a MAC address
written with hyphens passes the publish gate (the rule matches colons only).

## Accounts, the readable sheet and the new landing page, 2026-11-10 (merged and deployed 2026-11-10)

Tree: branch `feat/accounts`, stacked on `ship/polish-2`. Runs were made on
`44e7654`; commits after it change documents only. Host: the Arch Linux
workstation above. Nothing here touched production.

- `npm test`: 564 passed, 0 failed, also with `TZ` set to UTC,
  America/Sao_Paulo and Asia/Tokyo.
- `npm run build:functions` compiles.
- Chromium desktop/mobile/narrow and Firefox, run on the host with no retries:
  191 passed, 0 failed, and `npm run smoke` inside the folder-import scenario
  ended `smoke ok`.
- WebKit, in the official Playwright 1.56.1 container: 41 passed, 0 failed.
  The account, account-flow, sheet and journey scenarios run on Firefox and
  WebKit as well as Chromium.

CI on PR #33 at `b876eb0`: 564 Node tests passed; across the five browser
projects 230 scenarios passed and 2 were flaky, both on WebKit, both timing
out at 60 seconds and passing on retry: the account publication scenario
inside the folder upload (`setInputFiles` with a directory, the flake
described above) and the section-navigation scenario waiting for the section
menu's link. Each repeated 25 times in the WebKit container passed 25 times.
The first CI run on this PR had failed one unit test that built its clock
from local time; it is fixed and the suite passes in three time zones.
https://github.com/VeigaPunk/xsnapshot/actions/runs/42876110821

One real provider was exercised, locally: a GitHub OAuth app registered for
this purpose ("xsnapshot (local test)", loopback callback only). In the
owner's Chrome, "Continue with GitHub" on the local build went to GitHub's
authorize page (public data only), came back to `/account` signed in as the
GitHub login, a publication was kept in that account for 180 days and listed,
a delete with the session answered 200 with the link at 404, and sign-out
worked.

Every other sign-in was made against `test-support/fake-oauth.mjs`, a loopback
OAuth 2.0 provider wired to the generic (Kimi) provider slot through a
git-ignored `.dev.vars`. Checked by hand that way, against the local Pages
runtime:

- With curl and a cookie jar, on `6d9cb57`: `/api/me` signed out; the three
  redirects of a sign-in; a publication with the session answered
  `owner: true` with an expiry 180 days ahead and appeared in `/api/me`; a
  delete with the session but no `Origin` header answered 401, with no session
  401, and with the session and a same-origin `Origin` 200; the link then
  answered 404 and the list was empty; sign-out answered 204.
- In headless Chromium, on `529f3f1`, with a synthetic snapshot folder: sign
  in, publish kept in the account (the request carried the cookie), the
  recovery receipt open, a reload showing the "published from this tab" notice
  inside the viewport, the shared page with 18 sections and no token field for
  the owner, the snapshot listed on `/account`, delete from the account page,
  the link answering 404, no notice on the next load, sign out. No page error
  and no console error.
- The shared link by client, on `4dda90d`: curl with no `Accept`, `*/*`, and
  `text/markdown` named ahead of `text/html` each got `text/markdown`; a
  browser `Accept` got the HTML page; `/s/<id>.md` got the sheet; a missing id
  got `404 text/plain` for the markdown-first client. The page's
  no-JavaScript block was read through a plain HTML-to-text fetch and
  contained the brief sheet and both links.
- A 500 KB synthetic snapshot (9,000 packages, 2,500 bindings) published in
  about 40 ms; its sheet (480 KB) and its page (699 KB) each answered in under
  10 ms. These are wall-clock times on this workstation's local runtime, not
  Cloudflare CPU time.
- In the owner's desktop Chrome (1720px wide), on `c28d4dc` plus a radio accent
  colour: the same journey by hand. Sign in through the loopback provider;
  import a synthetic folder; the import status link moved focus to the publish
  review heading; publish kept in the account; the status notice focused and
  the receipt open; a reload showed the notice at the top with scroll at zero;
  the shared page showed 18 sections, its expiry and no token field; `fetch`
  of the link with markdown named first got `text/markdown`; the account page
  listed it as 1 of 10; delete there removed the row, focused the list heading
  and left no tab token; no notice on the next load. Then, still signed in,
  "Publish without the account": the result said 30 days, the account list
  stayed empty, the shared page showed the token field filled from the tab,
  and delete with the confirmation box answered done with the link at 404.
  Sign-out focused its notice and `/api/me` reported signed out.
- Rotation, with curl and a session against the local runtime: eleven
  publications in a row. The eleventh answered `rotated_id` equal to the
  first id; the list held 10, newest to second-oldest; the first link answered
  404. `DELETE /api/me` then answered `deleted: true` with 10 snapshots, the
  session was gone and the newest link answered 404.

Measured on the private real capture of this workstation (695 files, 506 KB of
JSON), never published: the publish check took 37.5 ms and the full sheet
2.9 ms (median of several runs, Node on this host); the full sheet is 362 KB
in 4,786 lines, the brief sheet 76 KB, and all 23 top-level keys of the JSON
are represented. A cheaper model given only the synthetic sample's sheet
answered six questions about the machine correctly.

Reported by the lanes that built and reviewed the code, on the commits they
worked on:

- Each provider flow was compared with the provider's published
  documentation. One defect was found that no local test could show: X scopes
  were sent joined by `+` where X documents `%20`.
- Mutation probes: 66 mutants on the session and sign-in modules (61 killed, 5
  equivalent, none surviving) and 73 on the ownership, expiry and sheet-route
  modules (63 killed, 9 survived, 1 equivalent; a test was added for each
  survivor).
- Security probes proved and fixed: rotation deleting an object the publisher
  does not own after an id was reused; a recovery replay rotating out the
  snapshot it confirmed; account deletion racing a concurrent publication; the
  sheet throwing on an object where text was expected.
- WebKit hides the `Cookie` header from Playwright routes and cannot fulfil a
  route with a redirect; a probe on all three engines established both, and
  the mocked account scenarios were changed to assert the request's
  credentials mode instead. The unmocked account-flow scenario signs in with a
  real session on every engine.

Not verified, and required before this can be called working in production:

- No sign-in was made at Google or X. Their flows are built from
  documentation and tested against mocked answers. GitHub was exercised only
  with a loopback callback, not with the production callback.
- Kimi's endpoints are not known; only the generic provider against the
  loopback fake was exercised.
- Cloudflare CPU time on production. The publish check costs about 37 ms of
  CPU for a real-size snapshot on this host. The account is on Workers Paid
  (read in the dashboard on 2026-11-10), whose limit is 30 s per request, so
  the 10 ms limit of the Free plan does not apply; still, no real-size
  snapshot has been published to production.
- Production itself: no provider is configured there and nothing from this
  branch is deployed.
- Expiry over real time: tests move the clock; nothing waited 30 or 180 days.
  No R2 lifecycle rule exists.
- Whether any particular assistant's fetcher reads a shared link correctly.
  Only the HTTP answers for different `Accept` headers were observed.
- A screen reader, real iOS Safari, WebKit outside the container.

## Historical CI baseline, 2026-11-07

The exact website feature head `58237113a9ff9f6d291f1cd2cd9738e7f25a4468`
(PR #19) passed 218 Node tests, the Functions build, 33 Chromium scenarios and
23 real local Pages/R2 smoke assertions:
https://github.com/VeigaPunk/xsnapshot/actions/runs/42351612679

This was a feature-branch verification record at that time. It is kept as
history; the 2026-11-09 section and the release PR's CI supersede it.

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
- Section links in the rendered record: focus on the destination heading, Back
  and Forward, and no duplicate history entry.
- Explicit browser security headers and blocked inline scripts/event handlers,
  off-origin resources/connections, external forms, base replacement and framing.

Firefox/WebKit are targeted engine checks, not the full Chromium accessibility
and layout audit. Chromium retains inventory pagination/overflow, focused
keyboard/contrast/high-contrast checks and gaming baseline-comparison coverage.
A 390px WebKit run is not real iPhone/iOS Safari verification. The suite uses
Playwright's pinned browser builds, not every installed browser version, GPU or
OS; WebKit runs only on CI's Ubuntu 24.04. It does not establish WCAG
conformance or actual model/game compatibility. The exact CI run is the record
of which checks passed. Consent checkboxes retain native controls, with an
explicit visible boundary on dark WebKit and keyboard Space/focus checks across
the matrix.

CI retries a failed browser scenario once because of that flake; a scenario
that passes only on retry is reported as flaky in the Playwright output, not as
a clean pass. Local runs have no retries. Browser failures retain synthetic traces/screenshots. Private
receipt tokens are synthetic; recovery screenshots avoid displaying them.

## Execution boundaries

The earlier `uv_interface_addresses` failure to start Pages was specific to the
previous cloud development sandbox; on the Arch host above the local Pages
runtime starts normally. No syscall shim or security bypass is used. CI runs
local Pages and local simulated R2 without production credentials.
Workspace-local Wrangler logs are configured by the dev wrapper. A browser
installation/setup failure is not a passing browser test.

Actual game/model execution is not verified. Synthetic fixture success is not
evidence of hardware compatibility, predicted FPS or successful restoration.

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

### Port

Local tooling (`npm run dev`, `npm run test:browser`, `npm run smoke`) uses
`XSNAPSHOT_PORT`: an integer from 1024 to 65535, default 8788. Invalid values
fail loudly instead of falling back. `XSNAPSHOT_BASE` still overrides the smoke
target URL.

```sh
XSNAPSHOT_PORT=8811 npm run test:browser
```

## Remaining release gates

Collector distribution is released: `VeigaPunk/xsnapshot-pc` `v1.0.0` under MIT,
with `install.sh` pinned to its tag and commit (see `INSTALLER.md`). The tag is
unsigned, and only Arch Linux has been captured for real. WebKit is verified
only in CI. Production deployment was approved by Joao on 2026-11-09 and is
executed per `DEPLOY.md`; future deploys, account/resource changes and
domain/DNS changes remain separately gated.

## Production release record

### 2026-11-09

Production deployment `6ab943b2-0d75-40e4-9a98-8e25064a709d` of `main` at
`2ca8c8d` (PRs #27 and #28), serving `https://xsnapshot.app` and
`https://www.xsnapshot.app`. Approved by João. The previous deployment
`87d732f3` (another product's static page) is the rollback target.

Before deploying, on that tree: `npm test` 353 passed; Chromium
desktop/mobile/narrow and Firefox 68 passed; WebKit in the official Playwright
1.56.1 container 14 passed; CI green on the merged head; preview deployment
`db837f5d` smoke 26/26.

Checked on `https://xsnapshot.app` after deploying:

- Landing 200 with the CSP, `Referrer-Policy: no-referrer` and
  `X-Frame-Options: DENY`; `robots.txt` disallows `/s/` and `/api/`;
  `GET /api/snapshots` is 405; `www` answers 200.
- `install.sh` is served as `text/plain`, passes `bash -n`, and is byte-identical
  to `public/install.sh` at `2ca8c8d`. Font files return 200 `font/woff2`.
- `XSNAPSHOT_BASE=https://xsnapshot.app npm run smoke`: 26/26, twice (synthetic
  publish, view, delete against the real bucket). The bucket reported 0 objects
  afterwards.
- The live one-line install, `curl -fsSL https://xsnapshot.app/install.sh | bash`,
  run in an empty directory on the Arch host: exit 0, 695 files written, and the
  collector's `validate` passed on the result.
- That fresh capture opened on the production site in Chromium at 1440px and
  320px: all 695 files selected, integrity verified, the JSON gate passed, 14
  local files listed for acknowledgement, publish disabled until both boxes were
  checked, no horizontal overflow, and no request other than GET was made. It
  was not published: no real machine record was uploaded by this release.

Found on production only: Cloudflare injects its Web Analytics beacon
(`static.cloudflareinsights.com/beacon.min.js`) into pages served on the custom
domain. The site's CSP refuses it, so it does not run, but every page load logs
one console error. It is not present on `*.pages.dev` deployments. Turning Web
Analytics off for the `xsnapshot.app` hostname is a Cloudflare dashboard setting
and was left for João.

Not verified by this release: WebKit outside CI and the container, real iOS
Safari, any Linux distribution other than Arch, and publishing a real capture.

### 2026-11-10

Production deployment `5d6ab984-9821-4843-9133-d5700a095cb3` of `main` at
`a9afb0c` (PR #30, the polish round), serving `https://xsnapshot.app` and
`https://www.xsnapshot.app`. Approved by João on 2026-11-10. The previous
deployment `6ab943b2` (`2ca8c8d`) is the rollback target.

Before deploying: the runs listed under `## Polish round, 2026-11-10`; CI green
on the PR head; `npm test` 372 passed on the merged `main`; preview deployment
`5f3532aa` answered the runbook's request checks and
`XSNAPSHOT_BASE=<preview> npm run smoke` ended `smoke ok` with 44 checks, twice.

Checked on `https://xsnapshot.app` after deploying:

- Landing 200 with the CSP, `Referrer-Policy: no-referrer` and
  `X-Frame-Options: DENY`; `robots.txt` disallows `/s/` and `/api/`;
  `GET /api/snapshots` is 405; `www` answers 200; a font file returns 200
  `font/woff2`.
- `install.sh` is served as `text/plain`, passes `bash -n`, and is
  byte-identical to `public/install.sh` at `a9afb0c`.
- The landing carries the link-preview tags; `/og.png` is 200 `image/png` and
  byte-identical to the committed file.
- `/nope` answers 404 with the designed document. A missing share with
  `Accept: text/html` answers 404 with the same document,
  `Cache-Control: private, no-store` and `X-Robots-Tag: noindex, nofollow`, so
  the Function does reach the document through the assets binding on the edge;
  with a JSON `Accept` it answers `404 text/plain`. `PATCH /api/snapshots`
  answers 405 with `Allow: POST`.
- `XSNAPSHOT_BASE=https://xsnapshot.app npm run smoke`: `smoke ok`, 44 checks,
  once (synthetic publish, view, delete against the real bucket). The bucket
  reported 0 objects afterwards.
- In headless Chromium at 1440px: the hero note reads as two sentences with
  the script link on its own line and JetBrains Mono NL is loaded; the sample
  viewer renders 18 sections; a jump to Storage focuses its heading, Back
  restores the earlier scroll position and Forward returns to the section;
  the empty viewer shows both actions; `/nope` shows the designed page with no
  horizontal overflow.

Still present on production: Cloudflare injects its Web Analytics beacon into
pages on the custom domain, including the 404 page. The CSP refuses it, so
each page load logs one console error and the only off-origin request is that
blocked script. No other console error was seen on `/`, `/view.html?demo=1`,
`/recover.html` or `/nope` (the 404 page also logs its own 404 status).
Turning Web Analytics off for the hostname remains a dashboard setting for
João.

Update, 2026-11-10 (later the same day): Web Analytics for the hostname
`xsnapshot.app` was set to "Disable" in the Cloudflare dashboard with João's
approval. A Chrome load of `/`, `/view?demo=1`, `/recover` and `/nope`
afterwards showed no beacon script, no off-origin request and no console error
apart from the 404 page's own status. `ds4cc.com` was not changed.

Not verified by this release: real iOS Safari, WebKit outside CI and the
container, a screen reader, any Linux distribution other than Arch, a real
capture opened on this build, and publishing a real capture.

### 2026-11-10, second release: accounts, the readable sheet, the new landing page

Production deployment `08d76d61-dd38-48e5-8734-558ca879036c` of `main` at
`32f0d4b` (PRs #32 and #33), serving `https://xsnapshot.app` and
`https://www.xsnapshot.app`. João asked for the deploy on 2026-11-10. The
previous deployment `5d6ab984` (`a9afb0c`) is the rollback target.

Before deploying: the runs listed under the two sections above; CI green on
both PR heads (#33 at `7aae7d3`: 564 Node tests, 231 browser scenarios passed
and one Firefox scenario, `privacy-ipv6.spec.mjs:44`, passed on its retry);
`npm test` 564 passed and the Functions build compiled on the merged `main`.
Preview deployment `e5a7c27b-901b-47ec-9585-14d316333566` passed 26 of the 29
request checks below; the three it failed are the sign-in checks, expected
there because the provider secrets exist only in the production environment
(`/api/me` answered `{"signed_in":false,"providers":[]}`). A 502 KB synthetic
snapshot, the size of a real capture, published on the preview in 0.94 s and
its sheet (478 KB) came back in 0.6 s.

Configured for this release:

- A GitHub OAuth app named "xsnapshot" in the owner's account, callback
  `https://xsnapshot.app/auth/github/callback`. `SESSION_SECRET`,
  `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` are encrypted secrets of the
  Pages project's production environment. Google, X and Kimi are not
  configured, so the site offers GitHub only.
- The zone's Browser Cache TTL went from "4 hours" to "Respect Existing
  Headers". Before it, `https://xsnapshot.app/assets/base.css` answered
  `max-age=14400` while `*.pages.dev` answered `max-age=0, must-revalidate`;
  after it both answer the `_headers` value, so a returning visitor no longer
  gets a new page with older styles and scripts after a deploy.

Checked on `https://xsnapshot.app` after deploying (29 request checks, all
passed, and `XSNAPSHOT_BASE=https://xsnapshot.app npm run smoke` ended
`smoke ok`):

- Landing 200 with the new headline and the CSP; `/account` 200; `www` 200;
  `install.sh` is `text/plain` and passes `bash -n`.
- `robots.txt` has `Allow: /` and no `Disallow` for `/s/` or `/api/`.
- `/api/me` answers `{"signed_in":false,"providers":["github"]}`;
  `/auth/github` redirects to `github.com/login/oauth/authorize` with the
  production client id and callback.
- The public sample published with 201 and an `expires_at`. A plain `curl` of
  its link returned `text/markdown` starting `# xsnapshot of`, with
  `X-Robots-Tag: noindex, nofollow` and `X-Snapshot-Expires`; the `.md` address
  returned the same; a request with a browser `Accept` returned the HTML page
  with `Vary: Accept` and the brief sheet in its no-JavaScript block. Deleting
  it with its token worked and the link then answered 404.
- `/nope` and a missing share answer 404 with the designed document; `PATCH
  /api/snapshots` answers 405 with `Allow: POST`.
- A 502 KB synthetic snapshot published in 0.89 s; its 478 KB sheet came back
  in 0.69 s; it was deleted.
- In the owner's Chrome, signed in to GitHub: "Continue with GitHub" showed
  GitHub's consent page for the app ("Limited access to your public data"),
  and after authorising, `/account` showed the signed-in account with 0 of 10
  places used. A synthetic folder opened on the landing page offered "Keep it
  in your account" preselected; publishing it showed an expiry 180 days out
  and "Listed on your account page"; `curl` of the link returned the sheet
  with that expiry; the account page listed it as 1 of 10; deleting it there
  emptied the list and the link answered 404.

Not verified by this release: Google, X and Kimi sign-in against the real
services (none is configured), real iOS Safari, a screen reader, a Linux
distribution other than Arch, and publishing a real capture publicly (a real
capture was opened and published only on a local runtime).

### 2026-11-10, third release: the shorter landing page and cross-tab sign-in

Production deployment `2c114643-b8c2-4f9f-93f1-0c3a1635cc92` of `main` at
`1976a85` (PR #34), serving `https://xsnapshot.app` and
`https://www.xsnapshot.app`. The previous deployment `08d76d61` (`32f0d4b`) is
the rollback target.

Before deploying: on the merged tree from a clean worktree, 566 Node tests, the
Functions build, 191 scenarios on Chromium desktop, mobile, narrow and Firefox
followed by `smoke ok`, and 41 WebKit scenarios in the Playwright container; CI
on the PR head passed 566 Node tests and 232 browser scenarios with none
retried. Preview deployment `d2c882f2-ab10-4571-af3a-022b352a3bab` passed the
same 26 of 29 request checks as the release before it; the three sign-in
checks fail there because the preview environment has no provider secrets.

Checked on `https://xsnapshot.app` after deploying: the 29 request checks of
the second release all passed again and `npm run smoke` ended `smoke ok`. The
landing page served there has four example rows and the shorter copy, and
`/assets/account-state.js` carries the account channel.

Checked before the release in the owner's Chrome on the local runtime, with a
real GitHub sign-in: a snapshot was loaded in one tab while signed out, the
sign-in was completed in a second tab, and the first tab then showed both
destination choices with the snapshot still loaded, without a click.

Landing page measurements (local build, same files as deployed): 1,228 to 691
words; 6.6 to 4.56 screens at 1440x900; 10.86 to 7.48 screens at 390x844.

### 2026-11-10, fourth release: usernames and public addresses

Production deployment `ead96330-0658-46b5-a9ec-2594ee442e69` of `main` at
`52347ca` (PR #36), serving `https://xsnapshot.app` and
`https://www.xsnapshot.app`. The previous deployment `2c114643` (`1976a85`) is
the rollback target. Rolling back does not remove claimed usernames or
pointers from storage; the older build ignores them.

Before deploying: on the branch, 607 Node tests, the Functions build, 195
scenarios on Chromium desktop, mobile, narrow and Firefox, 42 WebKit scenarios
in the Playwright container, `smoke ok` against a local runtime, the route
check (`node scripts/function-routes.mjs`, 44 of 44: no static path invoked a
Function), and 50 of 50 mutants of the claim, resolver, authorization and
routing code killed. An independent review blocked an earlier state of the
branch: a failed record write left an orphan claim, so one account could block
any number of names (40 concurrent requests left 34 names taken). The claim is
now undone on failure, released by a conditional tombstone, and every claim of
an account is freed when it is deleted; the same 40 requests then left one name
held and 39 claimable. CI on the PR head passed 608 Node tests and 236 browser
scenarios; one WebKit scenario (`journey.spec.mjs:172`) passed on its retry.
Preview deployment `bb4d1aed-f183-42c8-ab8f-eb15263161c8` passed the same 26
of 29 request checks as before (the three sign-in checks need the production
secrets), answered 404 with the designed page for `/nope`, `/nope/latest` and
an unclaimed `/veigapunk/latest`, 404 for `/_routes.json`, and served
`/assets/base.css`, `/account` and `/view` unchanged.

Checked on `https://xsnapshot.app` after deploying:

- The 29 request checks all passed and `npm run smoke` ended `smoke ok`.
- With the owner's signed-in session, `GET /api/me` reported no username and
  one kept snapshot; `PUT /api/me/username` claimed `veigapunk` (200).
- Without a session and without an HTML `Accept`, `/veigapunk/latest`,
  `/veigapunk/lkg`, `/veigapunk`, `/veigapunk/2026-11-10`,
  `/veigapunk/latest.md` and `/veigapunk.md` each answered 200
  `text/markdown` with `X-Robots-Tag: noindex, nofollow` and
  `Cache-Control: private, no-store`, starting `# xsnapshot of`. A date with
  no snapshot answered 404 `text/plain`. A name nobody holds answered the
  designed 404 page, as before this release.
- With a browser `Accept`, `/veigapunk/latest` answered 200 `text/html`; in
  the owner's Chrome it rendered 18 sections under "Public address ·
  captured 2026-11-10", with the address as the link to share and no
  horizontal overflow.
- The landing page served there shows the real machine in the hero and links
  the example to `/veigapunk/2026-11-10`.

The snapshot behind these addresses is a real capture of the owner's
workstation, published into his account through `POST /api/snapshots` with his
session at his request ("serve me the hosted link we have on my build"). It
was published as JSON only, without the folder review the page performs.

In the owner's Chrome the live account page showed the username, the root,
latest, last-known-good and dated addresses, and on the snapshot row the
controls "Mark as last known good" and "Show at xsnapshot.app/veigapunk/",
with no horizontal overflow. The controls were not pressed on production.

Not verified by this release: how many Function invocations unmatched paths
add on production, pressing the pointer, change and remove controls on
production (they are covered by the end-to-end suite on the local runtime),
and a second real account claiming a name.

### 2026-11-10, fifth release: collector v1.1.0 and the private repository option

Production deployment `3e8f7d2a-68f1-406a-925b-ab31d96c8d8c` of `main` at
`1005f43` (PR #37), serving `https://xsnapshot.app` and
`https://www.xsnapshot.app`. The previous deployment `ead96330` (`52347ca`) is
the rollback target; rolling back also returns the installer to collector
`v1.0.0`.

The collector release it pins: `VeigaPunk/xsnapshot-pc` `v1.1.0`, annotated tag
`0f031bac9f963b2e2bcda13d305720413c0263ac` peeling to
`f85db15333a0e67cf62cd823112e81765cc30349`. It adds `bin/xsnapshot-repo`
(`init`, `update`, `status`); `bin/xsnapshot` and `lib/xsnapshot.py` are
byte-identical to `v1.0.0`. Before the tag: 144 collector tests under two
isolated home directories; two independent reviews, the first of which found
four defects in the new command (the privacy check was not bound to the real
push destination, repository configuration could run programs and alter
committed content, two symlink cases, a token in a URL could be printed), all
fixed with tests; and a run against real GitHub with the final build (create a
private repository and push, a public repository refused, a token in the URL
refused and not printed, clone into a second folder, adopt, update). The
code-only package was built twice, byte-identical, SHA-256
`c639232ab3907769487cedb14c98bab03d26f4feb2b73fe96c56f71fbab2eef8`.

Before deploying the site: 608 Node tests and the Functions build on the
merged `main`; on the branch, 153 scenarios on Chromium desktop, mobile and
narrow, and one real run of `public/install.sh` against the release. CI on the
PR head passed 608 Node tests and 235 browser scenarios; two WebKit scenarios
in `account.spec.mjs` (lines 445 and 506) passed on their retry while two CI
runs shared the runner. Preview deployment `3bb4f5f6` passed 26 of 29 request
checks, the three sign-in checks failing there as before, and served the
installer with the new pin.

Checked on `https://xsnapshot.app` after deploying:

- The 29 request checks all passed and `npm run smoke` ended `smoke ok`.
- `/install.sh` is byte-identical to `public/install.sh` at `1005f43` and
  carries `COLLECTOR_TAG="v1.1.0"` with the commit above.
- `curl -fsSL https://xsnapshot.app/install.sh | bash` in an empty directory
  exited 0: the checkout was at the pinned commit and clean, a capture was
  written, "Nothing was uploaded." was printed, the final lines named the
  optional `xsnapshot-repo ... init` command with the real paths, and
  `bin/xsnapshot-repo status` ran from that checkout. The directory was
  deleted afterwards.
- The landing page names `v1.1.0` in every place, has the "Your own repo" row
  and still says the capture is not a backup. `/veigapunk/latest`,
  `/veigapunk/2026-11-10` and `/account` answer 200.

Not verified by this release: `xsnapshot-repo` on a distribution other than
Arch, with SSH remotes against real GitHub, or by a person without the GitHub
CLI following the printed manual steps; and the two test repositories it
created in the owner's GitHub account (`xsnapshot-selftest`,
`xsnapshot-selftest2`, both private, holding only the capture already public
in `xsnapshot-pc`) still exist, because the available token cannot delete
repositories.
