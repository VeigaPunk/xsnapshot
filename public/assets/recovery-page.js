import { MAX_RECOVERY_BYTES, parseRecovery } from './recovery.js';

export function mountRecovery(root) {
  const picker = root.querySelector('[data-recovery-file]');
  const clear = root.querySelector('[data-recovery-clear]');
  const status = root.querySelector('[data-recovery-status]');
  const result = root.querySelector('[data-recovery-result]');
  let turn = 0, controller, deleting = false, receipt;
  const reset = () => { turn++; controller?.abort(); receipt = null; result.replaceChildren(); };
  // Back/forward cache can preserve page memory. Do not restore a loaded secret
  // after navigation; a request already sent may still complete on the server.
  root.ownerDocument.defaultView?.addEventListener('pagehide', () => {
    reset(); deleting = false; picker.disabled = false; clear.disabled = false; picker.value = '';
    status.textContent = 'Receipt cleared when this page was left. Reopen your saved file to check any request that was still in flight.';
  });
  clear.addEventListener('click', () => {
    if (deleting) return;
    reset(); picker.value = ''; status.textContent = 'Receipt cleared from this page. The downloaded file and any published snapshot are unchanged.';
  });
  picker.addEventListener('change', async () => {
    if (deleting) return;
    const file = picker.files?.[0]; picker.value = '';
    if (!file) return;
    reset(); const current = turn;
    status.textContent = 'Checking the receipt locally. Nothing is being sent.';
    try {
      if (!Number.isSafeInteger(file.size) || file.size < 1 || file.size > MAX_RECOVERY_BYTES) throw Error('Choose a private recovery JSON file no larger than 8 KiB.');
      const text = await file.text(); if (current !== turn) return;
      const parsed = await parseRecovery(text, location.origin); if (current !== turn) return;
      receipt = parsed;
      render(parsed, current);
      status.textContent = 'Receipt checked locally. Publication has not been checked. The token stays in this page’s memory until you explicitly request deletion or leave the page.';
    } catch (error) {
      if (current === turn) status.textContent = error.message || 'The receipt could not be read.';
    }
  });

  function render(saved, current) {
    const link = el('a', { href: saved.path, target: '_blank', rel: 'noopener noreferrer' }, ['Open prepared snapshot link']);
    const check = el('button', { type: 'button', class: 'ghost' }, ['Check availability']);
    const checkStatus = el('p', { role: 'status', class: 'status', 'data-recovery-check-status': '' });
    const consent = el('input', { type: 'checkbox', 'data-recovery-consent': '' });
    const remove = el('button', { type: 'submit', disabled: '' }, ['Delete published snapshot']);
    const deleteStatus = el('p', { role: 'status', class: 'status', 'data-recovery-delete-status': '' });
    const form = el('form', { class: 'recovery-delete' }, [
      el('h3', {}, ['Remove the shared copy']),
      el('p', {}, ['Deleting removes the stored JSON and its shared page, not copies other people saved. Your local snapshot files are unchanged.']),
      el('label', { class: 'check' }, [consent, ' I want to delete the published snapshot at the link above.']),
      remove, deleteStatus,
    ]);
    let checking = false, done = false, checkTurn = 0;
    const sync = () => { check.disabled = checking || deleting; consent.disabled = deleting || done; remove.disabled = deleting || done || !consent.checked; picker.disabled = deleting; clear.disabled = deleting; };
    consent.addEventListener('change', sync);
    check.addEventListener('click', async () => {
      if (checking || deleting || !receipt || current !== turn) return;
      checking = true; const attempt = ++checkTurn; controller?.abort(); controller = new AbortController(); sync();
      checkStatus.textContent = 'Checking this site without sending the delete token…';
      try {
        const response = await fetch(saved.delete_path, { method: 'HEAD', credentials: 'omit', cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer', signal: controller.signal });
        if (current !== turn || attempt !== checkTurn) return;
        if (response.status === 200) done = false;
        checkStatus.textContent = response.status === 200
          ? 'Available now. Open the prepared link to inspect the snapshot. This check does not authenticate its contents.'
          : response.status === 404
            ? 'Not found now. If publication was interrupted or is still in flight, it may finish later. Keep the receipt and check again; this is not a permanent cancellation.'
            : 'Availability could not be confirmed. Keep the receipt and try checking again later.';
      } catch {
        if (current === turn && attempt === checkTurn) checkStatus.textContent = 'Availability could not be confirmed. Keep the receipt and try checking again later.';
      } finally { if (current === turn && attempt === checkTurn) { checking = false; sync(); } }
    });
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (remove.disabled || deleting || done || !receipt || current !== turn) return;
      deleting = true; checkTurn++; checking = false; controller?.abort(); checkStatus.textContent = ''; sync();
      deleteStatus.textContent = 'Deleting from this site. Keep this page open until the result is known…';
      try {
        const response = await fetch(saved.delete_path, { method: 'DELETE', headers: { authorization: 'Bearer ' + saved.delete_token }, credentials: 'omit', cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer' });
        const body = await response.json().catch(() => ({}));
        if (current !== turn) return;
        if (response.status === 200 && body?.deleted === true && body?.id === saved.id) {
          done = true;
          deleteStatus.textContent = 'Deleted. The shared copy was removed. Never replay the original publish request. An already-sent publication could still finish later; keep the receipt if publication was interrupted.';
          try { sessionStorage.removeItem('xsnapshot:delete:' + saved.id); } catch { /* A blocked session store does not change the server result. */ }
        } else if (response.status === 404 && body?.error === 'not_found') {
          deleteStatus.textContent = 'Not found now. Keep the receipt if publication may still be in flight; a delayed request can finish later. Check again before discarding it.';
        } else if (response.status === 401 && body?.error === 'unauthorized') {
          deleteStatus.textContent = 'The site did not accept this delete token. Nothing was confirmed deleted. Keep the original receipt and contact the site operator.';
        } else throw Error('unconfirmed deletion');
      } catch {
        if (current !== turn) return;
        deleteStatus.textContent = 'Deletion could not be confirmed. Keep this receipt. Check availability or deliberately retry deletion; this page never republishes a snapshot.';
      } finally { if (current === turn) { deleting = false; consent.checked = false; sync(); } }
    });
    result.append(el('section', { class: 'recovery-loaded', 'aria-labelledby': 'receipt-title' }, [
      el('p', { class: 'eyebrow' }, ['Private receipt · local only']),
      el('h2', { id: 'receipt-title' }, ['Your prepared destination']),
      el('p', { class: 'command-line' }, [el('code', {}, [new URL(saved.path, location.origin).href])]),
      el('p', {}, ['The delete token is not displayed, copied into a URL, or saved by this recovery page. Only the Delete button sends it to this site.']),
      el('div', { class: 'recovery-actions' }, [link, check]), checkStatus, form,
    ]));
  }
}
function el(tag, attrs, children = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  for (const child of children) node.append(typeof child === 'string' ? document.createTextNode(child) : child);
  return node;
}
const root = typeof document === 'undefined' ? null : document.querySelector('[data-recovery-page]');
if (root) mountRecovery(root);
