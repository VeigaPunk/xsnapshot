import { mcp } from "../../_lib/mcp.js";

/** `/api/mcp`: the MCP server for any published snapshot. */
export function onRequest(context) {
  return mcp(context);
}
