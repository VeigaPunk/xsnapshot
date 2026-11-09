# Frontend presentation and QA

This presentation-only follow-on builds on the M3 folder/privacy implementation.

- Responsive two-column hero becomes a single column on narrow screens. The visual file tree explains what stays local.
- Import-first primary action, synthetic sample, and a visible installer step pinned to a verified collector release.
- Folder/JSON controls retain the existing data hooks; labels, focus states, 44 px controls and reduced-motion behavior are retained or improved.
- Viewer navigation and long code/text content adapt to narrow viewports.
- External font requests were removed; the page uses system fonts and local assets only.
- REPORT content remains inert text, with privacy-block and success states styled distinctly.

## Checks performed

- 54/54 Node tests passed against the combined backend + frontend files.
- CSS parsed with esbuild without warnings. HTML checks found unique IDs, valid ARIA references, required integration hooks and resolvable local asset paths.
- An isolated jsdom simulation exercised: no upload during folder import; inert report markup; required human checkbox; one request on repeated publish; JSON-only publish payload; displayed/saved delete token; JSON-only input remains preview-only; uncertain network outcome cannot be blindly retried. All passed.

The DOM simulation is not a browser engine or a visual layout check. Chromium could not start because sandbox socket creation was denied. No screenshot, viewport rendering, keyboard browser interaction, real drag-and-drop or Pages runtime smoke is claimed. Those checks remain required before go-live, together with the backend limits in IMPLEMENTATION.md.


## Committed lifecycle regressions (2026-11-07)

`test/dom.test.mjs` now keeps the local-only import, inert report, explicit consent, exact publish bytes and JSON-preview checks in the normal `npm test` suite. It additionally covers server/intermediary failure and malformed-receipt lockout, stale import/sample cancellation, repeated delete submission, token cleanup, and an uncertain delete followed by a 404 retry. The combined suite passes 83/83 tests. No visual redesign was made; real-browser and Pages runtime limits still apply.


## Native workbench (2026-11-07)

The latest interface removes AI handoff and adds native browser tools, with
source links, visible assumptions, keyboard tabs and retained form state. See
DESIGN.md for choices, NATIVE_TOOLS.md for feature boundaries and
VERIFICATION.md for current checks. Historical counts above refer to their
earlier revisions, not the final combined tree.

## Design system revamp (2026-11-09)

Every page now uses one system, specified in DESIGN.md: true black, hairlines,
self-hosted JetBrains Mono NL (`public/assets/fonts/`, immutable caching) and a
phosphor-lime accent reserved for the signal and the crossing. Styles are split
by owner: `tokens.css`, `base.css` (chrome, controls, publication, recovery
page), `viewer.css` (the rendered record), `workbench.css` (local tools) and
`landing.css`; `app.css` is gone. The near-black/mint direction of the earlier
revisions above is superseded.

- The landing hero shows the synthetic sample as a record, and the viewer's
  Summary renders the same record component, so the two cannot disagree.
- The viewer sidenav and blocks share CSS-counter numbers; the section in view
  is marked with `aria-current="location"`.
- Local tools follow Inputs → Readout → Note; readouts use large tabular
  numerals; assumption and source notes stay visible.
- Block-device nesting is a `.disk-children` class instead of an inline style.
- Loading a snapshot or the sample on the landing announces it in the drop zone
  and moves focus to the rendered record; the sample states plainly that it is
  a JSON-only preview that cannot be published.
