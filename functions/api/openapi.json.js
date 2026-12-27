import { CORS, openapi, preflight } from "../_lib/agent-http.js";
import { json, methodNotAllowed } from "../_lib/http.js";

/** `/api/openapi.json`: describes `/api/read/<tool>`. */
export function onRequest({ request }) {
  if (request.method === "OPTIONS") return preflight("GET");
  if (request.method !== "GET") return methodNotAllowed("GET, OPTIONS");
  return json(openapi(new URL(request.url).origin), 200, { ...CORS, "cache-control": "public, max-age=3600" });
}
