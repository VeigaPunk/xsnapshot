import { isUserKey } from "./users.js";

/** One object per app a person connected: `agent-grants/<userKey>/<id>.json`. It holds no
 * token, code or secret. The codes and tokens are sealed with SESSION_SECRET and only name
 * a grant, so deleting the object ends the connection at once.
 *
 * `generation` is 0 until the one-time code is redeemed, then counts refresh-token
 * rotations. `expires_at` is the code's while it is 0 and the refresh token's afterwards.
 * Every change is conditional on the ETag that was read. */
const ID = /^[A-Za-z0-9_-]{22}$/;
const MAX_GRANTS = 20;

function prefixFor(userKey) {
  if (!isUserKey(userKey)) throw new Error("unsafe user key");
  return `agent-grants/${userKey}/`;
}

const keyFor = (userKey, id) => `${prefixFor(userKey)}${id}.json`;
const isReference = (userKey, id) => isUserKey(userKey) && typeof id === "string" && ID.test(id);
const options = onlyIf => ({ onlyIf, httpMetadata: { contentType: "application/json; charset=utf-8" } });

/** `{ grant, etag }`, or null when it is absent, malformed or expired. */
export async function readGrant(bucket, userKey, id, now = Date.now()) {
  if (!isReference(userKey, id)) return null;
  const object = await bucket.get(keyFor(userKey, id));
  if (!object) return null;
  let grant;
  try { grant = JSON.parse(await object.text()); } catch { return null; }
  const valid = grant && grant.v === 1 && Number.isSafeInteger(grant.generation) && typeof grant.scope === "string"
    && typeof grant.client_key === "string" && grant.expires_at > now;
  return valid ? { grant, etag: object.etag } : null;
}

/** Stores a new grant, and drops expired ones and the least recently renewed above the limit. */
export async function createGrant(bucket, userKey, id, grant) {
  const others = await listGrants(bucket, userKey, { all: true });
  others.sort((a, b) => (b.rotated_at || 0) - (a.rotated_at || 0));
  const now = Date.now();
  const live = others.filter(item => item.expires_at > now);
  for (const item of others) if (!live.includes(item) || live.indexOf(item) >= MAX_GRANTS - 1) await endGrant(bucket, userKey, item.id);
  const written = await bucket.put(keyFor(userKey, id), JSON.stringify({ v: 1, ...grant }), options(new Headers({ "if-none-match": "*" })));
  if (written === null) throw new Error("grant exists");
}

/** Writes over exactly what was read. False when someone else changed or ended it. */
export async function replaceGrant(bucket, userKey, id, grant, etag) {
  return (await bucket.put(keyFor(userKey, id), JSON.stringify(grant), options({ etagMatches: etag }))) !== null;
}

export async function endGrant(bucket, userKey, id) {
  if (isReference(userKey, id)) await bucket.delete(keyFor(userKey, id));
}

/** The person's live connections, newest first; `all` includes unredeemed and expired ones. */
export async function listGrants(bucket, userKey, { all = false } = {}) {
  const prefix = prefixFor(userKey), grants = [];
  let cursor;
  do {
    const page = await bucket.list({ prefix, cursor });
    for (const { key } of page.objects) {
      const id = key.slice(prefix.length).replace(/\.json$/, "");
      const current = await readGrant(bucket, userKey, id, all ? -1 : undefined);
      if (current && (all || current.grant.generation > 0)) grants.push({ ...current.grant, id });
      else if (all && ID.test(id)) grants.push({ id, expires_at: 0 });
    }
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return grants.sort((a, b) => b.created_at - a.created_at);
}

/** For account deletion. */
export async function endGrants(bucket, userKey) {
  for (const { id } of await listGrants(bucket, userKey, { all: true })) await endGrant(bucket, userKey, id);
}
