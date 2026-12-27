import { parseName } from "../../_lib/addresses.js";
import { json } from "../../_lib/http.js";
import { mcp } from "../../_lib/mcp.js";

/** `/api/mcp/<username>`: the same server, about that person's computer unless a call says otherwise.
 * Whether the name is held shows only in the tools, which answer "not found". */
export function onRequest(context) {
  const parsed = parseName(context.params.username);
  if (!parsed || parsed.sheet) return json({ error: "not_found", message: "That is not a username." }, 404);
  return mcp(context, parsed.name);
}
