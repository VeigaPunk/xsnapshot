# Accessibility verification scope

The product uses native form controls, labeled tabs, explicit result text and
one self-hosted monospace family (JetBrains Mono NL, no remote requests).
These checks improve specific interactions; they do not certify the whole site
as WCAG conformant.

## Changes

- The home skip link now focuses the import section, rather than only scrolling.
- Model numeric errors are field-specific, linked with aria-describedby, and
  marked aria-invalid. They clear when corrected without moving keyboard focus.
  Runtime reserve and concurrency are required; an unknown memory budget may be
  left blank. Fractional recorded memory budgets do not cause step mismatches.
- Comparison pagination moves focus to the first newly displayed row. Clearing
  returns focus to the file control. The result count has a persistent polite
  status region, including after filtering.
- In forced-colors mode, the selected tab uses system Highlight/HighlightText
  with a distinct boundary. Invalid fields use a dashed border plus error text,
  so state is not communicated only by color. Progress displays use system colors.
- The existing reduced-motion preference keeps scrolling immediate. Narrow
  anchor offsets leave room for the wrapped sticky navigation.
- Design system revamp (2026-11-09): text contrast is measured per token in
  DESIGN.md §2 (body 17.23:1, muted 5.52:1, control edges 3.00:1). Unchecked
  checkboxes draw a 4.55:1 edge inside the native box; disabled ones drop to
  50% opacity so they cannot read as checked. Under 600px the tool tabs wrap
  into a grid instead of scrolling; tab roles and arrow keys are unchanged.
  Decorative generated labels (section numbers, "Inputs", "Readout", "Note ·",
  ✓/×/!) use `content: … / ""` so assistive tech does not read them.
  The viewer sidenav marks the section in view with `aria-current`. Copy
  results and successful imports are announced in polite status regions;
  failed imports do not move focus. Footer links and link arrows have 44px
  targets and never wrap away from their label.
- Polish round (2026-11-10): consent and acknowledgement checkboxes stay native
  and 20 × 20 CSS pixels; the `.check` label is the click target and is at
  least 44px high (`min-height: 44px`, `padding-block: 12px`), so the visible
  box is deliberately smaller than the 24 × 24 control floor and its label
  carries the target instead. Import progress is polite `role="status"` text
  written into a region that exists before the first import, and rejections
  are a fresh `role="alert"` with a decorative `×` prefix, so a
  failed selection is announced without moving focus. Import lines and the
  hero's "Read the script first" link span every wrapped line with a 44px
  target. The viewer's empty and failure states are announced by heading and
  offer a real action; the small-screen section menu is a native `<details>`
  that closes on Escape with focus back on its summary, and each section link
  moves focus to the section heading (`tabindex="-1"`, no ring: a destination).
  When focus leaves that menu it closes; opening it overlays the record rather
  than shifting it. A local tool file that fails to parse marks its input
  `aria-invalid` and shows a `.field-error`, without framing the message as a
  readout.
- Polish round two (2026-11-10): the viewer heading is a labelled region
  (`<section class="wrap viewer-heading" aria-labelledby="viewer-heading-title">`,
  matched by the fallback shell in `functions/s/[id].js`), so the `h1` sits
  inside a landmark. The landing import stage `[data-stage]` is a
  `role="region"` labelled "Snapshot preview and publish review" only while it
  holds a rendered record; `home.js` removes both when a new import starts, and
  the role-less `div` no longer carries an `aria-label`. The local-file
  findings table keeps its table semantics when it stacks at ≤ 480px: the
  header row is visually hidden but stays in the accessibility tree, rows and
  cells keep their roles with explicit header references, and each stacked
  cell shows a visible label. The publish outcome paragraph is focusable
  (`tabindex="-1"`) and receives focus after a successful publication, an
  uncertain outcome, a publication conflict (409) and a failure to prepare the
  publication; after a retryable rejection (400, 413, 415) the button is
  enabled again and keeps focus. Inventory wrappers no longer carry
  `aria-label`; each table's `<caption>` names it.

## Targeted browser regression checks

The added Chromium scenario runs at desktop, 390 px and 320 px widths:

1. Keyboard skip-link activation and tab Home/End/arrow behavior.
2. Specific accessible validation state and correction, with focus retained.
3. Labels, unique IDs and minimum 24 × 24 CSS-pixel targets for visible enabled
   workbench controls. The consent checkbox is the one exception: its box is
   20 × 20 and its `.check` label is the ≥ 44px target.
4. Authored control/placeholder text contrast >=4.5:1 and input boundary contrast
   >=3:1 using computed colors/background composition for these controls.
5. Comparison pagination/clear focus destinations and count updates.
6. Reduced-motion and forced-colors state rendering plus screenshots.
7. No horizontal page overflow in the exercised states.

The tests cover these native-tool controls and interactions, not every text
node, all browser/OS combinations, assistive-technology announcements, every
WCAG exception or a complete human usability audit. Real screen-reader testing,
additional browsers and user testing remain valuable release checks.

An axe-core 4.14.0 run on seven pages and states at 1440×900 and 390×844 found
no violation of impact serious or critical. Its one moderate finding (a
heading outside a landmark) and one `aria-label` on a role-less element are
fixed as described above. The run is a rule-based scan of those states, not a
conformance audit: it does not cover assistive-technology announcements,
other browsers or the states it did not open.

## Primary guidance

- https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html
- https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html
- https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html
- https://www.w3.org/WAI/ARIA/apg/patterns/tabs/

## Accounts and readable links (2026-11-10)

- The home top bar's secondary destinations are `Install`, `Example ↗` and
  `Account`, rather than `Uses`. At the small top-bar breakpoint these hide
  without removing the publish action, Account stays in the footer, and the
  body still exposes installation and the sample.
- The optional account page uses a status notice for updates and an alert
  slot for load/sign-out errors, standard buttons for providers and
  disclosed confirmation controls for deletion. Opening confirm moves focus
  to the destructive action; Escape or Cancel returns it to the opener. Delete
  success moves focus to the history list heading; sign-out/account deletion
  moves it to the notice; unconfirmed outcomes focus a status/error. The
  provider label and machine fields are rendered as text.
- The publish destination is a labelled radiogroup of two native choices,
  stated as account retention versus publish-without-account. The selected
  account choice announces its exact signed-in label and warns before
  rotating the oldest full-list entry; destination updates are triggered on
  focus/visibility and do not reset the local record, review or receipt.
- A brief non-JavaScript sheet remains readable in a normal `<pre>` within a
  disclosure, with complete Markdown and raw JSON linked above it. The
  extensionless shared URL negotiates Markdown for non-HTML fetchers. This is
  not a claim about every reader's presentation or assistive technology.
- Post-publication feedback is restored in a dismissable section labelled
  "Published from this tab" at the start of the page; the result and private
  recovery receipt are not closed. The import's polite status points to the
  review heading; failed imports are scrolled into view and an empty folder
  is rejected with its own explicit message.
- The browser review covered native-dialog focus paths, label/value text
  safety and current tab-storage behavior. It does not assert screen-reader
  certification, every browser or an accessibility conformance claim.

No new runtime dependency, remote asset, telemetry or API is introduced.
