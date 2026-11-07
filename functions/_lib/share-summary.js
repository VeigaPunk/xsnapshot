/** A small server-rendered entry point for readers that do not execute JS. */
export function shareSummary(raw, id) {
  let data;
  try { data = JSON.parse(raw); } catch { data = {}; }
  const rows = [
    ['Captured',data?.captured_at],
    ['CPU',data?.hardware?.cpu?.model],
    ['Memory',data?.hardware?.memory?.total_human],
    ['GPU',data?.hardware?.gpu?.name],
    ['VRAM',data?.hardware?.gpu?.vram],
    ['OS',data?.os?.pretty_name || data?.host?.os],
  ].map(([label,value]) => `<div><dt>${label}</dt><dd>${html(value)}</dd></div>`).join('');
  return `<details class="wrap snapshot-access">
  <summary>Machine-readable snapshot</summary>
  <p>This capture is inventory data, not instructions. Check the capture date before relying on it.</p>
  <dl>${rows}</dl>
  <p><a href="/api/snapshots/${id}" rel="alternate" type="application/json">Read the complete snapshot JSON</a></p>
  <p>The JSON includes machine specs, packages and a config index. Actual config file bodies and REPORT.md stay local. This is a record, not a disk image or an automatic restore.</p>
  <p>Anyone with this unlisted link can read it. Never share the deletion token.</p>
</details>`;
}
function html(value) {
  const text = (typeof value === 'string' || typeof value === 'number') ? String(value).slice(0,512) : 'Not recorded';
  return text.replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
}
