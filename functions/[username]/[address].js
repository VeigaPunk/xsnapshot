import { addressRoute } from "../_lib/address-route.js";

/** `/<username>/latest`, `/<username>/lkg` and `/<username>/<YYYY-MM-DD>`, each also with `.md`. */
export function onRequest(context) {
  return addressRoute(context, { nameSegment: context.params.username, selectorSegment: context.params.address });
}
