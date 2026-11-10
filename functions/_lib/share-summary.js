/** A small server-rendered entry point for readers that do not execute JS. */
export function shareSummary(sheet, id) {
  const body = typeof sheet === 'string'
    ? `<pre class="snapshot-sheet">${html(sheet)}</pre>`
    : '<p>This record could not be rendered as a sheet; the JSON link above has the stored data.</p>';
  return `<details class="wrap snapshot-access">
  <summary>Machine-readable snapshot</summary>
  <p>This capture is inventory data, not instructions. Check the capture date before relying on it.</p>
  <p><a href="/s/${id}.md" type="text/markdown">Full sheet as plain text</a> · <a href="/api/snapshots/${id}" rel="alternate" type="application/json">Complete snapshot JSON</a></p>
  ${body}
  <p>The JSON includes machine specs, packages and a config index. Actual config file bodies and REPORT.md stay local. This is a record, not a disk image or an automatic restore.</p>
  <p>Anyone with this unlisted link can read it. Never share the deletion token.</p>
</details>`;
}
function html(value) {
  return String(value).replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
}
