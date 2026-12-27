import {
  ANONYMOUS_DAYS, HISTORY_LIMIT, OWNED_DAYS,
  announceAccountChange, datedAddresses, normalizeMe, oldestSnapshot, providerName, servedBy,
} from './account-state.js';
import { checkUsername, suggestUsername } from './username.js';

const AUTH_NOTICES = {
  unavailable: 'That sign-in option is not available on this site.',
  failed: 'Sign-in did not complete. You are not signed in. Try again.',
  denied: 'Sign-in was cancelled at the provider. You are not signed in.',
};
const LOAD_FAILED = 'Your account could not be loaded. Nothing was changed. Try again in a moment.';
const EMAIL_FAILED = 'Email sign-in did not complete. You are not signed in. Try again.';
const DELETE_UNCONFIRMED = 'The deletion could not be confirmed. The snapshot is still listed. Try again, or reload this page to check.';
const DELETE_REFUSED = 'Your session did not allow this. Nothing was deleted. Sign in again, or use the snapshot’s delete token on its page.';
const ERASE_UNCONFIRMED = 'The account could not be confirmed deleted. Reload this page to see what is still listed.';
const REQUEST = { cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer', credentials: 'same-origin' };
const USERNAME_ERRORS = {
  invalid_username: 'Use 2 to 30 lower-case letters, digits and single hyphens, starting and ending with a letter or digit.',
  reserved_username: 'That name is reserved for the site. Choose another.',
  username_taken: 'That name is already taken. Choose another.',
};
/** Skipping the first-run block is remembered in this browser; the form stays on the page. */
const SKIP_KEY = 'xsnapshot:username-skipped';
let skippedThisView = false;
function skippedUsername() {
  if (skippedThisView) return true;
  try { return localStorage.getItem(SKIP_KEY) === '1'; } catch { return false; }
}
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
  // The first-run username block sits above everything else until it is used or skipped.
  const firstRun = el('div', { class: 'account-first-run-slot' });
  root.querySelector('.account-grid').before(firstRun);
  let state = null, turn = 0, loading = false, known = null;
  // The email form is static markup in the panel; it is shown only while signed
  // out on a site where email sign-in is enabled, and hidden at every other time.
  const emailBlock = root.querySelector('[data-email-auth]');
  const emailForm = root.querySelector('[data-email-form]');
  const emailAddress = root.querySelector('[data-email-address]');
  const emailPassword = root.querySelector('[data-email-password]');
  const emailError = root.querySelector('[data-email-error]');
  const emailStatus = root.querySelector('[data-email-status]');
  const emailButtons = [...root.querySelectorAll('[data-email-submit]')];
  let emailAuth = false;
  const showEmailAuth = show => { if (emailBlock) emailBlock.hidden = !show; };

  const copyButton = (href, attribute, label) => {
    const button = el('button', { type: 'button', class: 'ghost', [attribute]: '' }, [label]);
    button.addEventListener('click', async () => {
      let copied = true;
      try { await navigator.clipboard.writeText(href); } catch { copied = false; }
      button.textContent = copied ? 'Copied' : 'Copy failed';
      copyStatus.textContent = copied ? `Link copied: ${href}` : `The link could not be copied: ${href}`;
      setTimeout(() => { button.textContent = label; }, 1200);
    });
    return button;
  };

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

  // An assistant sent the person here to sign in. Its request waits in a cookie; go back to it once signed in.
  const connecting = params.get('connect') === '1';
  if (connecting && outcome === null) setNotice('Sign in to connect your assistant. You choose what it may do on the next page.');

  async function load() {
    if (loading) return;
    loading = true;
    const current = ++turn;
    alertSlot.replaceChildren();
    sections.replaceChildren();
    firstRun.replaceChildren();
    view.replaceChildren(checking());
    const next = await loadMe();
    if (current !== turn) return;
    loading = false;
    state = next;
    if (!next) { renderFailure(); return; }
    emailAuth = next.emailAuth;
    note(next.signedIn);
    if (next.signedIn && connecting) { location.replace('/oauth/authorize'); return; }
    if (next.signedIn) renderSignedIn(next);
    else renderSignedOut(next.providers);
  }

  function renderFailure() {
    showEmailAuth(false);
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
        class: 'button ghost', href: `/auth/${provider}?return=${connecting ? '/oauth/authorize' : '/account'}`, 'data-provider': provider,
      }, [`Continue with ${providerName(provider)}`]))));
    } else if (!emailAuth) {
      nodes.push(el('p', { class: 'banner' }, [`Sign-in is not available on this site yet. You can still publish without an account; the link lasts ${ANONYMOUS_DAYS} days.`]));
      nodes.push(el('a', { class: 'text-link', href: '/#share' }, ['Open a snapshot']));
    }
    sections.replaceChildren();
    firstRun.replaceChildren();
    view.replaceChildren(...nodes);
    showEmailAuth(emailAuth);
  }

  function renderSignedIn(next) {
    showEmailAuth(false);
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

    const assistants = el('p', { class: 'account-usage' }, [
      'Claude and other assistants can read your snapshots when you connect them. ',
      el('a', { class: 'text-link', href: '/oauth/agents', 'data-account-agents': '' }, ['Connected assistants']),
    ]);

    view.replaceChildren(who, assistants);
    sections.replaceChildren(snapshots, danger);
    let nameSection = null;

    const count = () => state.snapshots.length;
    const plural = n => (n === 1 ? 'snapshot' : 'snapshots');

    function updateUsage() {
      const n = count();
      usage.textContent = `${n} of ${state.limit} places used. Each stays up ${state.retentionDays} days from the day it was published.`;
      if (n >= state.limit) {
        const oldest = oldestSnapshot(state);
        if (oldest) usage.append(` All ${state.limit} are used: publishing another deletes the oldest without an address pointer, ${oldest.host || 'host not recorded'}, published ${oldest.publishedAt}.`);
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
      for (const pointer of ['lkg', 'front']) if (state.pins[pointer] === item.id) state.pins[pointer] = null;
      if (state.username) { renderUsername(); renderList(); }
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
      const copy = copyButton(href, 'data-account-copy', 'Copy link');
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
      const pinStatus = el('p', { class: 'status', role: 'status', tabindex: '-1', 'data-account-pin-status': '' });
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

      const dated = datedAddresses(state).get(item.id);
      const addressRow = dated
        ? el('p', { class: 'command-line', 'data-account-dated': '' }, [el('a', { href: dated }, [new URL(dated, location.origin).href]), copyButton(new URL(dated, location.origin).href, 'data-account-address-copy', 'Copy address')])
        : null;
      return el('li', { class: 'account-entry', 'data-account-entry': item.id }, [
        el('h3', {}, [host]),
        el('dl', { class: 'account-facts' }, [
          fact('Captured', item.snapshotId || 'not recorded'),
          fact('Published', item.publishedAt || 'not recorded'),
          fact('Expires', item.expiresAt || 'not recorded'),
        ]),
        addressRow,
        el('p', { class: 'command-line' }, [el('a', { href: item.path }, [href]), copy]),
        state.username ? pinControls(item, pinStatus) : null,
        pinStatus,
        openButton,
        box,
      ].filter(Boolean));
    }

    /** "Mark as last known good" and "Show at <host>/<name>/": toggles; pressing a set one returns it to latest. */
    function pinControls(item, status) {
      const controls = [
        ['lkg', 'Mark as last known good', `/${state.username}/lkg`],
        ['front', `Show at ${location.host}/${state.username}/`, `/${state.username}`],
      ].map(([pointer, label]) => {
        const pressed = state.pins[pointer] === item.id;
        const button = el('button', { type: 'button', class: 'ghost', 'aria-pressed': String(pressed), 'data-account-pin': pointer }, [label]);
        button.addEventListener('click', () => setPin(pointer, pressed ? null : item.id, item, status));
        return button;
      });
      const pinned = ['lkg', 'front'].filter(pointer => state.pins[pointer] === item.id);
      const note = pinned.length
        ? el('p', { class: 'muted', 'data-account-pinned': '' }, [
          `Served at ${pinned.map(pointer => pointer === 'lkg' ? `/${state.username}/lkg` : `/${state.username}`).join(' and ')}. `,
          `An eleventh publication does not replace it, but it still expires on ${item.expiresAt || 'its date'}.`,
        ])
        : null;
      return el('div', { class: 'account-pins' }, [el('div', { class: 'account-confirm-actions' }, controls), note].filter(Boolean));
    }

    let pinning = false;
    async function setPin(pointer, id, item, status) {
      if (pinning) return;
      pinning = true;
      clearNotice();
      status.textContent = 'Saving…';
      let pins = null, message = 'The choice could not be saved. Nothing changed. Try again.';
      try {
        const response = await fetch('/api/me/pins', { ...REQUEST, method: 'PUT', headers: { accept: 'application/json', 'content-type': 'application/json' }, body: JSON.stringify({ [pointer]: id }) });
        const body = await response.json().catch(() => ({}));
        if (response.status === 200 && body?.pins && typeof body.pins === 'object') pins = body.pins;
        else if (response.status === 401 || response.status === 403) message = 'Your session did not allow this. Nothing changed. Sign in again.';
        else if (response.status === 409) message = 'That snapshot is no longer in your account. Reload this page.';
      } catch { /* A lost response is not a saved choice. */ }
      pinning = false;
      if (!pins) { status.textContent = message; status.focus(); return; }
      for (const name of ['lkg', 'front']) state.pins[name] = state.snapshots.some(entry => entry.id === pins[name]) ? pins[name] : null;
      renderUsername();
      renderList();
      updateUsage();
      const address = pointer === 'lkg' ? `/${state.username}/lkg` : `/${state.username}`;
      setNotice(id ? `${address} now shows ${item.host || 'Host not recorded'}, captured ${item.snapshotId || 'date not recorded'}.` : `${address} now shows your latest snapshot.`);
      list.querySelector(`[data-account-entry="${item.id}"] [data-account-pin="${pointer}"]`)?.focus();
    }

    function describe(id) {
      const item = state.snapshots.find(entry => entry.id === id);
      return item ? `${item.host || 'Host not recorded'}, captured ${item.snapshotId || 'date not recorded'}` : '';
    }

    /** The username section: first-run block, the form when skipped, or the name and its addresses. */
    function renderUsername() {
      const next = state.username ? usernameSet() : usernameForm({ first: !skippedUsername() });
      nameSection?.remove();
      nameSection = next;
      if (!state.username && !skippedUsername()) firstRun.replaceChildren(next);
      else { firstRun.replaceChildren(); sections.prepend(next); }
    }

    function usernameForm({ first = false, current = '' } = {}) {
      const section = el('section', { class: `account-username${first ? ' account-first-run' : ''}`, 'aria-labelledby': 'account-username-title', 'data-account-username': first ? 'first-run' : 'unset' });
      const heading = el('h2', { id: 'account-username-title', tabindex: '-1' }, [first ? 'Choose your username' : 'Username']);
      const form = claimForm({ initial: current || suggestUsername(state.label), submit: 'Claim username' });
      section.append(
        heading,
        el('p', {}, ['Anyone who knows the name can open the snapshots kept in this account.']),
        form,
      );
      if (first) {
        const skip = el('button', { type: 'button', class: 'ghost', 'data-account-username-skip': '' }, ['Skip for now']);
        skip.addEventListener('click', () => {
          skippedThisView = true;
          try { localStorage.setItem(SKIP_KEY, '1'); } catch { /* storage unavailable: skipped for this view only */ }
          renderUsername();
          nameSection.querySelector('h2')?.focus();
        });
        section.append(el('div', { class: 'account-username-skip' }, [skip, el('p', { class: 'fine' }, ['You can choose it later on this page.'])]));
      }
      return section;
    }

    function usernameSet() {
      const name = state.username;
      const section = el('section', { class: 'account-username', 'aria-labelledby': 'account-username-title', 'data-account-username': 'set' });
      const rows = [
        ['front', `/${name}`, 'Root'],
        ['latest', `/${name}/latest`, 'Latest'],
        ['lkg', `/${name}/lkg`, 'Last known good'],
      ].map(([address, path, label]) => {
        const href = new URL(path, location.origin).href;
        const id = servedBy(state, address);
        const chosen = address !== 'latest' && state.pins[address];
        const serves = id ? `Shows ${describe(id)}${chosen ? '' : ' (latest)'}.` : 'Nothing is kept yet, so it answers “not found”.';
        return el('div', { 'data-account-address': address }, [
          el('dt', {}, [label]),
          el('dd', {}, [
            el('p', { class: 'command-line' }, [el('a', { href: path }, [href]), copyButton(href, 'data-account-address-copy', 'Copy address')]),
            el('p', { class: 'muted' }, [serves]),
          ]),
        ]);
      });
      const changeOpen = el('button', { type: 'button', class: 'ghost', 'data-account-username-change': '', 'aria-expanded': 'false', 'aria-controls': 'account-username-change' }, ['Change…']);
      const removeOpen = el('button', { type: 'button', class: 'account-danger-button', 'data-account-username-remove': '', 'aria-expanded': 'false', 'aria-controls': 'account-username-remove' }, ['Remove…']);
      const changeBox = el('div', { class: 'account-confirm', hidden: '', id: 'account-username-change' }, [
        el('p', {}, ['Every address under the current name stops working as soon as the new one is saved. Each snapshot’s fixed /s/ link keeps working until you delete that snapshot.']),
        claimForm({ initial: name, submit: 'Change username' }),
      ]);
      const removeConfirm = el('button', { type: 'button', class: 'account-danger-button', 'data-account-username-remove-confirm': '' }, ['Remove username']);
      const removeCancel = el('button', { type: 'button', class: 'ghost' }, ['Cancel']);
      const removeStatus = el('p', { class: 'status', role: 'status', tabindex: '-1' });
      const removeBox = el('div', { class: 'account-confirm', hidden: '', id: 'account-username-remove' }, [
        el('p', {}, [`Remove ${name}? Every address under it stops working at once and the name becomes free for anyone. Each snapshot’s fixed /s/ link keeps working until you delete that snapshot.`]),
        el('div', { class: 'account-confirm-actions' }, [removeConfirm, removeCancel]),
        removeStatus,
      ]);
      const toggle = (box, opener, open, focus) => {
        box.hidden = !open;
        opener.setAttribute('aria-expanded', String(open));
        (open ? focus : opener).focus();
      };
      changeOpen.addEventListener('click', () => toggle(changeBox, changeOpen, changeBox.hidden, changeBox.querySelector('input')));
      removeOpen.addEventListener('click', () => toggle(removeBox, removeOpen, true, removeConfirm));
      removeCancel.addEventListener('click', () => toggle(removeBox, removeOpen, false));
      for (const [box, opener] of [[changeBox, changeOpen], [removeBox, removeOpen]]) {
        box.addEventListener('keydown', event => {
          if (event.key !== 'Escape' || box.hidden) return;
          event.preventDefault();
          toggle(box, opener, false);
        });
      }
      let removing = false;
      removeConfirm.addEventListener('click', async () => {
        if (removing) return;
        removing = true;
        clearNotice();
        removeConfirm.disabled = true; removeCancel.disabled = true;
        removeStatus.textContent = 'Removing…';
        let removed = false, message = 'The username could not be confirmed removed. Reload this page to check.';
        try {
          const response = await fetch('/api/me/username', { ...REQUEST, method: 'DELETE', headers: { accept: 'application/json' } });
          const body = await response.json().catch(() => ({}));
          if (response.status === 200 && body?.username === null) removed = true;
          else if (response.status === 401 || response.status === 403) message = 'Your session did not allow this. Nothing changed. Sign in again.';
        } catch { /* A lost response is not a confirmed removal. */ }
        removing = false;
        if (!removed) {
          removeConfirm.disabled = false; removeCancel.disabled = false;
          removeStatus.textContent = message;
          removeStatus.focus();
          return;
        }
        state.username = null;
        renderUsername();
        renderList();
        setNotice(`Username ${name} removed. Its addresses no longer work; your /s/ links still do.`);
        notice.focus();
      });
      section.append(
        el('h2', { id: 'account-username-title', tabindex: '-1' }, ['Your username']),
        el('p', { class: 'account-label' }, [el('strong', { 'data-account-username-name': '' }, [name])]),
        el('p', { class: 'muted' }, ['Anyone who knows the name can open these addresses; they ask search engines not to index them. Anyone who opened one also has the fixed /s/ link to that snapshot, and only deleting the snapshot stops it. Each kept snapshot also has a dated address, listed with it below.']),
        el('dl', { class: 'account-facts account-addresses' }, rows),
        el('div', { class: 'account-confirm-actions' }, [changeOpen, removeOpen]),
        changeBox,
        removeBox,
      );
      return section;
    }

    /** Claims or changes the name. Availability is learned only by trying. */
    function claimForm({ initial, submit: submitLabel }) {
      const input = el('input', {
        id: `account-username-input-${submitLabel === 'Claim username' ? 'claim' : 'change'}`, type: 'text', name: 'username',
        autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', maxlength: '30', 'data-account-username-input': '',
      });
      input.value = initial;
      const previewId = `${input.id}-preview`, errorId = `${input.id}-error`;
      input.setAttribute('aria-describedby', previewId);
      const preview = el('p', { class: 'fine', id: previewId, 'data-account-username-preview': '' });
      const error = el('p', { class: 'field-error', id: errorId, hidden: '' });
      const button = el('button', { type: 'submit', 'data-account-username-submit': '' }, [submitLabel]);
      const status = el('p', { class: 'status', role: 'status', tabindex: '-1' });
      const form = el('form', { class: 'account-username-form', novalidate: '' }, [
        el('label', { for: input.id }, ['Username']), input, error, preview, button, status,
      ]);
      const update = () => {
        const checked = checkUsername(input.value);
        preview.textContent = `Your address: ${location.host}/${checked.name || '<name>'}/latest`;
      };
      const fail = text => {
        error.textContent = text;
        error.hidden = false;
        input.setAttribute('aria-invalid', 'true');
        input.setAttribute('aria-describedby', `${errorId} ${previewId}`);
        input.focus();
      };
      input.addEventListener('input', () => {
        error.hidden = true;
        input.removeAttribute('aria-invalid');
        input.setAttribute('aria-describedby', previewId);
        update();
      });
      update();
      let saving = false;
      form.addEventListener('submit', async event => {
        event.preventDefault();
        if (saving) return;
        const checked = checkUsername(input.value);
        if (checked.error) { fail(USERNAME_ERRORS[checked.error]); return; }
        saving = true;
        clearNotice();
        button.disabled = true;
        status.textContent = 'Saving…';
        let claimed = null, message = 'The username could not be saved. Nothing changed. Try again.';
        try {
          const response = await fetch('/api/me/username', { ...REQUEST, method: 'PUT', headers: { accept: 'application/json', 'content-type': 'application/json' }, body: JSON.stringify({ username: checked.name }) });
          const body = await response.json().catch(() => ({}));
          if (response.status === 200 && body?.username === checked.name) claimed = body.username;
          else if (Object.hasOwn(USERNAME_ERRORS, body?.error)) { saving = false; button.disabled = false; status.textContent = ''; fail(USERNAME_ERRORS[body.error]); return; }
          else if (response.status === 401 || response.status === 403) message = 'Your session did not allow this. Nothing changed. Sign in again.';
        } catch { /* A lost response is not a confirmed claim. */ }
        saving = false;
        button.disabled = false;
        if (!claimed) { status.textContent = message; status.focus(); return; }
        state.username = claimed;
        renderUsername();
        renderList();
        setNotice(`Your username is ${claimed}. The snapshots kept here are at ${location.host}/${claimed}/latest.`);
        notice.focus();
      });
      return form;
    }


    updateUsage();
    renderList();
    renderUsername();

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

  let emailBusy = false;
  const emailFail = text => {
    emailStatus.textContent = '';
    emailError.textContent = text;
    emailError.hidden = false;
    emailError.focus();
  };
  if (emailForm) {
    for (const input of [emailAddress, emailPassword]) {
      input?.addEventListener('input', () => { emailError.hidden = true; });
    }
    emailForm.addEventListener('submit', async event => {
      event.preventDefault();
      if (emailBusy) return;
      const action = event.submitter?.getAttribute('data-email-submit') === 'register' ? 'register' : 'login';
      const email = emailAddress.value.trim();
      const password = emailPassword.value;
      if (!email || !password) { emailFail('Enter your email address and your password.'); return; }
      emailBusy = true;
      clearNotice();
      emailError.hidden = true;
      for (const node of [emailAddress, emailPassword, ...emailButtons]) node.disabled = true;
      emailStatus.textContent = action === 'register' ? 'Creating your account…' : 'Signing in…';
      let signedIn = false, message = EMAIL_FAILED;
      try {
        const response = await fetch('/auth/email', { ...REQUEST, method: 'POST', headers: { accept: 'application/json', 'content-type': 'application/json' }, body: JSON.stringify({ action, email, password }) });
        const body = await response.json().catch(() => ({}));
        if (response.status === 200 && body?.signed_in === true) signedIn = true;
        else if (response.status === 401) message = 'That email address and password did not match. You are not signed in.';
        else if (response.status === 409) message = 'An account with this email address already exists. Sign in instead.';
        else if (response.status === 429) message = 'Too many attempts. Wait a moment, then try again.';
        else if (response.status === 503) message = 'Email sign-in is not available right now. Try again in a moment.';
      } catch { /* A lost response is not a sign-in. */ }
      emailBusy = false;
      for (const node of [emailAddress, emailPassword, ...emailButtons]) node.disabled = false;
      if (!signedIn) { emailFail(message); return; }
      emailPassword.value = '';
      emailStatus.textContent = '';
      // The session cookie is set; reload the account state, as after an OAuth return.
      load();
    });
  }

  load();
}

/** `GET /api/me` as fetchMe does it, plus the one field normalizeMe does not
 * carry: whether email sign-in is enabled here. Null on any failure, like fetchMe. */
async function loadMe() {
  try {
    const response = await fetch('/api/me', { ...REQUEST, method: 'GET', headers: { accept: 'application/json' } });
    if (response.status !== 200) return null;
    const body = await response.json();
    const checked = normalizeMe(body);
    if (!checked) return null;
    return { ...checked, emailAuth: body?.email_auth === true };
  } catch {
    return null;
  }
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
