import { methodNotAllowed } from "../../_lib/http.js";
import { finishSignIn } from "../../_lib/oauth.js";

export function onRequestGet(context) {
  return finishSignIn(context.request, context.env, context.params.provider);
}

export function onRequest() {
  return methodNotAllowed("GET");
}
