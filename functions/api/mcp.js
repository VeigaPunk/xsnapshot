import { mcp } from "../_lib/mcp.js";

/** `/api/mcp`: the signed-in person's own snapshots as MCP tools. */
export function onRequest(context) {
  return mcp(context);
}
