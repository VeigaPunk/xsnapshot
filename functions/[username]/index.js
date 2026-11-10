import { addressRoute } from "../_lib/address-route.js";

/** `/<username>`, `/<username>/` and `/<username>.md`: the snapshot the owner shows there. */
export function onRequest(context) {
  return addressRoute(context, { nameSegment: context.params.username });
}
