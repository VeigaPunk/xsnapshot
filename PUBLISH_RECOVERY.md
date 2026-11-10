# Recoverable publishing

## The failure this addresses

A server can finish storing a snapshot and then lose its response. Previously, the browser did not know the server-generated ID or delete token in that case. The new browser flow prepares both before upload, keeps the token in session storage when available, and exposes a private downloadable recovery receipt before sending snapshot bytes.

The destination is labeled unconfirmed until the matching server response arrives. If the response is lost, automatic retries stay disabled. The user can save the receipt, open its prepared link to check, and delete the snapshot with its token. A 404 while a request may still be in flight does not prove the request cannot finish later.

The recovery file contains the origin, prepared paths and delete token, not snapshot data. It is private: anyone holding it can delete that publication. It is never sent as the upload body and fails the public snapshot schema/privacy gate if selected accidentally. Session storage is a convenience, not durable storage; save/copy the receipt before closing the tab.

## Protocol

POST /api/snapshots continues accepting the original JSON body and legacy callers without recovery headers. New browser requests send:

- X-Snapshot-ID: the first 32 hex characters of SHA-256(delete token).
- X-Delete-Token: a 32-byte cryptographically random token encoded as 43-character unpadded base64url.

Both headers must be valid and their binding must match. This prevents an outsider who knows an old public ID from recreating that deleted link with a different secret. The full token hash is still used for deletion authorization. Neither the raw token nor the recovery receipt enters shared HTML or public snapshot JSON.

The server independently validates the exact original snapshot bytes and privacy rules as before. Recoverable writes use the R2 conditional If-None-Match: * operation. An existing object is never overwritten. If the token hash and exact payload SHA-256 match, the response is 200 with replayed: true. A new object returns 201. Different bytes or an existing ownership mismatch return 409. Invalid or mismatched recovery headers return 400 before a write.

This is idempotence while the object exists, not a permanent tombstone protocol. A legitimate token holder can deliberately publish again after deletion, and an already-sent request may finish later. Never replay a publication after deciding to delete it. The browser does not automatically retry uncertain publications. Legacy clients without prepared credentials retain their old response-loss limitation.

## Verification

Unit/DOM tests cover random credentials, hash binding, exact-byte replay, conflicts, concurrent duplicate creation, failures after committed writes, outsider reclamation after deletion, receipt minimization, blocked session storage and lost responses.

The real Pages/R2 browser scenario deliberately aborts the response after the server commits a synthetic snapshot. It saves the private receipt, confirms exact bytes, checks replay/conflict behavior, opens the prepared link with its saved token, deletes the object and rejects an outsider's attempt to reuse the deleted ID. Screenshots mask the synthetic delete token. No production deployment or real machine upload is involved.

Primary conditional-write reference, reviewed 2026-11-07:
https://developers.cloudflare.com/r2/api/workers/workers-api-reference/#conditional-operations

Deploy Functions and browser assets together. Do not mix a new browser client with an old API that ignores the recovery headers. Keep logs free of authorization/delete-token headers and private receipts.

## Reopen a saved receipt

The home-page footer and prepared receipt link to `/recover.html`. The recovery page accepts only a bounded, flat `xsnapshot/private-recovery/v1` JSON receipt from the exact current origin. It rejects unknown or duplicate fields (including escaped duplicates), invalid paths and an ID that does not match the token hash. HTTPS is required except on localhost/loopback development origins. No URL from an imported receipt is used as a request destination. File warnings are not rendered.

Importing performs no request. The secret remains in page memory, not displayed, inserted into URLs or persisted by this page. An explicit **Check availability** sends only HEAD to a derived same-origin API path. The API checks R2 metadata and returns no snapshot body or token. An explicit checkbox plus **Delete published snapshot** sends the token in an Authorization header. Both requests omit cookies, reject redirects and suppress referrers. No POST, automatic retry or publication replay exists on this page.

An invalid/new selection, Clear, or pagehide navigation discards the old page capability. Back/forward navigation does not restore the loaded receipt. Stale file reads and availability results cannot restore it or overwrite newer state. A delete in flight locks selection and Clear until its outcome is known; repeated clicks send one request. Uncertain, unauthorized and not-found outcomes retain the receipt and require renewed consent for another deletion. A missing object is described as unavailable now, never proof that an in-flight publication cannot finish. Successful deletion likewise does not establish a permanent tombstone. The user keeps their private download for that situation.

Verification includes parser and DOM adversarial cases plus real Pages/R2 browser scenarios on desktop, 390px and 320px: open a receipt with empty session storage, reject a foreign origin, check without credentials, require deletion consent, simulate a committed deletion with a lost response, and safely recheck/delete without republishing. All fixtures are synthetic.

## Consistent deletion from the shared page

The shared viewer now uses the same response rules as receipt recovery. Deletion
requires the checkbox and a deliberate submit even when the tab filled the token.
A confirmed deletion is **200 plus deleted: true and the exact requested ID**.
Only that result clears the input and tab's saved token. A 404 with not_found is
"not found now", not proof that an interrupted publication is permanently
cancelled. Unexpected/mismatched responses and unauthorized results retain the
token. Every unsuccessful attempt requires fresh consent. Repeated submissions
while in flight send only one request. No response-supplied message is rendered.

A browser that opens a missing or deleted share now gets the designed 404
document (`public/404.html`) with status 404, `Cache-Control: private,
no-store` and `X-Robots-Tag: noindex, nofollow`; other clients still get
`404 text/plain` "Snapshot not found.". The document says it does not confirm
whether a shared link ever existed, which is the same limit as the 404 above:
it is a statement about the stored copy now, not about a request that may
still finish.

Both browser deletion routes and browser publication omit ambient cookies,
reject redirects and suppress referrers. The prepared destination is fixed, so a
redirect is an uncertain outcome, not permission to forward snapshot bytes or a
capability to another path. This also protects same-origin redirects, where CSP
alone would not block the next request. If a write finished before a redirect or
lost response, its receipt stays usable. The site does not automatically retry.
Manual curl/third-party clients have their own transport policies.

The shared page can continue displaying the already-loaded snapshot after its
stored copy is deleted. Neither deletion nor no-store can erase copies saved by
readers, the publisher's private receipt, or a publication request already in
flight. The success message states these limits.

Tests cover strict response classification and consent in the simulated DOM.
Real local Pages/R2 browser scenarios cover cookie/referrer omission, rejected
307 redirects with no forwarded request, mismatched IDs, a false 404, a committed
delete with a lost response, renewed consent, and a synthetic delayed publication
removed using the retained token. Only the test harness models that late write;
the browser never sends a publication replay. The final UI is checked at all
configured viewports/engines. No production requests or real captures are used.
