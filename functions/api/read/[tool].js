import { readRoute } from "../../_lib/agent-http.js";

/** `/api/read/<tool>`: the agent tools as plain GET requests. */
export function onRequest(context) {
  return readRoute(context);
}
