import { json } from "../_lib/http.js";

export function onRequest() {
  return json({ error: "not_found", message: "API route not found." }, 404);
}

export function onRequestHead() {
  return new Response(null, { status: 404, headers: onRequest().headers });
}
