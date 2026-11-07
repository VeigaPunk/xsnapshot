# Responsive inventory verification

Config footprint, config index, artifact and command tables share one local
renderer. At widths up to 600 CSS pixels, each row becomes a labeled record
instead of squeezing five columns into a phone width. Wider layouts remain
tables. Long paths, commands, timestamps and full recorded SHA-256 values wrap
within the record; hashes are no longer shown as unlabeled 12-character prefixes.

## Semantics and navigation

The renderer retains native table, caption, header, row and cell elements.
Column and first-column row headers have explicit scope and stable IDs. Each
cell names its applicable headers. Explicit roles preserve table semantics when
CSS changes the mobile layout. The column heading row is visually clipped on
phones, not removed with display:none. Repeated visible cell labels are hidden
from assistive technologies to avoid duplicate announcements.

Filters have visible labels and search every displayed column across the whole
provided inventory, including full hashes. A persistent polite status reports
the range, match count and page. Rendering is bounded at 50 records per page.
First/previous/next/last controls reach every matching record, including those
beyond the previous 300-row display cutoff. Filtering returns to page one and
retains input focus. Page navigation focuses the first new record.

Filtering and pagination do not edit the snapshot, execute commands, fetch
additional data, upload files or persist query text.

## Verification scope

DOM tests cover bounds, table relationships, inert captured text, unique IDs,
empty/filter states, focus, page changes and complete access past row 300.
Chromium tests at desktop, 390 px and 320 px check accessible table names and
headers, actual stacked layout and cell widths, long paths, full-hash search,
keyboard navigation, no overflow, no writes and responsive screenshots.
The complete existing privacy, API, import, deletion and native-tool suites
remain required.

These checks do not constitute a complete WCAG audit or confirm every screen
reader/browser combination. Real screen-reader testing remains a release check.

## Primary design guidance

Reviewed 2026-11-07:
- USWDS responsive stacked tables:
  https://designsystem.digital.gov/components/table/#responsive-stacked-table
- W3C WAI table header and caption guidance:
  https://www.w3.org/WAI/tutorials/tables/two-headers/

The implementation is repository-native CSS and JavaScript. No external
stylesheet, framework, runtime dependency or remote asset is added.
