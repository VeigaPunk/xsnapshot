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

## Polish round (2026-11-10)

Interface changes, all specified in DESIGN.md and implemented in the files it
names. No new page, framework or runtime dependency.

- The viewer's empty and failure states are one designed panel
  (`.viewer-state`) instead of a bare note: no record loaded, unknown schema,
  value not a JSON object, unreadable embedded JSON (with a "Recover a
  publication" link), and a failed sample fetch ("Retry the sample" + "Open
  your JSON"). A failure renders no record content and leaves the eyebrow as
  the shell's static text.
- At ≤ 1000px the sidenav is replaced by `.section-jump`, a sticky native
  `<details>` reading "Jump to a section" with the section count, opening a
  two-column grid of numbered links over the record. Escape, a pointer press
  outside, focus leaving it and the viewport growing past 1000px all close it.
  The section marker is now
  measured (last block top past the top bar + 100px, last block at page end)
  and marks both navigations, at most once per frame.
- Section links jump in code, move focus to the section heading
  (`tabindex="-1"`, no ring) and push the hash after recording the outgoing
  scroll position, so Back and Forward return to the right place; a `#section`
  is applied again after the record renders and focuses its heading, and a
  malformed hash is ignored.
- The landing head gains Open Graph metadata, `twitter:card=summary_large_image`,
  a canonical URL and a 180×180 `apple-touch-icon`; `public/og.png` and the
  icon come from `node scripts/og-generate.mjs` (DESIGN.md §6.14).
- The hero install note is now "Pinned to collector v1.1.0. Uploads nothing."
  with "Read the script first" on its own line; no "·" separators remain.
- Import progress is written into one polite `role="status"` region that
  exists before the first import; rejections are a fresh `role="alert"` with a
  `--danger` edge and a decorative `×`. Every intentional rejection has its own
  sentence and a machine-readable `error.reason` (for example `missing_json`,
  `schema_mismatch`, `invalid_utf8`, `file_read_failed`), so no engine text
  reaches the page. What is rejected did not change.
- `.check` consent labels are ≥ 44px tall (`min-height: 44px`, `padding-block:
  12px`); the native box stays 20×20 and the label is the target. `.use-list`
  links span every wrapped line with a 44px minimum. At ≤ 480px the recovery
  page's receipt picker takes the full row, so `Clear receipt` wraps beneath it.
- Only inline links take the 4px focus-ring corner; pill links keep their pill
  radius under keyboard focus.
- Local tool file errors (GGUF, llama-bench, frame-time CSV, snapshot
  comparison) show a `.field-error`, mark the input `aria-invalid` and
  reference the message with `aria-describedby`; they are
  no longer framed as a Readout. The GGUF picker uses the standard
  `.tool-field` wrapper.
- Status pages are a new document (`public/404.html` + `public/assets/status.css`)
  that shares `tokens.css` and `base.css` with the rest of the site.

At ≤ 560px the top bar's secondary links hide. They now point to `Install`,
the sample and `Account`, rather than the old `Uses` link.

## Polish round two (2026-11-10)

Interface changes from `ship/polish-2` (base `77e5872`, tested head `fd45c79`),
merged as PR #32 and deployed on 2026-11-10. All specified in DESIGN.md and implemented in the
files it names. No new page, framework or runtime dependency.

- Internal links use the clean form (`/view?demo=1`, `/view`, `/recover`,
  `/#share`); Pages answers `/view.html` and `/recover.html` with a 308, which
  cost about 790 ms per click on a throttled phone (Lighthouse on production,
  2026-11-10). The files keep their names.
- On screen `main.viewer` reserves at least the viewport height in every state,
  so the footer starts below the fold and does not move when the record
  renders. The round measured CLS 0.322 on production `/view?demo=1` at a phone
  size before the change, and under 0.01 locally after it on `/view?demo=1`,
  `/view` and a shared page at 412×823 and 1440×900. With scripting off the
  empty viewer takes no room, so a shared page's summary follows its heading.
- A printed record is a paper sheet: white background, black ink, the record
  header, every numbered section in order, folds open, inventory tables
  expanded to all rows, long values wrapped, and the interactive chrome
  hidden. `beforeprint` opens folds and expands inventories; `afterprint`
  restores the filter, page and fold states and the focused inventory row.
  With no record in the stage the landing page prints its own content in one
  column.
- Wording uses one name per thing (delete token, sample, folder), three
  package-count messages say what is wrong instead of naming schema fields,
  and three claims say only what the code guarantees: the installer verifies
  the pinned commit before the collector runs, the collector redacts the
  secrets it recognises, and a clean scan is not proof of anonymity.
- Four selectors that nothing could match and two rules that repeated another
  rule's declarations are removed from the stylesheets.
- Spec lists are `dl.specs > div > dt + dd`; at ≤ 480px each pair stacks the
  label over the value, and the viewer eyebrow reserves two lines because
  JavaScript lengthens it once the mode is known.
- The viewer heading is a labelled region
  (`aria-labelledby="viewer-heading-title"`), matched by the fallback shell in
  `functions/s/[id].js`; `view.html` gains a meta description and keeps
  `noindex`. Inventory wrappers no longer carry `aria-label`; each table's
  `<caption>` names it.
- The landing import stage is a labelled `role="region"` only while it holds a
  rendered record; the role-less `div` no longer carries an `aria-label`. The
  local-file findings table stacks at ≤ 480px with its header row visually
  hidden but still in the accessibility tree, explicit header references and a
  visible label per stacked cell.
- The publish outcome paragraph is `.publish-status`: focusable, a bordered
  notice once it has text, and the focus destination after a successful
  publication, an uncertain outcome, a 409 conflict and a failure to prepare
  the publication; after a retryable rejection (400, 413, 415) the button is
  enabled again and keeps focus.
- The GGUF and llama-bench inspectors show a short placeholder sentence before
  a file is chosen, and their result box is framed and labelled "Readout" only
  when it holds a result.
- `public/favicon.ico` (32×32 PNG-in-ICO) is generated from
  `public/favicon.svg` by `node scripts/og-generate.mjs`; the SVG stays the
  primary icon link. `public/sitemap.xml` lists only `https://xsnapshot.app/`
  and `robots.txt` gains a `Sitemap:` line.

## Accounts and the assistant-readable sheet (2026-11-10)

- The landing explains the published record as a dated, hashed, unchanging
  reference that any assistant with link access can read. It does not claim
  permanent retention, published config bodies or an actual git repository.
  The former footer retention wording became "No account needed"; account
  navigation leads to the new `/account` page.
- `/account` presents configured Google, GitHub, X and generic Kimi options,
  or an immediately available anonymous path when no provider is enabled. When
  signed in, the page shows the neutral/provider-specific label from the
  session, a 10-entry own history with capture/publication/expiry dates,
  confirmed snapshot deletion, account deletion and sign-out. The label and
  host/capture values are text, not markup.
- A signed-in publish panel has explicit account and anonymous destinations.
  Only choosing the account destination attaches the session cookie to the
  POST; choosing without the account omits credentials. Expiry and a full-list
  rotation warning are shown before submission. The third-party provider flow
  uses server redirects and the short-lived signed OAuth cookie; no provider
  SDK is added.
- Shared pages carry a full Markdown sheet at `/s/<id>.md`; the extensionless
  URL returns it to clients whose Accept does not request HTML. Browser HTML
  retains the interactive viewer and provides the escaped brief sheet in a
  disclosure with full-sheet and JSON links. This works before JavaScript runs.
- Publication status survives a reload in a dismissable "Published from this
  tab" notice, while the tab still holds its token. It contains the link,
  expiry and account destination only. The prepared recovery receipt remains
  open after publish. A rejection is scrolled into view, an empty directory
  gets its own rejection, and a successful import's status links to its review.
- Account confirmation controls move focus to the destructive action, close
  with Cancel/Escape and restore focus. Completion moves focus to the list
  heading or status notice. Failure does not clear unconfirmed state. Exact
  accessibility changes are in ACCESSIBILITY.md.

## Usernames and the real example (2026-11-10)

- `/account` asks for a username right after sign-in: a first-run card above
  the grid with the field prefilled from a valid provider handle (`@VeigaPunk`
  becomes `veigapunk`), the address it gives and the sentence that anyone who
  knows the name can open the snapshots kept in the account. "Skip for now"
  is remembered in the browser and moves the same form below the grid. Once
  set, the section lists the root, `latest` and `lkg` addresses with Copy and
  what each serves now, with Change and Remove behind inline confirmations.
  Invalid, reserved and taken names are field errors; availability is only
  learned by trying.
- With a username, each listed snapshot shows its dated address (on the row
  that date resolves to) and two toggle pills, "Mark as last known good" and
  "Show at <host>/<name>/". A marked row says it is not rotated out and still
  expires on its date; the places-used line names the oldest unmarked
  snapshot as the next one replaced.
- The publish panel's account choice says the snapshot will also be at
  `<host>/<name>/latest`; the result card shows that address with Copy above
  the unlisted `/s/<id>` link.
- A username address opens the same viewer as `/s/<id>`: the pill and eyebrow
  say "Public address", a note above the record gives the address to share
  with Copy and the fixed `/s/<id>` link, and the no-JS summary links the
  address's `.md` sheet. The sheet's own links use the address too.
- The landing's example is the owner's real snapshot. The hero record card
  carries that machine's values (host `plazir27`, Arch Linux, kernel
  7.2.11-arch1-1, AMD Ryzen 9 9950X, 30.3 GiB, RTX 5070, 1537 packages, 674
  configs, 259 redactions, six real folder files with their hashes) as static
  HTML, labelled "Real machine", and the header's "Example ↗", the hero's
  "A real snapshot ↗" and the footers' "Explore a real snapshot" open
  `/veigapunk/2026-11-10`. The synthetic fixture stays, labelled synthetic,
  for `?demo=1`, the five tools, "Load sample" and the links on the 404 and
  recovery pages. The ledger gained one username sentence; the estimates
  caution, the 180-day row and the JSON line were shortened and the hero pill
  and caption lost their dates and link, so the landing measures 4.557 screens
  at 1440×900 and 7.435 at 390×844 (limits 4.6 and 7.5; `2c35cb0` measured
  4.560 and 7.479 the same way).

## Optional private repository (2026-11-10)

- The landing names collector `v1.1.0` and links its release. The install spec
  list gains `Your own repo`: optional `xsnapshot-repo init` puts the folder in
  a private GitHub repository the visitor owns, `update` adds the next snapshot
  and the website is not involved. The boundary's local column links the
  collector's `docs/PRIVATE-REPO.md` at that tag in one caption line
  (`.ledger-note`). To stay in budget the `Is not` row and the "Then open that
  folder" link were removed and "not a backup" moved into the `Reads` row: the
  landing measures 4.58 screens at 1440×900 and 7.49 at 390×844 (limits 4.6
  and 7.5), about 695 words of main text at 1440.
