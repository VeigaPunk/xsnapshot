import { checkUsername, USERNAME_SHAPE } from "../../public/assets/username.js";
import { isUserKey, readUserRecord, setUserUsername } from "./users.js";

const JSON_TYPE = { contentType: "application/json; charset=utf-8" };

/** The claim object is the single source of truth for who holds a name. It is
 * only ever written conditionally: created with `If-None-Match: *`, or written
 * over the exact ETag that was read (a claim of one's own, or a tombstone
 * `{ user: null }` left by a release). R2 has no conditional delete, so a claim
 * object is never deleted; releasing it writes a tombstone. */
export function claimKey(name) {
  if (typeof name !== "string" || !USERNAME_SHAPE.test(name)) throw new Error("unsafe username");
  return `usernames/${name}.json`;
}

/** One empty marker per name an account has tried to hold, so deleting the
 * account can find every claim even when its record is gone. */
function markerPrefix(userKey) {
  if (!isUserKey(userKey)) throw new Error("unsafe user key");
  return `username-claims/${userKey}/`;
}

/** `{ holder, etag }` for the claim object (holder null for a tombstone or an
 * unreadable object), or null when the name was never claimed. */
async function readClaim(bucket, name) {
  const object = await bucket.get(claimKey(name));
  if (!object) return null;
  let holder = null;
  try {
    const data = JSON.parse(await object.text());
    if (data && typeof data === "object" && data.user === null) holder = null;
    else holder = isUserKey(data?.user) ? data.user : "unreadable";
  } catch {
    holder = "unreadable";
  }
  return { holder, etag: object.etag };
}

/** The user key that holds the name, or null when nobody does. */
export async function claimHolder(bucket, name) {
  const claim = await readClaim(bucket, name);
  return claim && isUserKey(claim.holder) ? claim.holder : null;
}

/** The name the account holds: its record names it and the claim object is its own. */
export async function heldUsername(bucket, userKey, record) {
  const name = record?.username;
  if (!name) return null;
  return (await claimHolder(bucket, name)) === userKey ? name : null;
}

/** Writes this account's claim over exactly what was read. True when written. */
async function writeClaim(bucket, userKey, name, current, now) {
  const onlyIf = current ? { etagMatches: current.etag } : new Headers({ "if-none-match": "*" });
  const written = await bucket.put(claimKey(name), JSON.stringify({ v: 1, user: userKey, claimed_at: now.toISOString() }), { onlyIf, httpMetadata: JSON_TYPE });
  return written !== null;
}

/** Claims `input` for the session's account, replacing any name it held.
 *
 * 1. Write the claim object: create it, or overwrite a tombstone or this
 *    account's own claim, always conditionally on what was read. Rewriting an
 *    own claim changes its ETag, so a release that read it earlier cannot land.
 * 2. Point the record at it. If that fails, undo the claim (when this account
 *    still holds it and its record does not name it) and fail.
 * 3. Release the replaced name.
 * Resolves `{ username }` or `{ error }` (`invalid_username`, `reserved_username`,
 * `username_taken`); throws on storage failure.
 */
export async function claimUsername(bucket, identity, input, { now = new Date() } = {}) {
  const checked = checkUsername(input);
  if (checked.error) return { error: checked.error };
  const name = checked.name;
  const marker = markerPrefix(identity.userKey) + name;
  await bucket.put(marker, "", { httpMetadata: JSON_TYPE });
  let claimed = false;
  for (let attempt = 0; attempt < 3 && !claimed; attempt += 1) {
    const current = await readClaim(bucket, name);
    if (current && current.holder !== null && current.holder !== identity.userKey) break;
    claimed = await writeClaim(bucket, identity.userKey, name, current, now);
  }
  if (!claimed) {
    try { await bucket.delete(marker); } catch { /* A stray marker is harmless: release checks the holder. */ }
    return { error: "username_taken" };
  }
  let previous;
  try {
    ({ previous } = await setUserUsername(bucket, identity, name, { now }));
  } catch (error) {
    await releaseUsername(bucket, identity.userKey, name);
    throw error;
  }
  if (previous && previous !== name) await releaseUsername(bucket, identity.userKey, previous);
  return { username: name };
}

/** Clears the record's name first, so every address stops at once, then releases the claim. */
export async function removeUsername(bucket, identity, { now = new Date() } = {}) {
  const { previous } = await setUserUsername(bucket, identity, null, { now });
  if (previous) await releaseUsername(bucket, identity.userKey, previous);
  return { removed: previous || null };
}

/** Writes a tombstone over the claim when this account holds it and its record
 * does not name it, conditionally on the ETag read with the holder, so a claim
 * written since (by anyone) survives. Drops the account's marker for the name
 * unless the claim stays this account's. Best-effort: true when a tombstone
 * was written, false otherwise (including on storage errors). */
export async function releaseUsername(bucket, userKey, name, { now = new Date() } = {}) {
  try {
    const claim = await readClaim(bucket, name);
    let released = false;
    if (claim && claim.holder === userKey) {
      const current = await readUserRecord(bucket, userKey);
      if (current?.record.username === name) return false;
      const written = await bucket.put(claimKey(name), JSON.stringify({ v: 1, user: null, released_at: now.toISOString() }), {
        onlyIf: { etagMatches: claim.etag }, httpMetadata: JSON_TYPE,
      });
      if (written === null) return false;
      released = true;
    }
    await bucket.delete(markerPrefix(userKey) + name);
    return released;
  } catch {
    return false;
  }
}

/** Releases every name the account has a marker for. For account deletion,
 * after the record is gone; works when the record never existed. */
export async function releaseAllUsernames(bucket, userKey) {
  const prefix = markerPrefix(userKey);
  let cursor;
  do {
    const page = await bucket.list({ prefix, cursor });
    for (const object of page.objects) {
      const name = object.key.slice(prefix.length);
      if (USERNAME_SHAPE.test(name)) await releaseUsername(bucket, userKey, name);
    }
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
}
