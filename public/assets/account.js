import {
  ANONYMOUS_DAYS, HISTORY_LIMIT, OWNED_DAYS,
  announceAccountChange, fetchMe, oldestSnapshot, providerName,
} from './account-state.js';

const AUTH_NOTICES = {
  unavailable: 'That sign-in option is not available on this site.',
  failed: 'Sign-in did not complete. You are not signed in. Try again.',
  denied: 'Sign-in was cancelled at the provider. You are not signed in.',
};
const LOAD_FAILED = 'Your account could not be loaded. Nothing was changed. Try again in a moment.';
const DELETE_UNCONFIRMED = 'The deletion could not be confirmed. The snapshot is still listed. Try again, or reload this page to check.';
const DELETE_REFUSED = 'Your session did not allow this. Nothing was deleted. Sign in again, or use the snapshot’s delete token on its page.';
const ERASE_UNCONFIRMED = 'The account could not be confirmed deleted. Reload this page to see what is still listed.';
const REQUEST = { cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer', credentials: 'same-origin' };
/** A snapshot deleted here must not keep its delete token, or the home page would still offer its link after a reload. */
function forgetToken(id) {
  try { sessionStorage.removeItem('xsnapshot:delete:' + id); } catch { /* storage unavailable */ }
}

export function mountAccount(root) {
  const view = root.querySelector('[data-account-view]');
  const notice = root.querySelector('[data-account-notice]');
  const alertSlot = root.querySelector('[data-account-alert]');
  const copyStatus = el('p', { class: 'visually-hidden', role: 'status', 'data-account-copy-status': '' });
  root.append(copyStatus);
  // The list and the danger card span the page, below the two-column grid.
  const sections = el('div', { class: 'account-sections' });
  root.querySelector('.account-grid').after(sections);
  let state = null, turn = 0, loading = false, known = null;

  // Other tabs learn about a change of the signed-in state, not about a render.
  const note = signedIn => {
    if (signedIn === known) return;
    const was = known;
    known = signedIn;
    if (signedIn || was === true) announceAccountChange();
  };

  const clearNotice = () => { notice.textContent = ''; notice.classList.remove('account-notice-warn'); };
  const setNotice = (text, warn = false) => {
    alertSlot.replaceChildren();
    notice.textContent = text;
    notice.classList.toggle('account-notice-warn', warn);
  };
  const setAlert = text => {
    clearNotice();
    const alert = el('p', { class: 'banner', role: 'alert', tabindex: '-1' }, [text]);
    alertSlot.replaceChildren(alert);
    return alert;
  };
  const checking = () => el('p', { class: 'status', role: 'status' }, ['Checking whether you are signed in…']);

  // The sign-in outcome is read once, then removed from the address bar so a
  // reload or a shared URL cannot replay it.
  const params = new URLSearchParams(location.search);
  const outcome = params.get('auth');
  if (outcome !== null) {
    const message = Object.hasOwn(AUTH_NOTICES, outcome) ? AUTH_NOTICES[outcome] : '';
    if (message) setNotice(message, outcome !== 'unavailable');
    params.delete('auth');
    const search = params.toString();
    history.replaceState(history.state, '', location.pathname + (search ? '?' + search : '') + location.hash);
  }

  async function load() {
    if (loading) return;
    loading = true;
    const current = ++turn;
    alertSlot.replaceChildren();
    sections.replaceChildren();
    view.replaceChildren(checking());
    const next = await fetchMe();
    if (current !== turn) return;
    loading = false;
    state = next;
    if (!next) { renderFailure(); return; }
    note(next.signedIn);
    if (next.signedIn) renderSignedIn(next);
    else renderSignedOut(next.providers);
  }

  function renderFailure() {
    setAlert(LOAD_FAILED);
    const retry = el('button', { type: 'button', class: 'ghost', 'data-account-retry': '' }, ['Try again']);
    retry.addEventListener('click', () => { if (loading) return; clearNotice(); load(); });
    view.replaceChildren(retry);
  }

  function renderSignedOut(providers) {
    const rules = el('dl', { class: 'account-rules' }, [
      rule(`${OWNED_DAYS} days`, `Each snapshot you publish while signed in stays up for ${OWNED_DAYS} days from the day you publish it.`),
      rule(`${HISTORY_LIMIT} kept`, `Your last ${HISTORY_LIMIT} are listed here. Publishing an eleventh deletes the oldest.`),
      rule(`${ANONYMOUS_DAYS} days`, `Without an account a link lasts ${ANONYMOUS_DAYS} days. Publishing never needs an account.`),
      rule('Stored', 'Your list of snapshots and a key derived from the sign-in account. The server keeps no e-mail address or name; the name shown here lives only in your session cookie.'),
    ]);
    const nodes = [rules];
    if (providers.length) {
      nodes.push(el('h2', { class: 'account-signin-title' }, ['Sign in']));
      nodes.push(el('div', { class: 'account-providers' }, providers.map(provider => el('a', {
        class: 'button ghost', href: `/auth/${provider}?return=/account`, 'data-provider': provider,
      }, [`Continue with ${providerName(provider)}`]))));
    } else {
      nodes.push(el('p', { class: 'banner' }, [`Sign-in is not available on this site yet. You can still publish without an account; the link lasts ${ANONYMOUS_DAYS} days.`]));
      nodes.push(el('a', { class: 'text-link', href: '/#share' }, ['Open a snapshot']));
    }
    sections.replaceChildren();
    view.replaceChildren(...nodes);
  }

  function renderSignedIn(next) {
    const name = providerName(next.provider);
    const signOut = el('button', { type: 'button', class: 'ghost', 'data-account-signout': '' }, ['Sign out']);
    const who = el('div', { class: 'account-who' }, [
      el('div', { class: 'account-who-id' }, [
        el('p', { class: 'kicker' }, ['Signed in as']),
        el('p', { class: 'account-label' }, [
          el('strong', {}, [next.label || `${name} account`]),
          ` · ${name}`,
        ]),
      ]),
      signOut,
    ]);

    const title = el('h2', { id: 'account-list-title', tabindex: '-1' }, ['Your snapshots']);
    const usage = el('p', { class: 'account-usage', 'data-account-usage': '' });
    const list = el('ol', { class: 'account-list' });
    const empty = el('div', { class: 'account-empty' });
    const snapshots = el('section', { class: 'account-snapshots', 'aria-labelledby': 'account-list-title' }, [title, usage, list, empty]);

    const eraseTitle = el('h2', { id: 'account-delete-title' }, ['Delete your account']);
    const eraseOpen = el('button', { type: 'button', class: 'account-danger-button', 'data-account-erase-open': '', 'aria-expanded': 'false', 'aria-controls': 'account-erase-confirm' }, ['Delete account…']);
    const eraseConfirm = el('button', { type: 'button', class: 'account-danger-button', 'data-account-erase-confirm': '' }, ['Delete account']);
    const eraseCancel = el('button', { type: 'button', class: 'ghost', 'data-account-erase-cancel': '' }, ['Cancel']);
    const eraseStatus = el('p', { class: 'status', role: 'status', tabindex: '-1' });
    const eraseText = el('p');
    const eraseBox = el('div', { class: 'account-confirm', hidden: '', id: 'account-erase-confirm' }, [
      eraseText,
      el('div', { class: 'account-confirm-actions' }, [eraseConfirm, eraseCancel]),
      eraseStatus,
    ]);
    const danger = el('section', { class: 'account-danger', 'aria-labelledby': 'account-delete-title' }, [
      eraseTitle,
      el('p', {}, ['Removes every snapshot listed here and your list from this site, and signs you out.']),
      eraseOpen,
      eraseBox,
    ]);

    view.replaceChildren(who);
    sections.replaceChildren(snapshots, danger);

    const count = () => state.snapshots.length;
    const plural = n => (n === 1 ? 'snapshot' : 'snapshots');

    function updateUsage() {
      const n = count();
      usage.textContent = `${n} of ${state.limit} places used. Each stays up ${state.retentionDays} days from the day it was published.`;
      if (n >= state.limit) {
        const oldest = oldestSnapshot(state);
        usage.append(` All ${state.limit} are used: publishing another deletes the oldest, ${oldest.host || 'host not recorded'}, published ${oldest.publishedAt}.`);
      }
    }

    function renderList() {
      if (!count()) {
        list.replaceChildren();
        list.hidden = true;
        empty.replaceChildren(
          el('p', {}, ['Nothing is kept in your account yet. Open a snapshot, review it and publish it while signed in.']),
          el('a', { class: 'text-link', href: '/#share' }, ['Open a snapshot']),
        );
        return;
      }
      empty.replaceChildren();
      list.hidden = false;
      list.replaceChildren(...state.snapshots.map(entryRow));
    }

    function removeEntry(item) {
      const row = list.querySelector(`[data-account-entry="${item.id}"]`);
      row?.remove();
      forgetToken(item.id);
      state.snapshots = state.snapshots.filter(entry => entry.id !== item.id);
      updateUsage();
      if (!count()) renderList();
      setNotice(`Deleted ${item.host || 'Host not recorded'}. Its link no longer works.`);
      title.focus();
    }

    function entryRow(item) {
      const host = item.host || 'Host not recorded';
      const confirmId = `account-confirm-${item.id}`;
      const openButton = el('button', { type: 'button', class: 'account-danger-button', 'data-account-delete-open': '', 'aria-expanded': 'false', 'aria-controls': confirmId }, ['Delete…']);
      const confirm = el('button', { type: 'button', class: 'account-danger-button', 'data-account-delete-confirm': '' }, ['Delete snapshot']);
      const cancel = el('button', { type: 'button', class: 'ghost', 'data-account-delete-cancel': '' }, ['Cancel']);
      const status = el('p', { class: 'status', role: 'status', tabindex: '-1' });
      const box = el('div', { class: 'account-confirm', hidden: '', id: confirmId }, [
        el('p', {}, [`Delete ${host}? Its link stops working for everyone who has it. Copies already saved elsewhere are not erased.`]),
        el('div', { class: 'account-confirm-actions' }, [confirm, cancel]),
        status,
      ]);
      const href = new URL(item.path, location.origin).href;
      const copy = el('button', { type: 'button', class: 'ghost', 'data-account-copy': '' }, ['Copy link']);
      let deleting = false;

      const show = open => {
        box.hidden = !open;
        openButton.setAttribute('aria-expanded', String(open));
        (open ? confirm : openButton).focus();
      };
      openButton.addEventListener('click', () => { if (deleting) return; clearNotice(); show(true); });
      cancel.addEventListener('click', () => { if (deleting) return; show(false); });
      box.addEventListener('keydown', event => {
        if (event.key !== 'Escape' || box.hidden || deleting) return;
        event.preventDefault();
        show(false);
      });
      copy.addEventListener('click', async () => {
        let copied = true;
        try { await navigator.clipboard.writeText(href); } catch { copied = false; }
        copy.textContent = copied ? 'Copied' : 'Copy failed';
        copyStatus.textContent = copied ? `Link copied: ${href}` : `The link could not be copied: ${href}`;
        setTimeout(() => { copy.textContent = 'Copy link'; }, 1200);
      });
      confirm.addEventListener('click', async () => {
        if (deleting) return;
        deleting = true;
        clearNotice();
        openButton.disabled = true; confirm.disabled = true; cancel.disabled = true;
        status.textContent = 'Deleting…';
        let deleted = false, message = DELETE_UNCONFIRMED;
        try {
          const response = await fetch(`/api/snapshots/${item.id}`, { ...REQUEST, method: 'DELETE', headers: { accept: 'application/json' } });
          const body = await response.json().catch(() => ({}));
          if (response.status === 200 && body?.deleted === true && body.id === item.id) deleted = true;
          else if (response.status === 401 || response.status === 403) message = DELETE_REFUSED;
        } catch { /* A lost response is not a confirmed deletion. */ }
        deleting = false;
        if (deleted) { removeEntry(item); return; }
        openButton.disabled = false; confirm.disabled = false; cancel.disabled = false;
        status.textContent = message;
        status.focus();
      });

      return el('li', { class: 'account-entry', 'data-account-entry': item.id }, [
        el('h3', {}, [host]),
        el('dl', { class: 'account-facts' }, [
          fact('Captured', item.snapshotId || 'not recorded'),
          fact('Published', item.publishedAt || 'not recorded'),
          fact('Expires', item.expiresAt || 'not recorded'),
        ]),
        el('p', { class: 'command-line' }, [el('a', { href: item.path }, [href]), copy]),
        openButton,
        box,
      ]);
    }

    updateUsage();
    renderList();

    let erasing = false;
    const eraseShow = open => {
      eraseBox.hidden = !open;
      eraseOpen.setAttribute('aria-expanded', String(open));
      (open ? eraseConfirm : eraseOpen).focus();
    };
    eraseOpen.addEventListener('click', () => {
      if (erasing) return;
      clearNotice();
      const n = count();
      eraseText.textContent = `This deletes ${n} ${plural(n)} from this site; their links stop working for everyone who has them. It also deletes your list and signs you out. Copies others saved and the snapshot folders on your computer are not affected. Signing in again later starts an empty account.`;
      eraseConfirm.textContent = `Delete account and ${n} ${plural(n)}`;
      eraseShow(true);
    });
    eraseCancel.addEventListener('click', () => { if (erasing) return; eraseShow(false); });
    eraseBox.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || eraseBox.hidden || erasing) return;
      event.preventDefault();
      eraseShow(false);
    });
    eraseConfirm.addEventListener('click', async () => {
      if (erasing) return;
      erasing = true;
      clearNotice();
      const n = count();
      eraseOpen.disabled = true; eraseConfirm.disabled = true; eraseCancel.disabled = true;
      eraseStatus.textContent = 'Deleting…';
      let removed = null;
      try {
        const response = await fetch('/api/me', { ...REQUEST, method: 'DELETE', headers: { accept: 'application/json' } });
        const body = await response.json().catch(() => ({}));
        if (response.status === 200 && body?.deleted === true) {
          removed = Number.isInteger(body.snapshots) ? body.snapshots : n;
        }
      } catch { /* A lost response is not a confirmed deletion. */ }
      erasing = false;
      if (removed !== null) {
        const providers = state.providers;
        for (const entry of state.snapshots) forgetToken(entry.id);
        state = { signedIn: false, providers };
        note(false);
        renderSignedOut(providers);
        setNotice(`Account deleted. ${removed} ${plural(removed)} removed from this site.`);
        notice.focus();
        return;
      }
      eraseOpen.disabled = false; eraseConfirm.disabled = false; eraseCancel.disabled = false;
      eraseStatus.textContent = ERASE_UNCONFIRMED;
      eraseStatus.focus();
    });

    let signingOut = false;
    signOut.addEventListener('click', async () => {
      if (signingOut) return;
      signingOut = true;
      clearNotice();
      signOut.disabled = true;
      let signedOut = false;
      try {
        const response = await fetch('/auth/logout', { ...REQUEST, method: 'POST', headers: { accept: 'application/json' } });
        signedOut = response.status === 204;
      } catch { /* A lost response leaves the session in place. */ }
      signingOut = false;
      if (signedOut) {
        const providers = state.providers;
        state = { signedIn: false, providers };
        note(false);
        renderSignedOut(providers);
        setNotice('Signed out. Your list stays on the server and is shown again when you sign in.');
        notice.focus();
        return;
      }
      signOut.disabled = false;
      setAlert('Sign-out did not complete. You are still signed in. Try again.').focus();
    });
  }

  load();
}

function rule(label, text) {
  return el('div', {}, [el('dt', {}, [label]), el('dd', {}, [text])]);
}

function fact(label, value) {
  return el('div', {}, [el('dt', {}, [label]), el('dd', {}, [value])]);
}

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  for (const child of children) node.append(typeof child === 'string' ? document.createTextNode(child) : child);
  return node;
}

const root = typeof document === 'undefined' ? null : document.querySelector('[data-account-page]');
if (root) mountAccount(root);
