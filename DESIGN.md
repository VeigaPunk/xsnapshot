# Interface and native tools

The design borrows xsnap.app's quiet near-black surface, restrained mint accent,
monospace labels and short numbered workflow. It retains xsnapshot's own PC
inventory purpose and identity. There are no external fonts, image services,
analytics, chatbot requests or copied brand assets.

## Sources and design decisions

- https://xsnap.app/ — visually inspected on 2026-11-07. Applied its restrained
  technical presentation, not its archive product claims.
- https://github.com/nexu-io/open-design — polish and redesign guidance informed
  hierarchy, spacing, focus states and restraint. Preserve the existing stack;
  make the next action understandable; avoid decorative metrics.
- MiniMax mcode visual-page guidance informed one-screen comprehension, a clear
  core heading, native CSS diagrams, responsive single-column layouts and
  feedback on every action. No external font/CDN suggestions were adopted.

The landing page explains the record, five built-in uses, the local/published
privacy boundary and the import workflow. Installer distribution remains visibly
unavailable until a verified collector release exists.

The workbench runs entirely in the browser. Tabs support arrow keys, Home/End,
selected state, associated panels and retained inputs. Sources and assumptions
sit beside calculations. Untrusted captured text is rendered as text, never HTML
or executable commands. Shared pages include a server-rendered summary and raw
JSON link for readers without JavaScript.

## Honest feature boundaries

- Model memory: parameter-count arithmetic plus user-editable allowances. This
  is not a speed benchmark or runtime-compatibility guarantee.
- Gaming: two games with sourced publisher profiles and memory-capacity checks.
  Publisher FPS targets describe publisher reference configurations, not the
  imported PC. CPU/GPU equivalence and Linux support need separate verification.
- Frame-time analysis: local CSV arithmetic, with a documented definition of
  average FPS and 1% lows. Synthetic demonstrations are prominently labeled.
- Troubleshooting: preparation checklists with captured context, not diagnosis.
- Rebuild: inventory-based checklist download/copy, not unattended restoration.
  Config bodies and personal backups must be preserved separately.

## Verification

`npm test` covers parsing, native tool calculations, source boundaries,
keyboard-tab behavior, stale file reads, inert text rendering, publish/delete
flows, import integrity and installer fixtures. `npm run build:functions`
compiles the actual Pages Functions bundle.

`npm run test:browser` exercises the real local Pages server at desktop, 390 px
and 320 px widths, capturing synthetic screenshots and checking overflow,
local tools, folder import, consent, R2-backed publish/read/delete and download.
A checked-in GitHub Actions workflow runs these checks without deployment or
credentials. Test discovery is not execution; see VERIFICATION.md for actual
results and remaining environment limits.
