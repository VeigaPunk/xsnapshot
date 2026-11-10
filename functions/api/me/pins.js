import { json, methodNotAllowed } from "../../_lib/http.js";
import { accountMutation, storageFailed } from "../../_lib/account-request.js";
import { isSnapshotId } from "../../../public/assets/schema.js";
import { PIN_NAMES, setUserPins } from "../../_lib/users.js";

/** Sets `lkg` (served at /<name>/lkg) and `front` (served at /<name>): a listed id, or null for "latest". */
export async function onRequestPut(context) {
  const { response, session, data } = await accountMutation(context, { body: true });
  if (response) return response;
  const keys = Object.keys(data);
  if (!keys.length || keys.some(key => !PIN_NAMES.includes(key) || (data[key] !== null && !isSnapshotId(data[key])))) {
    return json({ error: "invalid_pins", message: "Send lkg and/or front, each a snapshot id from your list or null." }, 400);
  }
  const pins = Object.fromEntries(keys.map(key => [key, data[key]]));
  try {
    const result = await setUserPins(context.env.SNAPSHOTS, session, pins);
    if (result.error) return json({ error: result.error, message: "That snapshot is not in your account's list." }, 409);
    return json({ pins: result.record.pins });
  } catch {
    return storageFailed();
  }
}

export function onRequest() {
  return methodNotAllowed("PUT");
}
