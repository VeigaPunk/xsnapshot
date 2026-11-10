import { json, methodNotAllowed, requireBucket } from "../_lib/http.js";
import { enabledProviders } from "../_lib/oauth.js";
import { readSession, sessionClearCookie } from "../_lib/session.js";
import { findSnapshot, removeSnapshot, RETENTION_DAYS, HISTORY_LIMIT } from "../_lib/store.js";
import { deleteUserRecord, readUserRecord } from "../_lib/users.js";

function failed() {
  return json({ error: "storage_unavailable", message: "Account storage is temporarily unavailable. Please try again." }, 503, { "retry-after": "30" });
}

export async function onRequestGet(context) {
  const session = await readSession(context.request, context.env);
  if (!session) return json({ signed_in: false, providers: enabledProviders(context.env) });
  const missing = requireBucket(context.env);
  if (missing) return missing;
  try {
    const current = await readUserRecord(context.env.SNAPSHOTS, session.userKey);
    return json({
      signed_in: true,
      provider: session.provider,
      label: session.label,
      limit: HISTORY_LIMIT,
      retention_days: RETENTION_DAYS.owned,
      providers: enabledProviders(context.env),
      snapshots: (current?.record.snapshots || []).map(entry => ({ ...entry, path: `/s/${entry.id}` })),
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
    const current = await readUserRecord(context.env.SNAPSHOTS, session.userKey);
    const entries = current?.record.snapshots || [];
    for (const entry of entries) {
      const found = await findSnapshot(context.env.SNAPSHOTS, entry.id, { head: true });
      if (found?.owned && found.object.customMetadata?.owner === session.userKey) await removeSnapshot(context.env.SNAPSHOTS, entry.id);
    }
    await deleteUserRecord(context.env.SNAPSHOTS, session.userKey);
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
