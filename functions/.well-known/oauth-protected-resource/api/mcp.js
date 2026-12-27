import { metadata } from "../../../_lib/agent-auth.js";

/** `/.well-known/oauth-protected-resource/api/mcp` */
export function onRequest(context) {
  return metadata(context, false);
}
