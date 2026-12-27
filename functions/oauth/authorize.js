import { authorizeRoute } from "../_lib/agent-auth.js";

/** `/oauth/authorize` */
export function onRequest(context) {
  return authorizeRoute(context);
}
