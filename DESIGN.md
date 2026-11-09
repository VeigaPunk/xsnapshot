# xsnapshot — DESIGN.md

**Status:** binding visual direction for every xsnapshot surface: landing (`/`),
viewer (`/view.html`), shared page (`/s/<id>`), local tools (the workbench) and
recovery (`/recover.html`).
**Owner:** João. **Date:** 2026-11-09.
**Stack:** static HTML + plain CSS + ES modules under `public/`; no build, no
framework, no external requests (strict CSP, `font-src 'self'`).
**Family:** sibling of xsnap.app (`~/Projects/xsnap/docs/design/DESIGN.md`).
Same lights-out terminal grammar and token names; its own accent and voice.
**Implementation:** `public/assets/tokens.css` (tokens + `@font-face`),
`base.css` (reset, type, chrome, controls, fields, notices, prompt line,
tables, publication components and the recovery page), `viewer.css` (the
rendered record: heading, sidenav, blocks, the record vocabulary, specs,
folds, scan, inventory, delete panel, server summary), `workbench.css` (the
local tools) and `landing.css`. Load order is always
`tokens → base → viewer → workbench → page`; `/view.html` and `/s/<id>` load
the first four, `/recover.html` the first two, `/` all five. Each component is
defined in exactly one file. A value that is not in this document does not
ship.

---

## 1. Stance

**A machine, printed to a terminal you own.** xsnapshot is a last-known-good
record of a PC, so the interface looks like one: a spec sheet, a file tree, a
sealed manifest, a prompt line. Personality comes from the subject and the
type, never from decoration.

- True black canvas `#000000`. Depth from 1px hairlines, never from elevation.
- JetBrains Mono NL everywhere, including the wordmark. Monospace is the voice.
- One accent: **phosphor lime**. Lime means *the signal or the crossing*
  (§2 rules), never decoration.
- The product shows its own artifact. The landing hero is a static rendering of
  the synthetic sample (`public/fixtures/sample-snapshot.json`): its summary,
  its seal and the one file that can leave. Never real machine data.
- Every band reads as part of one instrument: numbered eyebrows
  (`01 — …`), hairline-separated rows, label/value pairs.

**Anti-atmosphere:** gradients, glows, glass, noise, soft-shadow floating
cards, emoji, centred marketing heroes, three equal cards in a row, accent
left-border cards, illustrations that are not the product.

---

## 2. Colour

Dark only: `color-scheme: dark`, no `prefers-color-scheme` branch.

| Token | Value | OKLCH | On `#000` | Role |
| --- | --- | --- | --- | --- |
| `--bg` | `#000000` | `0 0 0` | — | Canvas and every card fill |
| `--text` | `#e8e9e6` | `0.932 0.004 122` | **17.23:1** | Primary text |
| `--text-strong` | `#ffffff` | `1 0 0` | 21:1 | Emphasis only (result states, the shared file) |
| `--muted` | `#80847e` | `0.608 0.010 135` | **5.52:1** (4.72:1 on `--surface`) | Labels, captions, secondary copy |
| `--muted-raised` | `#9a9e98` | `0.694 0.010 135` | 7.72:1 | Muted copy on tinted layers (top bar, captions) |
| `--accent` | `#c4f252` | `0.90 0.19 124` | **16.17:1** | Links, focus, signal squares, cursor, tab bar, `h1 em`, progress |
| `--accent-wash` | `rgba(196,242,82,.12)` | — | — | Drop zone while dragging only |
| `--accent-ink` | `#0b0c0b` | — | 14.9:1 on accent | Text on an accent fill (selection) |
| `--line` | `#2f3130` | `0.311 0.003 165` | 1.60:1 | Structural hairline: rules, card edges, table rows |
| `--line-control` | `rgba(255,255,255,.35)` | — | **3.00:1** | Interactive edges: fields, secondary buttons, dashed drop zone |
| `--line-control-hover` | `rgba(255,255,255,.55)` | — | 4.55:1 | Hovered control edge, unchecked checkbox ring |
| `--fill` / `--fill-2` / `--fill-2-hover` | `rgba(255,255,255,.03)` / `rgba(232,233,230,.10)` / `.16` | — | — | Quiet panel fill / in-card hover / control hover |
| `--surface` | `#161716` | `0.203 0.003 146` | 1.17:1 | Progress track; raised chip if ever needed |
| `--btn` / `--btn-hover` | `#e8e9e6` / `#cfd1cc` | — | — | Primary button fill |
| `--btn-ink` | `#0b0c0b` | — | **16.08:1** on `--btn` | Primary button label |
| `--ok` | `#3ad4aa` | `0.781 0.140 170` | 11.18:1 | Verified, clean scan, published result |
| `--warn` | `#ffb400` | `0.820 0.171 79` | 11.78:1 | Needs attention, not blocked: local findings, recovery receipt |
| `--danger` | `#ff5f57` | `0.694 0.196 26` | **7.03:1** (6.01:1 on `--surface`) | Blocked scan, destructive actions, field errors |

**Why phosphor lime.** It is the colour of an instrument readout (P1 phosphor,
oscilloscope trace, label-maker tape): a reading, not a brand flourish. It sits
at hue 124, the opposite side of the wheel from xsnap's blue `#1d9bf0`
(hue 245.5), so the two siblings are told apart at a glance while sharing every
structural rule. It was already in xsnapshot's favicon (`#d6ff4a` crop marks);
the token is that hue, slightly lowered in lightness and chroma so a 68px
italic phrase reads as ink, not neon. 16.17:1 on black clears the 7:1 text
floor by a wide margin.

**Rules**
- One accent hue in chrome. Status colours are for 1px borders, glyphs and
  short labels only, never large fills, and they are never lime.
- **Lime = the signal or the crossing.** It is allowed on: the wordmark's
  block cursor and the eyebrow signal squares; the `$` prompt; the focus ring;
  link arrows (`↗ ↓ ↑`, the only lime part of a link); the selected tab bar and
  the sidenav's current-section rail; progress values; the `Publishable` /
  `Only if you publish` crossing; the drop zone while a folder is dragged over
  it; the one italic phrase of a page `h1` (owner-approved). Everywhere else
  (step numbers, list counters, readout labels, link text) it is not.
- Colour is never the only signal: ✓ / × / ! glyphs, the words "Local" /
  "Publishable", underlines on links, the 4px tab bar, dashed vs solid edges.
- Muted text belongs on `--bg` (5.52:1) or `--surface` (4.72:1). On the
  translucent top bar use `--muted-raised`.
- `--line` never edges an interactive control; `--line-control` never draws a
  structural rule.
- Fields have a `--bg` fill so their `--line-control` edge stays at 3:1.

---

## 3. Typography

```css
--font: "JetBrains Mono NL", ui-monospace, "SFMono-Regular", Menlo, Consolas, "Liberation Mono", monospace;
```

Self-hosted at `/assets/fonts/` (byte-identical copies of xsnap's Nerd Font
subset, with `OFL.txt` and `NERD-FONTS-LICENSE.txt`). Weights **400, 500, 700 +
400 italic**; never request 600 or 800. `font-display: swap`; preload regular
and bold only, with `crossorigin`. `/assets/fonts/*` is served
`Cache-Control: public, max-age=31536000, immutable` (`public/_headers`). The
subset has no private-use Nerd glyphs; use text glyphs (`↗ ↓ ↑ → ✓ × · —`)
inside `<span aria-hidden="true">` and CSS-drawn shapes.

| Name | Size / line | Weight | Tracking | Use |
| --- | --- | --- | --- | --- |
| Display L | `clamp(40px, 5.2vw, 68px)` / 1.04 | 700 | −0.05em, word −0.4em | Page `h1` (landing: 36–56px ≤720px) |
| Display M | `clamp(30px, 3.4vw, 42px)` / 1.1 | 700 | −0.04em, word −0.35em | Section `h2` |
| Panel | 26px / 29px | 700 | −0.03em | Publish panel and workbench `h2` |
| Card | 24px / 29px | 700 | −0.03em | Ledger and drop-zone titles |
| Block | 22px / 26px | 700 | −0.02em | Viewer block `h2` (`Summary`, `Specs`, …) |
| Name | 20px / 24px | 700 | −0.02em | Host name in the record |
| Item | 17px / 20px | 700 | −0.02em | `h3` rows, result states |
| **Body** | **15px / 20px** | 400 | — | Base; field text; values |
| Lede | 16px / 26px | 400 | — | Hero lede, max 46ch |
| Small | 13px / 20px | 400/700 | — | Secondary copy, tables, links-as-actions, spec rows |
| Meta | 12px / 17px | 400 | — | Captions, footer, file lists, notes |
| Label | 11px / 18px | 700 | 0.14em, uppercase | Eyebrows, kickers, `dt`, `thead th`, card labels |
| Count | 26px / 29px | 700 | −0.03em, tabular | Big figures in the record (`6 packages`) |

**Rules**
- Base body 15px/20px (unitless 1.3333). Never 16px as base.
- `text-wrap: balance` on headings, `pretty` on paragraphs; reading width
  ≤ 60ch (lede and section intros 46ch, long notes 72ch).
- `font-variant-numeric: tabular-nums` on tables, spec values, counts, hashes.
- Italic is a voice device for the one accent phrase in `h1` (400 italic,
  `--accent`). Never a state.
- A mono comma/period sits mid-cell; in display headings pull it to its word
  with `.tuck` (`margin-left: -0.2em`).
- **Wordmark:** `<b>x</b>snapshot` + `.brand-cursor` (an 8×16px lime block,
  the terminal cursor; xsnap's sibling mark is a round dot). 22px in the top
  bar (19px when the bar's content box ≤ 300px), 20px in the footer,
  letter-spacing −0.06em.

---

## 4. Spacing, grid, breakpoints

**Scale (px):** `2 4 6 8 10 12 16 20 22 24 30 34 36 40 44 56 60 64 72 80 84 88`.
4px base; 8/12/16 are the workhorses; 6/10 only for icon and inline gaps;
≥ 30 is section rhythm. No 14, 18, 26, 28 or 48 as spacing.

**Page column:** `.wrap` = `min(1180px, 100% − 48px)`; `100% − 40px` ≤ 1000px;
`100% − 32px` ≤ 720px (288px at 320). The top bar is full-bleed with its
content on the same column.

**Bands:** landing sections `padding: 72px 0` (88 ≥ 1500px, 56 ≤ 1000px,
44 ≤ 720px), separated by one `--line` rule. Two-column bands use
`minmax(0,1fr) minmax(0,1.25fr)` (hero `1fr 1fr`) with a 64px gap (40px
≤ 1000px) and collapse to one column ≤ 900px.

| Breakpoint | Rule |
| --- | --- |
| 320px | Floor: `scrollWidth <= innerWidth`, before and after a snapshot renders |
| 480px | Hero record drops spec rows and hash column; record counts tighten their tracking; spec lists stack label over value; command text 12px |
| 600px | Tool grids → one column; inventory table becomes labelled records; workbench tabs become a 3-column grid (2 ≤ 420px) |
| 720px | Column margin 16px; ledger stacks; import buttons stretch full width (the command's own wrap is a container query, §6.6) |
| 900px | Landing two-column bands → one column |
| 1000px | Column margin 20px; viewer sidenav becomes a horizontal strip above the blocks |
| 1440px | Reference width for all measurements |
| 1500px | Landing bands gain vertical rhythm only |

Top-bar secondary links hide when the bar's own content box is ≤ 560px
(`@container topbar`), so the CTA never wraps.

---

## 5. Composition

- Left-aligned everything. No centred body text, no centred hero.
- Hairlines do the dividing; a card is used only where a thing is an object
  (the record, the drop zone, the publish panel, a result).
- **Cards are flat:** 1px `--line` (or `--line-control` when the whole card is
  an interactive surface), `--r-card` 16px, `--bg` fill, no shadow.
- Don't nest boxes: a card inside a card becomes a hairline-topped section
  (`.publish .workbench`).
- Lists of things are numbered rows (`01`, `02` … 11px/700 muted), not grids of
  equal cards.
- Label/value pairs are the house layout: 11px uppercase label left, 13–15px
  value right, a `--line` rule under each row.

### Landing (`/`) order
1. Top bar — wordmark; `Uses`, `Install`, `Sample ↗`; CTA pill `Open a snapshot`.
2. Hero — a grid with three areas. Left top: eyebrow, `h1` "Your PC, *on the
   record.*", a three-sentence lede, CTA + text link. Below it, 40px under the
   CTA: the install prompt line with Copy and one fine line (pin · uploads
   nothing · read the script, the last separator kept with its link). Right: **the record**
   (§6.9). ≤ 900px the order is copy → record → install, and ≤ 480px the
   record drops its spec rows so path, host, counts and folder reach the first
   screen.
3. `01` Uses — sticky lead + five unnumbered hairline rows (h3, sentence,
   link into `/view.html?demo=1&goal=…`), then the point-in-time disclaimer.
4. `02` Boundary — one ledger, two columns: *Stays local* / *Only if you publish*.
5. `03` Import (`#share`) — lead + muted-numbered steps left, drop zone right;
   `[data-stage]` renders the snapshot full width beneath.
6. `04` Install (`#install`) — lead + pin left; command and a spec list right.
7. Footer.

Only sections and import steps are numbered. Body copy in bands is 14px/20px;
13px is for dense tool and record text, 12px for captions.

---

## 6. Components (all in `base.css` unless noted)

### 6.1 Buttons — one pill spec
`--ctl-h` 36px pill, `--ctl-pad` 8px 16px, 15px/700, `--ctl-gap` 8px,
`--r-pill`, `word-spacing: var(--ctl-word)` (−0.25em: a mono space is a full
0.6em cell, so labels otherwise read as separate cells). A transparent
`::after` (`inset: -4px 0`) makes the hit area 44px without moving layout.

| Variant | Selector | Fill | Label | Edge |
| --- | --- | --- | --- | --- |
| Primary | `button`, `.button` | `--btn` | `--btn-ink` | `--btn` |
| Secondary | `.ghost` | transparent | `--text` | `--line-control` |
| Danger | `.delete button`, `.recovery-delete button` | transparent | `--danger` | `--danger` |
| Disabled | `:disabled` | transparent | `--muted` | `--line-control` |
| Text link | `.text-link` | — | `--text`, 13px/700, 45% underline | — |
| Quiet | `.drop-sample .quiet` (landing) | — | `--text`, 14px, underline | — |

Hover: primary `--btn-hover`; secondary `--fill-2-hover` + `--line-control-hover`;
danger fills `--danger-hover` with white. Press `scale(0.96)` (100ms), off
under reduced motion. One primary per view.

**Links (one style).** In-content links are `--text` with a 1px underline at
45% of their colour, solid and `--text-strong` on hover; an arrow after the
label is the only lime part (`a:not(.button) > span[aria-hidden]`). Glue the
arrow to the last word with `&nbsp;` so it never wraps alone. Focus rings on
links get a 4px radius. Navigation links (top bar, footer) carry no underline
at rest; footer links are 44px tall.

### 6.2 Fields
All text inputs, selects and textareas (`base.css`, no per-feature selector):
`min-height 44px`, `padding 10px 12px`, `--bg` fill, 1px `--line-control`,
`--r-field` 12px, 15px text. Hover edge `--line-control-hover`; focus edge
`--accent` + ring. Placeholder `--muted`. Invalid (`[aria-invalid=true]`): 2px
`--danger` edge + `.field-error` text prefixed "Check:"; forced colours: 2px
dashed. File inputs: pill `::file-selector-button`.
**Checkbox:** native, 20×20, `accent-color: --accent`. A 1px
`--line-control-hover` outline drawn *inside* the box (`outline-offset: -1px`)
replaces Chromium's faint native edge, so the unchecked box reads at 4.55:1;
checked turns the edge lime; disabled drops to 50% opacity so its grey fill
cannot read as checked; focus is a 2px accent ring outside (offset 2px). Its
label is `.check`: flex, 12px gap, 13px/20px, max 72ch.

### 6.3 Focus
`:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px }`.
Filled buttons add `box-shadow: 0 0 0 2px var(--bg)` so the ring keeps ≥ 3:1 on
both edges. File-picker labels show the ring via `:focus-within`. Skip-link
targets (`main[tabindex=-1]`, `section[tabindex=-1]`) and headings focused
after a load take focus without a ring: they are destinations, not controls.

### 6.4 Labels and chips
- `.eyebrow`: 11px/700/0.14em uppercase `--muted`, led by `.signal`.
  Landing eyebrows are numbered: `01 — Less rediscovery`.
- `.kicker`: the same label without the signal (rows, cards, dl labels).
- `.signal` / `.release-dot`: 6×6px **square** in `--accent` (xsnap's is round).
- `.pill`, `.tag`: 12px/500, 2px 8px, 1px `--line-control`, `--r-chip` 4px.
  `.tag.bad` uses `--danger`.

### 6.5 Notices
- `.banner`: neutral notice. 1px `--line-control`, `--r-field`, `--fill`,
  12px 16px, 13px. Never an accent left border.
- `.status`: live text, 13px `--muted`, `min-height` 20px.
- `.scan.ok` ✓ / `.scan.warn` ×: `--r-card` box, edge `--ok` (55% mix) or
  `--danger`, glyph prefixed on the first paragraph.
- `.verified-note`: ✓ in `--ok` + text. `.local-findings`: 1px `--warn` card,
  `!` before its `h3`. `.result-card`: `--ok` edge; `.recovery-card`: `--warn`.

### 6.6 Prompt line
`.command`: the install line. A pill concentric with its 36px button
(`border-radius: calc(var(--ctl-h) / 2 + 8px)`), 1px `--line`, 13px, a lime
`$ ` before the code. Command tokens are `.nw` spans, so it breaks only
between `curl -fsSL`, the URL and `| bash`. It is a size container: below a
529px content box the code takes the full row and Copy sits right-aligned
beneath it (one line needs 409px of `$ ` + command (8px rendered cells, −0.01em), an 8px gap and the 112px
button). `[data-copy]` is 13px, 12px side padding, `min-width: calc(11ch + 24px)`, so "Copy",
"Copied" and "Copy failed" never reflow; the result is also announced in a
visually hidden `role=status` (`[data-copy-status]`).
`.command-line` (links and tokens inside cards): flex row, `--r-field`, wraps
anywhere.
`pre`: 1px `--line`, `--r-field`, 16px padding, 13px/20px, `pre-wrap`.

### 6.7 Tables
`.table-wrap`: 1px `--line`, `--r-field`, `overflow-x: auto`. Cells
`10px 16px`, 13px/20px, tabular, 1px `--line` row rules. `thead th` uses the
Label style on `--fill`. `caption` 700, left. Rows hover `--fill`.
**Inventory** (≤ 600px): `thead` visually hidden; each row becomes a
`--r-field` record with `.inventory-cell-label` (Label style) over the value.

### 6.8 Rendered snapshot (`viewer.js`)
- `.viewer-heading` (view and shared pages): eyebrow + `h1` "This setup, *in
  context.*" (`clamp(36px, 4.4vw, 56px)`), muted note right. The heading never
  says "Your": a shared page shows someone else's machine. `viewer.js` writes
  the eyebrow per mode into `[data-viewer-mode]` (as text): "Synthetic sample
  · read-only", "Shared snapshot · unlisted · captured YYYY-MM-DD" or "Local
  preview · nothing uploaded"; the Summary's record bar carries the matching
  pill ("Synthetic sample", "Shared · unlisted", "Local preview").
- `.layout`: `200px | 1fr`, gap 40px. `.sidenav`: sticky at
  `--topbar-h + 24px`, 1px `--line` left rail, 13px `--muted` links each led
  by a CSS counter (`01`…, hidden from assistive tech with `content: … / ""`).
  The section in view gets `aria-current="location"` (an IntersectionObserver
  in `viewer.js`; presentation only) and shows a 2px lime rail and bold ink.
  ≤ 1000px: horizontal scrolling strip with a bottom rule, 44px targets.
- `.block`: `24px 0 36px`, top `--line`, `h2` at Block size led by the same
  counter, so sidenav and blocks share numbers.
- **Summary = the record** (§6.9): the viewer renders the same `.record`
  component as the landing hero.
- `.specs`: `minmax(8rem,14rem) | 1fr`, 13px, row rules, tabular; `dt` uses the
  Label style (11px/700 uppercase), the same as the Summary and the server
  summary: one label style per page.
- Inventory tables: short numeric columns (`Bytes`, `Files`, `Redactions`,
  `Exit`, `stdout`, `stderr`) get `.inventory-num` (16ch) so hashes and paths
  get the width. Page buttons are 13px and never wrap.
- `.fold`: `<details>` with a `+`/`−` marker, 13px/700 summary, line count in
  12px muted, `pre` body.
- Block devices: `.disk` rows; children sit in `.disk-children`, 16px in on a
  1px `--line-control` rail (no inline styles).
- `.scan.ok` / `.scan.warn`, `.hits` rows with `.tag` + `code` + `.path`.
- `.docker-status` banner and `.docker-section` rows.
- `.delete`: `--danger` card with a visible "Delete token" label above the
  field, a danger button, and 16px before the receipt hint. A successful
  deletion's status gets `.done` (✓ in `--ok`, ink text), as on the recovery
  page.
- `.snapshot-access` (server-rendered, readable without JS): a `--r-card`
  details panel with Label `dt` rows; it sits after `main`, before the footer.

### 6.9 The record (`viewer.css`; hero extras in `landing.css`)
One component, two places. A `--r-card` box: bar (`snapshots/<snapshot_id>/`;
the hero adds a `Synthetic sample` pill), host name, meta line
(`captured_at · schema · collector`), spec rows (OS, Kernel, CPU, Memory, GPU),
three big tabular counts (Packages, Configs, Redactions). The landing hero adds
the folder as a hairline tree (each artifact's short SHA-256 from the fixture
and its scope; `snapshot.json` is the only `Publishable` row, in lime, without
an arrow because it is not a link) and a provenance caption: "Synthetic sample
from `fixtures/sample-snapshot.json`. Not a real machine. Only `snapshot.json`
can be published." Every hero value must equal what `viewer.js` renders for
the fixture.

### 6.10 Publish panel and workbench
- `.publish`: `--r-card`, 1px `--line-control`, 30px padding (20/16 ≤ 720px).
  Eyebrow, Panel `h2`, 13px muted intro (64ch), then report, notices,
  `.check`, primary button, `.status`, result. The synthetic sample says it is
  a JSON-only preview and that publishing is disabled for it; a JSON-only
  preview's review checkbox names the JSON and the scan, not a REPORT.md.
- `.workbench` (`workbench.css`): `--r-card` card on its own page; inside
  `.publish` it becomes a section with a top hairline. Tabs
  (`.workbench-tabs [role=tab]`) are the record's strip: 13px muted labels,
  44px tall, a 4px lime pill bar under the selected one (`aria-selected`),
  bottom `--line`. ≤ 600px the strip becomes an even 3-column grid (2 ≤ 420px)
  instead of scrolling; order, roles and arrow keys are unchanged. Forced
  colours: selected tab `Highlight` fill + 2px border.
- Tool grammar: **Inputs → Readout → Note.** `.tool-fields` is an inputs panel
  (`--fill`, 1px `--line`, `--r-field`, an "Inputs" Label). Results
  (`.calculation-result`, `.benchmark-result`, `.benchmark-comparison`,
  `.comparison-summary`, `.gguf-result`, `.model-benchmark-result`,
  `.game-reference`) are black `--r-field` frames with a `--line-control` edge;
  computed ones carry a "Readout" Label. Readout figures are 22px/700
  tabular; the state line is 17px/700 `--text-strong`. States that hold only a
  note stay unframed. `.tool-facts`: Label `dt` over `dd` on a top hairline.
  `.tool-note` (assumptions and sources): 12px `--muted`, prefixed "Note ·",
  always visible.
- Model memory rows: an SVG bar (attributes only, no inline styles) scaled to
  the largest total; the part within the budget in `--text`, any excess in
  `--danger`, a 1px `--text-strong` budget mark; over-budget captions are led
  by a × and the bar's label says "over the memory budget". Frame bins stay
  6px progress bars with a lime value. Numbered checklists (`.workbench ol`)
  use muted `01` counters on hairline rows. Fields that hold long choices
  (file inputs, the comparison direction) span the whole inputs row.

### 6.10b Recovery page (`/recover.html`, `base.css`)
Two columns ≤ 900px stacked: eyebrow + `h1` + lede left; a `--r-card` panel
right with `.recovery-rules` (Label `dt` rows: *Local first*, *A key*), the
receipt picker pill + `Clear receipt`, help and status. A loaded receipt is a
`--warn`-edged `.recovery-loaded` card: prepared link as a `.command-line`,
actions, then `.recovery-delete` with a danger button.

### 6.11 Chrome
- `.topbar`: sticky, `--topbar-h` 53px, `rgba(0,0,0,.72)` + `blur(12px)`,
  bottom `--line`. Nav links 13px/500 `--muted-raised`, 24px min with a
  transparent 44px overlay.
- `.skip`: fixed pill, appears below the bar on focus.
- `.site-footer`: top `--line`, `30px 0 40px`, 12px muted; wordmark, one line,
  footer nav (`--text` links), schema line.

### 6.12 Drop zone (`landing.css`)
1px **dashed** `--line-control`, `--r-card`, `--fill`, 40px padding (24/20
≤ 720px), left-aligned. It opens with `.drop-path` (the folder the collector
writes, in the record's file-tree type), then the title, help, two pills
(folder, JSON) and the sample as a quieter `.quiet` text button with its
"synthetic" note. Dragging (`.hot`) → lime edge + `--accent-wash`;
`:focus-within` → brighter edge only. After a successful import
`.drop-status` shows a ✓ line with an `--ok` edge (polite `role=status`) and
focus moves to the rendered record's first heading; failures do neither.

---

## 7. Radii and borders

| Use | Value |
| --- | --- |
| Cards, panels, record, drop zone | `--r-card` 16px |
| Fields, tables, `pre`, banners, result areas, inventory records | `--r-field` 12px |
| Tags, pills | `--r-chip` 4px |
| Buttons, tab bar, progress | `--r-pill` 9999px |
| The install prompt line (around a 36px pill, 8px inset) | `calc(var(--ctl-h) / 2 + 8px)` = 26px, concentric |
| Structural edge | `1px solid var(--line)` |
| Interactive edge | `1px solid var(--line-control)` (dashed for the drop zone) |
| Status edge | `1px solid var(--ok | --warn | --danger)` |
| Focus | `2px solid var(--accent)` outline |

Nested surfaces: outer radius = inner radius + padding, or drop the inner box.

---

## 8. Motion

| Duration | Easing | Use |
| --- | --- | --- |
| 100ms | ease-out | Press `scale(0.96)` |
| 120ms | ease-out | Link colour / underline |
| 150ms | ease-out | Control fill, edge, drop-zone state |

Explicit `transition-property` lists only; never `transition: all`. No scroll
animation, parallax, springs or shimmer. `scroll-behavior: smooth` with
`scroll-padding-top: --topbar-h + 16px`. Under
`prefers-reduced-motion: reduce` every transition and animation is off and the
press scale is removed.

---

## 9. Accessibility floor

WCAG 2.2 AA contrast (numbers in §2); visible `:focus-visible` on every
control; 44px targets (24px minimum for inline links, with overlays where
needed); one `h1` per page and ordered headings; forced-colours usable
(`ButtonText` edges, `Highlight` focus and selected tab, `CanvasText` signal
squares); no horizontal scroll at 320px; colour never the only signal.

---

## 10. Do / Don't

**Do**
- Render the product's own artifact; derive every number from the fixture.
- Use label/value rows and numbered lists; let hairlines separate.
- Keep one primary button per view and one accent phrase per page.
- State mechanics before promises: "It uploads nothing." "Unlisted does not
  mean private."
- Reuse a `base.css` component before writing a page rule.

**Don't**
- Raise the canvas above `#000000`, add gradients, glows, shadows or textures.
- Introduce a second accent, or use lime for status.
- Use emoji, icon fonts, ASCII/box-drawing diagrams, or Nerd private-use glyphs.
- Put three equal cards in a row, or an accent border on one side of a card.
- Invent numbers or compatibility/FPS promises; the copy states what the
  record knows and what still needs checking.
- Inline `style` attributes, `<style>` blocks, `data:`/`blob:` URLs in CSS, or
  any external request.
