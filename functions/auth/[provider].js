import { methodNotAllowed } from "../_lib/http.js";
import { startSignIn } from "../_lib/oauth.js";

export function onRequestGet(context) {
  return startSignIn(context.request, context.env, context.params.provider);
}

export function onRequest() {
  return methodNotAllowed("GET");
}
