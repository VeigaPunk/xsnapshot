import { methodNotAllowed, requireBucket, storageResponse } from "./http.js";
import { addressPath, parseName, parseSelector, resolveAddress } from "./addresses.js";
import { notFound, serveSnapshot } from "./snapshot-page.js";

/** `/<username>[.md]` and `/<username>/<latest|lkg|YYYY-MM-DD>[.md]`.
 * Only a claimed username is this route's. Anything else (a reserved or
 * malformed segment, an unknown selector, a name no account holds) falls
 * through with `next()` to the next route or the static asset handling,
 * exactly as before this route existed. A claimed name with nothing to show
 * gets the designed 404 of `/s/<id>`. */
export async function addressRoute(context, { nameSegment, selectorSegment = null }) {
  const parsedName = parseName(nameSegment);
  if (!parsedName) return context.next();
  if (selectorSegment !== null && parsedName.sheet) return context.next();
  const target = selectorSegment === null
    ? { selector: "front", sheet: parsedName.sheet }
    : parseSelector(selectorSegment);
  if (!target || requireBucket(context.env)) return context.next();
  const method = context.request.method;
  const head = method === "HEAD";
  let passOn = false;
  const response = await storageResponse(async () => {
    const resolved = await resolveAddress(context.env.SNAPSHOTS, parsedName.name, target.selector);
    if (!resolved.claimed) { passOn = true; return null; }
    if (method !== "GET" && !head) return methodNotAllowed("GET, HEAD");
    if (!resolved.found) return notFound(context, head, target.sheet);
    return serveSnapshot(context, resolved.found, resolved.id, {
      path: addressPath(parsedName.name, target.selector), sheetPath: target.sheet, head,
    });
  }, { head, request: context.request });
  return passOn ? context.next() : response;
}
