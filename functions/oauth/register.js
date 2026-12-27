import { register } from "../_lib/agent-auth.js";

/** `/oauth/register` */
export function onRequest(context) {
  return register(context);
}
