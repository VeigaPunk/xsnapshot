import { json, methodNotAllowed } from "../_lib/http.js";
import { securityHeaders } from "../_lib/security.js";
import { sessionClearCookie } from "../_lib/session.js";

export function onRequestPost(context) {
  const request = context.request;
  // A missing Origin is refused too: sign-out is only offered by this site's pages.
  if (request.headers.get("origin") !== new URL(request.url).origin) {
    return json({ error: "origin_not_allowed", message: "Sign out from this site's own pages." }, 403);
  }
  const headers = securityHeaders();
  const clear = sessionClearCookie(request);
  if (clear) headers.append("set-cookie", clear);
  return new Response(null, { status: 204, headers });
}

export function onRequest() {
  return methodNotAllowed("POST");
}
