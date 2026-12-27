/** Username rules shared by the server and the account page (ACCOUNTS.md, "Usernames").
 * No DOM, no I/O. Never throws.
 */

/** 2 to 30 of a-z and 0-9, single hyphens between them, lower-case. */
export const USERNAME_SHAPE = /^[a-z0-9](?:[a-z0-9]|-(?=[a-z0-9])){1,29}$/;

/** Words an address uses after the name, so neither a date nor a name can be one. */
export const ADDRESS_WORDS = ['latest', 'lkg'];

/** Every name that is, or could become, a route or a trap. The top-level
 * entries of `public/` and `functions/` are checked against this list by
 * test/usernames.test.mjs, so a new route cannot be forgotten. */
export const RESERVED_USERNAMES = new Set([
  // public/ and functions/ today, by their served names and stems.
  '404', 'account', 'apple-touch-icon', 'assets', 'favicon', 'fixtures', 'index', 'install', 'llms', 'oauth',
  'og', 'recover', 'robots', 'sitemap', 'view', 'headers', 'routes', 'redirects',
  'api', 'auth', 'lib', 's', 'tools',
  // Paths the platform answers itself (Cloudflare's /cdn-cgi/, /.well-known/) and the source folders.
  'cdn-cgi', 'well-known', 'functions', 'public',
  ...ADDRESS_WORDS,
  'admin', 'root', 'support', 'help', 'about', 'login', 'signin', 'signup', 'settings', 'www',
  'mail', 'security', 'abuse', 'xsnapshot', 'xsnap', 'null', 'undefined', 'me', 'you', 'new',
  'u', 'user', 'users', 'snapshot', 'snapshots', 'static', 'docs', 'blog', 'status', 'terms',
  'privacy', 'legal',
]);

/** `{ name }` for an acceptable username, else `{ error }` with a stable code. */
export function checkUsername(value) {
  if (typeof value !== 'string') return { error: 'invalid_username' };
  const name = value.trim().toLowerCase();
  if (!USERNAME_SHAPE.test(name)) return { error: 'invalid_username' };
  if (RESERVED_USERNAMES.has(name)) return { error: 'reserved_username' };
  return { name };
}

/** The provider label as a username (`@VeigaPunk` becomes `veigapunk`), or '' when it is not a valid free-shaped name. */
export function suggestUsername(label) {
  if (typeof label !== 'string') return '';
  const checked = checkUsername(label.trim().replace(/^@/, ''));
  return checked.name || '';
}

/** `YYYY-MM-DD` when the value is a real calendar day in that form, else ''. */
export function calendarDay(value) {
  if (typeof value !== 'string') return '';
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return '';
  const [year, month, day] = match.slice(1).map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? value : '';
}

/** The capture day of a list entry: `snapshot_id` when it is a date, else the date part of `captured_at`, else ''. */
export function captureDay(entry) {
  const fromId = calendarDay(entry?.snapshot_id);
  if (fromId) return fromId;
  const captured = typeof entry?.captured_at === 'string' ? /^(\d{4}-\d{2}-\d{2})/.exec(entry.captured_at) : null;
  return captured ? calendarDay(captured[1]) : '';
}
