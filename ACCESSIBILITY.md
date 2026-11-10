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

## Primary guidance

- https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html
- https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html
- https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html
- https://www.w3.org/WAI/ARIA/apg/patterns/tabs/

No new runtime dependency, remote asset, telemetry or API is introduced.
