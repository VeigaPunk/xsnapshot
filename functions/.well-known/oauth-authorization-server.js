import { metadata } from "../_lib/agent-auth.js";

/** `/.well-known/oauth-authorization-server` */
export function onRequest(context) {
  return metadata(context, true);
}
