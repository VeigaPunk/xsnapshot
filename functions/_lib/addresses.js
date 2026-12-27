import { ADDRESS_WORDS, calendarDay, captureDay, checkUsername } from "../../public/assets/username.js";
import { findSnapshot } from "./store.js";
import { claimHolder } from "./usernames.js";
import { readUserRecord } from "./users.js";

/** `{ name, sheet }` for a route segment `<name>` or `<name>.md` that is a
 * username's shape and not reserved, else null (the request is not ours).
 * Names compare lower-case, so `/VeigaPunk` is `/veigapunk`. */
export function parseName(segment) {
  if (typeof segment !== "string") return null;
  const sheet = segment.endsWith(".md");
  const checked = checkUsername(sheet ? segment.slice(0, -3) : segment);
  if (checked.error || /\s/.test(segment)) return null;
  return { name: checked.name, sheet };
}

/** `{ selector, sheet }` for `latest`, `lkg` or `YYYY-MM-DD`, each optionally `.md`; else null. */
export function parseSelector(segment) {
  if (typeof segment !== "string") return null;
  const sheet = segment.endsWith(".md");
  const word = sheet ? segment.slice(0, -3) : segment;
  if (ADDRESS_WORDS.includes(word)) return { selector: word, sheet };
  return calendarDay(word) ? { selector: word, sheet } : null;
}

/** The path a selector is shared under: `/<name>` for the root, else `/<name>/<selector>`. */
export function addressPath(name, selector) {
  return selector === "front" ? `/${name}` : `/${name}/${selector}`;
}

/** What an address serves. `{ claimed: false }` when no account holds the name
 * (never claimed, released, or a record that no longer names it): the caller
 * treats the path as if this feature did not exist. Otherwise
 * `{ claimed: true, found, id }`, with `found` null when the account keeps no
 * matching snapshot.
 *
 * - `latest`: the newest kept snapshot.
 * - `lkg` / `front`: the snapshot the owner pointed at, else the newest.
 * - `YYYY-MM-DD`: the newest kept snapshot captured that day.
 * Candidates are tried in that order; one whose object is gone, expired, or no
 * longer this account's is skipped, so a deleted snapshot never resolves.
 */
export async function resolveAddress(bucket, name, selector, { now = new Date() } = {}) {
  const unclaimed = { claimed: false, found: null, id: null };
  const userKey = await claimHolder(bucket, name);
  if (!userKey) return unclaimed;
  const current = await readUserRecord(bucket, userKey, { now });
  if (!current || current.record.username !== name) return unclaimed;
  return { claimed: true, ...await resolveOwned(bucket, userKey, current.record, selector) };
}

/** `{ found, id }` for a selector among one account's kept snapshots, both null when nothing matches. */
export async function resolveOwned(bucket, userKey, record, selector) {
  const { snapshots, pins } = record;
  let candidates = [];
  if (selector === "latest") candidates = snapshots;
  else if (selector === "lkg" || selector === "front") {
    const pinned = snapshots.find(entry => entry.id === pins[selector]);
    candidates = pinned ? [pinned, ...snapshots.filter(entry => entry !== pinned)] : snapshots;
  } else if (calendarDay(selector)) {
    for (const entry of snapshots) {
      if ((captureDay(entry) || await storedCaptureDay(bucket, entry.id)) === selector) candidates.push(entry);
    }
  }
  for (const entry of candidates) {
    const found = await findSnapshot(bucket, entry.id);
    if (found?.owned && found.object.customMetadata?.owner === userKey) return { found, id: entry.id };
  }
  return { found: null, id: null };
}

/** An entry listed before `captured_at` was kept: read the day from the stored record. */
export async function storedCaptureDay(bucket, id) {
  const found = await findSnapshot(bucket, id);
  if (!found) return "";
  try {
    return captureDay(JSON.parse(await found.object.text()));
  } catch {
    return "";
  }
}
