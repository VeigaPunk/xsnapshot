import { json, methodNotAllowed, requireBucket } from "../_lib/http.js";
import { enabledProviders } from "../_lib/oauth.js";
import { authConfigured, readSession, sessionClearCookie } from "../_lib/session.js";
import { findSnapshot, removeSnapshot, RETENTION_DAYS, HISTORY_LIMIT } from "../_lib/store.js";
import { deleteUserRecord, readUserRecord } from "../_lib/users.js";
import { heldUsername, releaseAllUsernames } from "../_lib/usernames.js";
import { deleteCredential } from "../_lib/credentials.js";
import { endGrants } from "../_lib/agent-grants.js";
import { captureDay } from "../../public/assets/username.js";

function failed() {
  return json({ error: "storage_unavailable", message: "Account storage is temporarily unavailable. Please try again." }, 503, { "retry-after": "30" });
}

export async function onRequestGet(context) {
  const session = await readSession(context.request, context.env);
  if (!session) return json({ signed_in: false, providers: enabledProviders(context.env), email_auth: authConfigured(context.env) });
  const missing = requireBucket(context.env);
  if (missing) return missing;
  try {
    const current = await readUserRecord(context.env.SNAPSHOTS, session.userKey);
    const username = await heldUsername(context.env.SNAPSHOTS, session.userKey, current?.record);
    return json({
      signed_in: true,
      provider: session.provider,
      label: session.label,
      limit: HISTORY_LIMIT,
      retention_days: RETENTION_DAYS.owned,
      providers: enabledProviders(context.env),
      username,
      pins: current?.record.pins || { lkg: null, front: null },
      snapshots: (current?.record.snapshots || []).map(entry => ({ ...entry, path: `/s/${entry.id}`, capture_date: captureDay(entry) || null })),
    });
  } catch { return failed(); }
}

export async function onRequestDelete(context) {
  if (context.request.headers.get("origin") !== new URL(context.request.url).origin) {
    return json({ error: "origin_not_allowed", message: "Delete this account from this site's own pages." }, 403);
  }
  const session = await readSession(context.request, context.env);
  if (!session) return json({ error: "unauthorized", message: "Sign in to delete the account history." }, 401, clearedHeaders(context.request));
  const missing = requireBucket(context.env);
  if (missing) return missing;

  try {
    // Assistants first: none may act on an account that is going away.
    await endGrants(context.env.SNAPSHOTS, session.userKey);
    const current = await readUserRecord(context.env.SNAPSHOTS, session.userKey);
    if (!current) {
      // An e-mail account that never published has no record, but it has a password.
      await deleteCredential(context.env.SNAPSHOTS, session.userKey);
      // No record, but a claim may still be held (an interrupted claim): free it.
      await releaseAllUsernames(context.env.SNAPSHOTS, session.userKey);
      return json({ deleted: true, snapshots: 0 }, 200, clearedHeaders(context.request));
    }
    const entries = current.record.snapshots || [];
    for (const entry of entries) {
      const found = await findSnapshot(context.env.SNAPSHOTS, entry.id, { head: true });
      if (found?.owned && found.object.customMetadata?.owner === session.userKey) await removeSnapshot(context.env.SNAPSHOTS, entry.id);
    }
    // R2 has no conditional delete. Clear the list against this read's ETag,
    // then remove the key. A concurrent publication before the conditional put
    // fails, preserving its object and list and the user's session. A later
    // publication in the narrow remaining window is an accepted race limit.
    let cleared = false;
    for (let attempt = 0; attempt < 3 && !cleared; attempt += 1) {
      cleared = await deleteUserRecord(context.env.SNAPSHOTS, session.userKey, { etag: current.etag });
    }
    if (!cleared) return failed();
    // The password goes with the account. If this fails the session stays, so a retry can finish it.
    await deleteCredential(context.env.SNAPSHOTS, session.userKey);
    // The record is gone, so every address already answers 404; free every name too.
    // Best-effort: a name left held stays this identity's to claim and release again.
    try { await releaseAllUsernames(context.env.SNAPSHOTS, session.userKey); } catch { /* see above */ }
    return json({ deleted: true, snapshots: entries.length }, 200, clearedHeaders(context.request));
  } catch { return failed(); }
}
function clearedHeaders(request) {
  const clear = sessionClearCookie(request);
  return clear ? { "set-cookie": clear } : {};
}

export function onRequest() {
  return methodNotAllowed("GET, DELETE");
}
