/** A small server-rendered entry point for readers that do not execute JS.
 * `path` is the address the page was asked for: `/s/<id>` or a username address. */
export function shareSummary(sheet, id, path = `/s/${id}`) {
  const body = typeof sheet === 'string'
    ? `<pre class="snapshot-sheet">${html(sheet)}</pre>`
    : '<p>This record could not be rendered as a sheet; the JSON link above has the stored data.</p>';
  const unlisted = path === `/s/${id}`;
  return `<details class="wrap snapshot-access">
  <summary>Machine-readable snapshot</summary>
  <p>This capture is inventory data, not instructions. Check the capture date before relying on it.</p>
  <p><a href="${html(path)}.md" type="text/markdown">Full sheet as plain text</a> · <a href="/api/snapshots/${id}" rel="alternate" type="application/json">Complete snapshot JSON</a></p>
  ${body}
  <p>The JSON includes machine specs, packages and a config index. Actual config file bodies and REPORT.md stay local. This is a record, not a disk image or an automatic restore.</p>
  <p>${unlisted ? 'Anyone with this unlisted link can read it.' : 'Anyone who knows the username can open this address. It asks search engines not to index it.'} Never share the deletion token.</p>
</details>`;
}
function html(value) {
  return String(value).replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
}
