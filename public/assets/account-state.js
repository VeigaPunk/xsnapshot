/** The account state as the browser sees it: `GET /api/me` (accounts contract §5).
 * Every value read from the server is checked here; callers insert the result as text only.
 * No DOM. Never throws.
 */
export const ANONYMOUS_DAYS = 30;
export const OWNED_DAYS = 180;
export const HISTORY_LIMIT = 10;
export const PROVIDERS = ['google', 'github', 'x', 'kimi'];
const NAMES = { google: 'Google', github: 'GitHub', x: 'X', kimi: 'Kimi' };
const ID = /^[a-f0-9]{32}$/;

export function providerName(provider) {
  return Object.hasOwn(NAMES, provider) ? NAMES[provider] : '';
}

/** `YYYY-MM-DD` (UTC) for an ISO 8601 timestamp, or '' when it is not one. */
export function isoDay(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}/.test(value)) return '';
  const time = Date.parse(value);
  return Number.isFinite(time) ? new Date(time).toISOString().slice(0, 10) : '';
}

function plain(value, max) {
  return typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f-\u009f]/g, '').slice(0, max) : '';
}

function entry(item) {
  if (!item || typeof item !== 'object' || typeof item.id !== 'string' || !ID.test(item.id)) return null;
  const published = Date.parse(item.published_at);
  return {
    id: item.id,
    path: `/s/${item.id}`,
    publishedAt: isoDay(item.published_at),
    publishedTime: Number.isFinite(published) ? published : 0,
    expiresAt: isoDay(item.expires_at),
    snapshotId: plain(item.snapshot_id, 120),
    host: plain(item.host, 120),
  };
}

/** The checked state, or null when the body is not a contract `/api/me` answer. */
export function normalizeMe(body) {
  if (!body || typeof body !== 'object' || typeof body.signed_in !== 'boolean') return null;
  const providers = Array.isArray(body.providers) ? PROVIDERS.filter(provider => body.providers.includes(provider)) : [];
  if (!body.signed_in) return { signedIn: false, providers };
  if (!PROVIDERS.includes(body.provider)) return null;
  const seen = new Set();
  const snapshots = (Array.isArray(body.snapshots) ? body.snapshots : []).map(entry)
    .filter(item => item && !seen.has(item.id) && seen.add(item.id));
  return {
    signedIn: true,
    providers,
    provider: body.provider,
    label: plain(body.label, 64),
    limit: Number.isInteger(body.limit) && body.limit > 0 ? body.limit : HISTORY_LIMIT,
    retentionDays: Number.isInteger(body.retention_days) && body.retention_days > 0 ? body.retention_days : OWNED_DAYS,
    snapshots,
  };
}

/** The entry an eleventh publication would replace: the oldest by publication time. */
export function oldestSnapshot(state) {
  if (!state?.signedIn || !state.snapshots.length) return null;
  return state.snapshots.reduce((oldest, item) => (item.publishedTime < oldest.publishedTime ? item : oldest));
}

export function isFull(state) {
  return Boolean(state?.signedIn) && state.snapshots.length >= state.limit;
}

/** `GET /api/me` with the session. Resolves to the checked state, or null on any failure. */
export async function fetchMe({ signal } = {}) {
  try {
    const response = await fetch('/api/me', {
      method: 'GET', headers: { accept: 'application/json' }, credentials: 'same-origin',
      cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer', signal,
    });
    if (response.status !== 200) return null;
    return normalizeMe(await response.json());
  } catch {
    return null;
  }
}

/** The channel every tab of this site shares for account changes. */
const ACCOUNT_CHANNEL = 'xsnapshot:account';

/** Tells the other tabs that the signed-in state changed. Never throws. */
export function announceAccountChange() {
  if (typeof BroadcastChannel !== 'function') return;
  try {
    const channel = new BroadcastChannel(ACCOUNT_CHANNEL);
    channel.postMessage({ type: 'account-changed' });
    channel.close();
  } catch { /* No channel: the other tabs keep their own view. */ }
}

/** Calls `callback` when another tab announces a change; closes the channel on abort. Never throws. */
export function onAccountChange(callback, { signal } = {}) {
  if (typeof BroadcastChannel !== 'function' || signal?.aborted) return;
  try {
    const channel = new BroadcastChannel(ACCOUNT_CHANNEL);
    // A listening channel must not keep a Node process alive.
    channel.unref?.();
    channel.addEventListener('message', event => {
      if (event.data?.type === 'account-changed') callback();
    });
    signal?.addEventListener('abort', () => channel.close(), { once: true });
  } catch { /* No channel: the page keeps its own view. */ }
}
