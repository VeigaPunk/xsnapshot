import { json, methodNotAllowed } from "../../_lib/http.js";
import { accountMutation, storageFailed } from "../../_lib/account-request.js";
import { claimUsername, removeUsername } from "../../_lib/usernames.js";

const REFUSALS = {
  invalid_username: [400, "Use 2 to 30 lower-case letters, digits and single hyphens, starting and ending with a letter or digit."],
  reserved_username: [400, "That name is reserved for the site. Choose another."],
  username_taken: [409, "That name is already taken. Choose another."],
};

/** Claims or changes the account's username. Availability is learned only by trying. */
export async function onRequestPut(context) {
  const { response, session, data } = await accountMutation(context, { body: true });
  if (response) return response;
  try {
    const result = await claimUsername(context.env.SNAPSHOTS, session, data.username);
    if (result.error) {
      const [status, message] = REFUSALS[result.error];
      return json({ error: result.error, message }, status);
    }
    return json({ username: result.username });
  } catch {
    return storageFailed();
  }
}

/** Removes the username: every address under it answers 404 at once; `/s/<id>` links keep working. */
export async function onRequestDelete(context) {
  const { response, session } = await accountMutation(context);
  if (response) return response;
  try {
    const { removed } = await removeUsername(context.env.SNAPSHOTS, session);
    return json({ username: null, removed });
  } catch {
    return storageFailed();
  }
}

export function onRequest() {
  return methodNotAllowed("PUT, DELETE");
}
