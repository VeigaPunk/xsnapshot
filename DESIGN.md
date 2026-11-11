# xsnapshot — DESIGN.md

**Status:** binding visual direction for every xsnapshot surface: landing (`/`),
viewer (`/view.html`), shared page (`/s/<id>`), local tools (the workbench),
recovery (`/recover.html`) and the status pages (`/404.html` and the 503
document).
**Owner:** João. **Date:** 2026-11-10.
**Stack:** static HTML + plain CSS + ES modules under `public/`; no build, no
framework, no external requests (strict CSP, `font-src 'self'`).
**Family:** sibling of xsnap.app (`~/Projects/xsnap/docs/design/DESIGN.md`).
Same lights-out terminal grammar and token names; its own accent and voice.
**Implementation:** `public/assets/tokens.css` (tokens + `@font-face`),
`base.css` (reset, type, chrome, controls, fields, notices, prompt line,
tables, publication components and the recovery page), `viewer.css` (the
rendered record: heading, sidenav, section menu, empty and failure states,
blocks, the record vocabulary, specs, folds, scan, inventory, delete panel,
server summary), `workbench.css` (the local tools), `landing.css` (the landing)
and `status.css` (the status pages' composition). Load order is always
`tokens → base → viewer → workbench → page`; `/view.html` and `/s/<id>` load
the first four, `/recover.html` the first two, `/` all five, and the status
pages `tokens → base → status`. Each component is defined in exactly one file.
A value that is not in this document does not ship.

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

Dark only on screen: `color-scheme: dark`, no `prefers-color-scheme` branch.
Print is the one light surface (see Print below).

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

**Print.** A printed record is a paper sheet, not the terminal. `viewer.css`'s
`@media print` block sets `color-scheme: light` and maps every token to a white
background and black ink, with a 16mm page margin. Hidden in print: top bar,
skip link, sidenav, section menu, workbench, publish and delete controls,
buttons, inputs and footer navigation. The record header and every numbered
section print in order, folds open, inventory tables expanded to all rows and
long values wrapped. `beforeprint` opens the folds and expands the inventories
(`printInventories(root)` in `inventory.js` returns a restore function);
`afterprint` restores the filter, page and fold states and the focused inventory
row. Fold text keeps its column spacing and wraps inside the page
(`white-space: break-spaces`). On the landing page the rules that hide the other
sections apply only when a record is rendered in the stage; with no record the
landing prints its own content, with the hero in one column and its sample
record allowed to break across pages.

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

**Bands:** landing sections `padding: 56px 0` (72 ≥ 1500px, 44 ≤ 1000px,
30 ≤ 720px), separated by one `--line` rule. Two-column bands use
`minmax(0,1fr) minmax(0,1.25fr)` (hero `1fr 1fr`) with a 64px gap (40px
≤ 1000px) and collapse to one column ≤ 900px with a 30px gap.

| Breakpoint | Rule |
| --- | --- |
| 320px | Floor: `scrollWidth <= innerWidth`, before and after a snapshot renders |
| 480px | Hero record drops spec rows and hash column and lists only the first three folder files (`snapshot.json`, `REPORT.md`, `ARTIFACTS.sha256`); record counts tighten their tracking; spec lists keep the label beside the value in an 88px column with 10px row padding; landing section `h2` margins drop to 12px and `.use-list` rows to 12px; the tool rows in `#why` stack link over description; the local-file findings table stacks into labelled records with its header row visually hidden but still in the accessibility tree (§5); command text 12px; the recovery page's receipt picker takes the full row, so `Clear receipt` wraps beneath it (§6.10b); status pages use a 36px `h1` and 44px block padding (`status.css`) |
| 600px | Tool grids → one column; inventory table becomes labelled records; workbench tabs become a 3-column grid (2 ≤ 420px) |
| 720px | Column margin 16px; ledger stacks; import buttons stretch full width (the command's own wrap is a container query, §6.6) |
| 900px | Landing two-column bands → one column |
| 1000px | Column margin 20px; the viewer sidenav is replaced by the sticky `.section-jump` disclosure (§6.8) |
| 1440px | Reference width for all measurements |
| 1500px | Landing bands gain vertical rhythm only |

Top-bar secondary links hide when the bar's own content box is ≤ 560px
(`@container topbar`), so the CTA never wraps. The landing bar carries three
secondary links (`Install`, `Example ↗`, `Account`); `Account` is also in the
footer, so every destination stays reachable when they hide.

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
1. Top bar — wordmark; `Install`, `Example ↗` (the real example,
   `/veigapunk/2026-11-10`), `Account` (to `/account`); CTA pill `Open a snapshot`.
2. Hero — a grid with three areas. Left top: eyebrow, `h1` "Your machine
   changes. *Your snapshot doesn’t.*" (the italic phrase is the one accent
   phrase), a three-sentence lede that stays within three lines at 1440 (one
   command, nothing uploads until you publish, one link for any assistant),
   CTA + text link ("A real snapshot ↗", to the same example; it stays on the
   CTA's line at 390). Below it, 40px under the
   CTA: the install prompt line with Copy and one fine line — "Pinned to
   collector v1.1.0. Uploads nothing." with "Read the script first" on its own
   line (a block link, `width: fit-content`, 12px block padding for a 44px
   target). No "·" separators, so none can sit next to a line break. Right: **the record**
   (§6.9). ≤ 900px the order is copy → record → install, and ≤ 480px the
   record drops its spec rows and keeps three folder files so path, host,
   counts and folder reach the first screen.
3. `01` Ask (`#ask`) — sticky lead left (two sentences); right: a Label
   kicker, one example message as a `pre` (the share URL with `<id>`, then a
   question; base `pre` component, no lime), then four unnumbered hairline
   rows from `.use-list` (h3 question a person would type, one sentence on
   what the record gives the assistant, no links), in this order: set it up
   like last time (or the install commands), switching systems, will this run
   on my PC, what changed since last month. The point-in-time caution
   (`.context-note`, 20px above) closes the right column.
4. `02` Commit (`#commit`) — sticky lead left (the analogy in three short
   sentences); right a `.spec-list` with four one-line rows (Dated, Hashed,
   Unchanging, Comparable) and one link to the Changes tool
   (`/view?demo=1&goal=compare`). Retention lives in the boundary ledger only.
5. `03` Uses (`#why`) — sticky lead (one sentence: every tool runs in the
   browser) + a compact `.use-list`: five hairline rows, each a link into
   `/view?demo=1&goal=…` (left, `minmax(0,15rem)`) and a description of at
   most eight words (right; stacked ≤ 480px), then a one-line estimates
   caution ("Estimates, not guarantees."). It lists the tools; it does not
   repeat `#ask`.
6. `04` Boundary — eyebrow and `h2` only, then one ledger, two columns:
   *Stays local* ("Everything else": report, seal, supporting files and
   config contents) / *Only if you publish* (the snapshot JSON, in one line:
   hardware, packages, services, config hashes, not contents); the shared
   column lists the two lifetimes as `.ledger-files` rows (30 days without an
   account; 180 days signed in, last 10 listed, the 11th replaces the oldest,
   and one sentence on the username address `/<name>/latest`, public to anyone
   who knows the name) above the unlisted warning and the delete token. That
   sentence was paid for by shortening the estimates caution, the 180-day row
   and the JSON line; the hero pill and caption lost their dates and link. The
   local column ends with one caption line (`.ledger-note`, 12px/17px, no
   margin) linking the optional private repository.
7. `05` Import (`#share`) — lead + muted-numbered steps left (each step a bold
   run-in label and one sentence), drop zone right;
   `[data-stage]` renders the snapshot full width beneath. While it holds a
   rendered record the stage is a `role="region"` labelled "Snapshot preview
   and publish review"; `home.js` removes both when a new import starts, and
   the role-less `div` carries no `aria-label`. The local-file findings table
   inside the publish panel stacks at ≤ 480px: each row becomes path,
   identifier kinds and total, the header row is visually hidden but stays in
   the accessibility tree, rows and cells keep their roles with explicit
   header references, each stacked cell shows its label, and the caption spans
   the row.
8. `06` Install (`#install`) — lead + pin left; command and a spec list right
   (Needs, Verifies, Reads, Writes, Coverage, Your own repo; one or two lines
   each at 1440), then the script and source links. Your own repo names the
   optional `xsnapshot-repo init` / `update` of collector `v1.1.0`; the
   boundary's local column links its `docs/PRIVATE-REPO.md` in one caption line.
   The row was paid for by dropping the `Is not` row and the "Then open that
   folder" link; "not a backup" moved into the `Reads` row.
9. Footer.

The landing is held to a budget, measured with no record loaded: at most 800
words across the sections, 4.6 screens tall at 1440×900 and 7.5 at 390×844.
A change that adds copy removes some elsewhere.

The two-column bands (`.ask`, `.commit`, `.uses`, `.import-grid`, `.install`)
share `minmax(0,1fr) minmax(0,1.25fr)` and a 64px gap (40px ≤ 1000px), and
collapse to one column ≤ 900px. The leads of `.ask`, `.commit`, `.uses` and
`.install` are sticky above 900px.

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
arrow to the last word with `&nbsp;` so it never wraps alone. Only inline
links get a 4px ring corner (`a:not(.button):not(.skip):focus-visible`), so
pill links keep their pill radius under keyboard focus. Navigation links (top
bar, footer) carry no underline at rest; footer links are 44px tall.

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
label is `.check`: flex, `align-items: flex-start`, 12px gap, 13px/20px, max
72ch, `min-height: 44px`, `padding-block: 12px`, `margin: 8px 0`. The box
stays 20×20 on the first line; the label is the ≥ 44px click target.

### 6.3 Focus
`:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px }`.
Filled buttons add `box-shadow: 0 0 0 2px var(--bg)` so the ring keeps ≥ 3:1 on
both edges. File-picker labels show the ring via `:focus-within`. Skip-link
targets (`main[tabindex=-1]`, `section[tabindex=-1]`) and headings focused
after a load take focus without a ring: they are destinations, not controls.

### 6.4 Labels and chips
- `.eyebrow`: 11px/700/0.14em uppercase `--muted`, led by `.signal`.
  Landing eyebrows are numbered: `01 — Paste the link`.
- `.kicker`: the same label without the signal (rows, cards, dl labels).
- `.signal` / `.release-dot`: 6×6px **square** in `--accent` (xsnap's is round).
- `.pill`, `.tag`: 12px/500, 2px 8px, 1px `--line-control`, `--r-chip` 4px.
  `.tag.bad` uses `--danger`.

### 6.5 Notices
- `.banner`: neutral notice. 1px `--line-control`, `--r-field`, `--fill`,
  12px 16px, 13px. Never an accent left border. Import progress is written
  into one `role="status"` banner (`[data-import-progress]`, 13px
  `--muted-raised`) that exists before the first import; empty, it collapses
  to nothing but stays rendered, because a live region must be in the
  accessibility tree before its text changes. A rejection is a freshly
  inserted `role="alert"` with a `--danger` edge and a `×` prefix drawn by
  `::before` (decorative, so it is not read out). No ellipsis prefix: the
  progress sentences end in one already.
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
`.hero-install .fine` (the note under the hero command): 12px/17px `--muted`,
  "Pinned to collector v1.1.0. Uploads nothing." then "Read the script first"
  as a block link (`display: block`, `width: fit-content`, `padding-block:
  12px` for a 44px target). It sits on its own line, so no separator can be
  orphaned at a line break.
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
- `main.viewer` reserves at least the viewport height in every state on screen
  (`min-height: 100dvh`, `padding-bottom: 56px`), so the footer starts below
  the fold and does not move when the record renders. Print is excluded, and
  so is a browser with scripting off (`@media (scripting: none)`): there the
  empty viewer takes no room and the shared page's summary follows the heading.
- `.viewer-heading` (view and shared pages): eyebrow + `h1` "This setup, *in
  context.*" (`clamp(36px, 4.4vw, 56px)`), muted note right. The heading never
  says "Your": a shared page shows someone else's machine. `viewer.js` writes
  the eyebrow per mode into `[data-viewer-mode]` (as text): "Synthetic sample
  · read-only", "Shared snapshot · unlisted · captured YYYY-MM-DD" or "Local
  preview · nothing uploaded"; the Summary's record bar carries the matching
  pill ("Synthetic sample", "Shared · unlisted", "Local preview"). The eyebrow
  changes only when a record actually renders; a failure state leaves the
  shell's static text.
  The heading region is `<section class="wrap viewer-heading"
  aria-labelledby="viewer-heading-title">`, so the `h1` sits inside a
  landmark; the fallback shell in `functions/s/[id].js` matches. At ≤ 480px
  the eyebrow reserves two lines (`min-height: 36px`), because JavaScript
  lengthens it once the mode is known.
- `.layout`: `200px | 1fr`, gap 40px. `.sidenav`: sticky at
  `--topbar-h + 24px`, 1px `--line` left rail, 13px `--muted` links each led
  by a CSS counter (`01`…, hidden from assistive tech with `content: … / ""`).
  The section in view gets `aria-current="location"` and shows a 2px lime rail
  and bold ink.
- **Section marker rule (`viewer.js`).** The section in view is the last block
  whose top has passed the top bar's bottom + 100px; at the page end, when
  there is no further scroll, it is the last block on screen. Both navigations
  are marked from that one rule, updated on scroll and resize, coalesced to at
  most one measurement per frame; a section-link jump marks its destination
  immediately.
- `.viewer-state`: the empty and failure panel of `/view.html` and `/s/<id>`.
  A `--r-card` box (`--r-card` 16px) edged in `--line-control`, 24px padding
  (20px 16px ≤ 720px), max 72ch. Content: a Label kicker ("SNAPSHOT VIEWER"),
  a 26px/29px title (24px/29px ≤ 720px), a 15px/20px `--muted` message, and a
  row of actions — a primary pill plus text links, stacked at ≤ 720px — whose
  text links keep a 44px target (24px at ≤ 720px). Cases: no record loaded,
  unknown schema, value not a JSON object, unreadable embedded JSON (adds
  "Recover a publication"), failed sample fetch ("Retry the sample" + "Open
  your JSON"). A failure renders no record content and leaves the eyebrow as
  the static shell text.
- `.section-jump`: shown only ≤ 1000px, where it replaces the sidenav. A
  native `<details>`, sticky at `--topbar-h + 8px`, 1px `--line-control` edge,
  `--r-field` radius, `--bg` fill. Its summary reads "Jump to a section" with
  the count of rendered sections right-aligned; marker and label stay left.
  Open, it shows a two-column grid of numbered links (11px tabular counters,
  44px rows, `--line` rules, `--r-field` bottom corners) laid over the record,
  so opening never shifts the page. It closes on Escape (focus returns to the
  summary), on a pointer press outside, when focus leaves it, and when the
  viewport grows past 1000px. Its current
  section is marked like the sidenav: ink, bold, lime counter.
- **Section links** (sidenav and jump menu) jump in code, instantly, move focus
  to the section heading (`tabindex="-1"`, no ring: it is a destination) and
  record the outgoing scroll position before pushing the URL hash, so Back
  returns to where the reader was and Forward to the section; activating the
  section already in the URL adds no history entry. A `#section` in the URL is
  applied again after the record renders and focuses that heading; a malformed
  hash matches nothing and cannot break rendering.
- `.block`: `24px 0 36px`, top `--line`, `h2` at Block size led by the same
  counter, so sidenav and blocks share numbers.
- **Summary = the record** (§6.9): the viewer renders the same `.record`
  component as the landing hero.
- `.specs`: `minmax(8rem,14rem) | 1fr`, 13px, row rules, tabular; `dt` uses the
  Label style (11px/700 uppercase), the same as the Summary and the server
  summary: one label style per page. Markup is `dl.specs > div > dt + dd`; at
  ≤ 480px each pair stacks the label over the value.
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
the hero adds a `Real machine` pill), host name,
meta line (`captured_at · schema · collector`), spec rows (OS, Kernel, CPU,
Memory, GPU), three big tabular counts (Packages, Configs, Redactions). The
landing hero adds the folder as a hairline tree (six real file names, each
artifact's short SHA-256 from that folder's `ARTIFACTS.sha256` and its scope;
`snapshot.json` is the only `Publishable` row, in lime, without an arrow
because it is not a link) and a provenance caption: "A real machine, captured
2026-11-10." (the hero's "A real snapshot ↗" link opens it). The
hero is the owner's own capture (`plazir27`, 2026-11-10), written into the
static HTML; the JSON itself is not in the repository, it lives at that
address. Every hero value must equal what `viewer.js` renders for that
published snapshot. The synthetic fixture keeps its `Synthetic sample` pill
wherever it is still shown (`?demo=1`, the five tools, "Load sample").

### 6.10 Publish panel and workbench
- `.publish`: `--r-card`, 1px `--line-control`, 30px padding (20/16 ≤ 720px).
  Eyebrow, Panel `h2`, 13px muted intro (64ch), then report, notices,
  `.check`, primary button, `.status`, result. The synthetic sample says it is
  a JSON-only preview and that publishing is disabled for it; a JSON-only
  preview's review checkbox names the JSON and the scan, not a REPORT.md.
  The outcome paragraph is `.publish-status`: focusable (`tabindex="-1"`), a
  bordered `--r-field` notice once it has text, and the focus destination
  after a successful publication, an uncertain outcome, a publication
  conflict (409) and a failure to prepare the publication. After a retryable
  rejection (400, 413, 415) the button is enabled again and keeps focus.
  The panel `h2` is `#publish-review` (`tabindex="-1"`, a destination). After
  a successful publication the `.recovery-card` stays open, so the receipt
  download is in view when the status says to save the link and token.
- `.published-notice` (`landing.css`): after a reload in the tab that
  published, the first child of `main` is a compact `--ok`-edged `--r-card`
  notice, "Published from this tab", one hairline-separated entry per
  publication: the link as a `.command-line` with `Copy link`, a `.fine` line
  with the expiry (and *Kept in your account* + the account page link when it
  was), `Copy delete token` while the token is still in this tab, and the
  recovery page link; then `Dismiss`, which moves focus to `#share`. It reads
  only `sessionStorage` (`xsnapshot:publications`: id, path, expiry, owner,
  publication time; never the token) and shows an entry only while its
  `xsnapshot:delete:<id>` token is still there, so a deletion confirmed in
  this tab removes it.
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
  note stay unframed. A local file that fails to parse (GGUF, llama-bench,
  frame-time CSV, snapshot comparison) is a field correction, not a readout:
  it shows a `.field-error` ("Check:" prefix, `--danger`) and marks its input
  `aria-invalid` with `aria-describedby` pointing at the message while it is
  invalid, and the frame is dropped (`.benchmark-result:has(> .field-error:only-child)`
  loses padding, edge and the "Readout" label; a `.comparison-summary` without
  `.tool-facts` is already unframed). `.tool-facts`: Label `dt` over `dd` on a top
  hairline. `.tool-note` (assumptions and sources): 12px `--muted`, prefixed
  "Note ·", always visible.
  The GGUF and llama-bench inspectors show a short placeholder sentence before
  a file is chosen, like the Gaming and Changes tools; their result box is
  framed and labelled "Readout" only when it holds a result
  (`.gguf-result:has(> .tool-facts)`, `.model-benchmark-result:has(>
  .tool-facts)`).
- Model memory rows: an SVG bar (attributes only, no inline styles) scaled to
  the largest total; the part within the budget in `--text`, any excess in
  `--danger`, a 1px `--text-strong` budget mark; over-budget captions are led
  by a × and the bar's label says "over the memory budget". Frame bins stay
  6px progress bars with a lime value. Numbered checklists (`.workbench ol`)
  use muted `01` counters on hairline rows. Fields that hold long choices
  (file inputs, the comparison direction) span the whole inputs row; the GGUF
  picker uses the same `.tool-field` wrapper, so its control is 44px high.

### 6.10b Recovery page (`/recover.html`, `base.css`)
Two columns ≤ 900px stacked: eyebrow + `h1` + lede left; a `--r-card` panel
right with `.recovery-rules` (Label `dt` rows: *Local first*, *A key*), the
receipt picker pill + `Clear receipt`, help and status. A loaded receipt is a
`--warn`-edged `.recovery-loaded` card: prepared link as a `.command-line`,
actions, then `.recovery-delete` with a danger button. ≤ 480px
`.recovery-controls .button` (the receipt picker) takes the full row, so
`Clear receipt` wraps onto its own row beneath it.

### 6.10c Account (`/account`, `account.css`) and the signed-in states
An optional account keeps a list; it never gates publishing. Every lifetime
and limit on these surfaces comes from `public/assets/account-state.js`
(30 days without an account, 180 days kept, 10 kept), and `/api/me` is the
only source of who is signed in. The label and every listed field are text
nodes; nothing from the server is parsed as markup.

**The page.** `account.html` loads `tokens → base → account` and
`account.js`; it is `noindex` and `no-store` (`_headers`, like `/recover`).
It reuses the recovery page's composition: eyebrow + `h1` + lede left, a
`--r-card` panel right, stacked ≤ 900px. Above the grid sit one
`role="status"` banner (`[data-account-notice]`, rendered empty and
collapsed, focusable with `tabindex="-1"`) and an alert slot for failures (a
freshly inserted `role="alert"` banner, as in §6.5).
- *Signed out:* `.account-rules` (the `.recovery-rules` Label rows: 180 days,
  10 kept, 30 days, Stored) and one ghost pill per enabled provider, in
  provider order, each going to `/auth/<provider>?return=/account`. With no
  provider the panel says in a neutral banner that sign-in is not available
  here yet and that publishing still works.
- *Signed in:* `.account-who` ("Signed in as" kicker, the label in bold,
  provider, `Sign out` ghost pill). Below the grid, full width:
  `.account-snapshots` with a focusable `h2`, the places-used line (when all
  places are used it names the snapshot the next publication replaces) and
  `.account-list`: numbered hairline rows (muted `01` counters hidden from
  assistive tech), host as `h3`, `.account-facts` Label/value rows (Captured,
  Published, Expires, stacked ≤ 480px), the link as a `.command-line` with
  `Copy link`, and `Delete…`. Then `.account-danger`, a `--danger`-edged card
  for deleting the account.
- *Username:* while none is set, a first-run card (`.account-first-run`, a
  `--line-control` `--r-card` box) sits above the grid, before everything
  else: `h2` "Choose your username", the one sentence that anyone who knows
  the name can open the snapshots kept here, a Label + text field prefilled
  from a valid provider handle, a fine line with the address it gives
  (`<host>/<name>/latest`), the `Claim username` pill, and `Skip for now`.
  Skipped (remembered in that browser), the same form moves below the grid as
  a hairline `.account-username` section above the list. Set, that section
  shows the name in bold and an `.account-addresses` Label/value list (Root,
  Latest, Last known good), each address as a `.command-line` with
  `Copy address` and a muted line saying what it shows now, including
  "(latest)" when nothing is chosen; then `Change…` (ghost) and `Remove…`
  (danger) opening `.account-confirm` boxes. An invalid, reserved or taken
  name marks the field `aria-invalid` with a `.field-error`. With a username
  each list row adds its dated address (`.command-line`, above the `/s/`
  link, only on the row that date serves) and two toggle pills,
  `Mark as last known good` and `Show at <host>/<name>/` (`aria-pressed`,
  accent edge when pressed); a pressed row says where it is served and that
  it is not rotated out but still expires on its date.
- *Confirmation:* `Delete…` and `Delete account…` open an inline
  `.account-confirm` (top hairline) that says what is removed, with a danger
  pill (`.account-danger-button`, the `.delete button` colours) and `Cancel`.
  Opening focuses the danger pill; `Cancel` or Escape closes it and returns
  focus to the opener.
- *Focus after actions:* a deleted snapshot → the list heading; sign-out and
  account deletion → the notice; any failure → its status line (row or
  confirm) or the alert. `?auth=unavailable|failed|denied` shows a notice
  (`--warn` edge for failed and denied) and is removed from the address bar
  with `history.replaceState`.

**Publish panel, signed-in states (§6.10).** A
`.publish-destination` block sits between the review checkbox(es) and the
publish button, led by a "Where it goes" kicker. Unknown or signed out: one
muted sentence (the link lasts 30 days); with providers enabled it adds the
180-day alternative, a `Sign in ↗` text link that opens `/account` in a new
tab, a `I signed in, check again` ghost pill and a fine line saying the
review stays loaded. The panel checks `/api/me` again when the tab regains
focus or becomes visible, and re-renders only this block: the record, the
review checkbox and the receipt are untouched. Signed in: a radiogroup of two
`.check` rows, *Keep it in your account* (default; names the oldest snapshot
without an address pointer it will replace when the list is full, and with a
username says it will also be at `<host>/<name>/latest`) and *Publish without
the account*.
Only a publication kept in the account is sent with the session
(`credentials: "same-origin"`); every other one keeps `credentials: "omit"`.

**Result card.** Kept in an account with a username, it opens with a
"Your address" row: `<host>/<name>/latest` as a `.command-line` with
`Copy address` and a muted line that it moves on with the next publication;
then the unlisted link rows. After the link rows: an `Expires` Label row with
the date (UTC) and its lifetime. Kept in the account: a line linking to the account
page and, when the response carries `rotated_id`, the snapshot that was
deleted to make room. Asked to keep but answered `owner: false`: a line that
says it was not kept.

**Shared page.** With `data-expires` on `#xsnapshot-app` the eyebrow ends
`· expires YYYY-MM-DD` and the delete panel states the date. When `/api/me`
lists this snapshot, the delete panel hides the token field, says why, and
deletes with the session; a refused session puts the token field back. The
server names the stored id and the address asked for on the app root
(`data-share-id`, `data-share-path`). At a username address the pill and
eyebrow say "Public address", and an `.address-note` above the record gives
that address with `Copy address` and the fixed `/s/<id>` link; the no-JS
summary links that address's `.md` sheet.

### 6.11 Chrome
- `.topbar`: sticky, `--topbar-h` 53px, `rgba(0,0,0,.72)` + `blur(12px)`,
  bottom `--line`. Nav links 13px/500 `--muted-raised`, 24px min with a
  transparent 44px overlay.
- `.skip`: fixed pill, appears below the bar on focus.
- `.site-footer`: top `--line`, `30px 0 40px`, 12px muted; wordmark, one line
  — "Paste one link instead of auditing your PC again." — footer nav (`--text`
  links, including `Account`), schema line: "Schema `xsnapshot/v1` · No account
  needed · No external fonts or analytics".

### 6.12 Drop zone (`landing.css`)
1px **dashed** `--line-control`, `--r-card`, `--fill`, 40px padding (24/20
≤ 720px), left-aligned. It opens with `.drop-path` (the folder the collector
writes, in the record's file-tree type), then the title, help, two pills
(folder, JSON) and the sample as a quieter `.quiet` text button with its
"synthetic" note. Dragging (`.hot`) → lime edge + `--accent-wash`;
`:focus-within` → brighter edge only. After a successful import
`.drop-status` shows a ✓ line with an `--ok` edge (polite `role=status`) and
focus moves to the rendered record's first heading; the line ends with one
text link, "Go to the publish review ↓", that scrolls to the panel and focuses
`#publish-review`. Failures do neither: the rejection alert in the stage is
scrolled into view (`block: "nearest"`) without taking focus. A folder with
no files is a rejection like any other; a cancelled dialog changes nothing.

### 6.13 Status pages (`public/404.html`, `status.css`)
One designed, script-free document for a request outcome: the top bar, then
`.status-page` (`80px` block padding, `56px` ≤ 720px, `44px` ≤ 480px) with an
eyebrow ("HTTP 404 · Not found" or "HTTP 503 · Temporary interruption"), an
`h1` at Display L capped to 16ch with the one italic accent phrase, a 46ch
lede, `.status-facts` (13px/20px `--muted`, 60ch, one `--line` top rule) and
`.status-actions` (a primary pill plus a ghost pill, 12px gap, stacked at
≤ 720px). The footer is the site footer. The 404 document is served for
unknown paths and for a missing share; the 503 document is served by
`functions/_lib/status-page.js` when storage cannot be read. Neither contains
request-derived text, and neither loads a script.

### 6.14 Social card, touch icon and favicon (`scripts/`)
`public/og.png` (1200×630) and `public/apple-touch-icon.png` (180×180) are
generated, not hand-drawn: `node scripts/og-generate.mjs` renders
`scripts/og-card.html` + `scripts/og-card.css` and `scripts/og-touch-icon.svg`
in Playwright Chromium through a throwaway loopback server rooted at
`public/`, so `tokens.css` and the fonts load from their real `/assets/…`
URLs. The card is built to survive chat-preview sizes: wordmark, eyebrow ("One
link to your PC’s record"), `h1` — the landing headline, "Your machine
changes. *Your snapshot doesn’t.*" — a two-line lede ("One command. / One link
to paste."), the domain, and a compact record (host name, the
three counts, three file rows), with nothing under 22 source pixels. Host, date
and counts are read from `public/fixtures/sample-snapshot.json`.
The icon is the lime crop marks and block cursor on black. The generator needs
Playwright's Chromium (`npx playwright install chromium`) and fails unless the
bold and italic faces loaded and no request failed. `index.html` declares
`og:image` 1200×630 with alt text,
`twitter:card=summary_large_image`, the canonical URL and the 180×180
`apple-touch-icon`.
The same run writes `public/favicon.ico` (32×32, a PNG in an ICO container)
from `public/favicon.svg`; the SVG stays the primary icon link.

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
needed); one target exception: a native 20×20 checkbox whose `.check` label is
the ≥ 44px click target (§6.2); one `h1` per page and ordered headings;
forced-colours usable
(`ButtonText` edges, `Highlight` focus and selected tab, `CanvasText` signal
squares); no horizontal scroll at 320px; colour never the only signal.

---

## 10. Do / Don't

**Do**
- Render the product's own artifact; derive every number from the record it shows.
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
