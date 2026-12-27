import { agentsRoute } from "../_lib/agent-auth.js";

/** `/oauth/agents` */
export function onRequest(context) {
  return agentsRoute(context);
}
