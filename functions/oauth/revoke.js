import { revoke } from "../_lib/agent-auth.js";

/** `/oauth/revoke` */
export function onRequest(context) {
  return revoke(context);
}
