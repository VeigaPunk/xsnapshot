/** The account state as the browser sees it: `GET /api/me` (accounts contract §5).
 * Every value read from the server is checked here; callers insert the result as text only.
 * No DOM. Never throws.
 */
import { USERNAME_SHAPE, calendarDay } from './username.js';

export const ANONYMOUS_DAYS = 30;
export const OWNED_DAYS = 180;
export const HISTORY_LIMIT = 10;
export const PROVIDERS = ['google', 'github', 'x', 'kimi', 'email'];
const NAMES = { google: 'Google', github: 'GitHub', x: 'X', kimi: 'Kimi', email: 'Email' };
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
    captureDate: calendarDay(item.capture_date),
  };
}

function pin(value, snapshots) {
  return typeof value === 'string' && snapshots.some(item => item.id === value) ? value : null;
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
  const pins = body.pins && typeof body.pins === 'object' ? body.pins : {};
  return {
    signedIn: true,
    providers,
    provider: body.provider,
    label: plain(body.label, 64),
    username: typeof body.username === 'string' && USERNAME_SHAPE.test(body.username) ? body.username : null,
    pins: { lkg: pin(pins.lkg, snapshots), front: pin(pins.front, snapshots) },
    limit: Number.isInteger(body.limit) && body.limit > 0 ? body.limit : HISTORY_LIMIT,
    retentionDays: Number.isInteger(body.retention_days) && body.retention_days > 0 ? body.retention_days : OWNED_DAYS,
    snapshots,
  };
}

/** The entry an eleventh publication would replace: the oldest by publication time
 * that neither address pointer names. */
export function oldestSnapshot(state) {
  if (!state?.signedIn || !state.snapshots.length) return null;
  const pinned = new Set([state.pins?.lkg, state.pins?.front].filter(Boolean));
  const candidates = state.snapshots.filter(item => !pinned.has(item.id));
  if (!candidates.length) return null;
  return candidates.reduce((oldest, item) => (item.publishedTime < oldest.publishedTime ? item : oldest));
}

function newestFirst(state) {
  return [...state.snapshots].sort((a, b) => b.publishedTime - a.publishedTime);
}

/** The dated address of each entry its date serves: the newest kept snapshot of that day.
 * Map of id to `/<name>/<YYYY-MM-DD>`; empty without a username. */
export function datedAddresses(state) {
  const addresses = new Map();
  if (!state?.signedIn || !state.username) return addresses;
  const taken = new Set();
  for (const item of newestFirst(state)) {
    if (!item.captureDate || taken.has(item.captureDate)) continue;
    taken.add(item.captureDate);
    addresses.set(item.id, `/${state.username}/${item.captureDate}`);
  }
  return addresses;
}

/** The id an address serves now (`latest`, `lkg` or `front`): its pointer when set, else
 * the newest; null when nothing is kept. */
export function servedBy(state, address) {
  if (!state?.signedIn || !state.snapshots.length) return null;
  const newest = newestFirst(state)[0].id;
  return address === 'latest' ? newest : state.pins?.[address] || newest;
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
