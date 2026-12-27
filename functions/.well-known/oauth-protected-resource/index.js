import { metadata } from "../../_lib/agent-auth.js";

/** `/.well-known/oauth-protected-resource` */
export function onRequest(context) {
  return metadata(context, false);
}
