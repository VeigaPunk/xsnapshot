import { token } from "../_lib/agent-auth.js";

/** `/oauth/token` */
export function onRequest(context) {
  return token(context);
}
