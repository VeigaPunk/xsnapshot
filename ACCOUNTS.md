# Accounts

Sign-in is optional. Publishing without an account produces an anonymous snapshot that lasts 30 days. A snapshot published with a valid session lasts 180 days and is added to that account's list. Each list holds at most 10 snapshots; after a list is full, the next new publication removes the oldest entry by `published_at` that no address pointer names (see [Usernames and public addresses](#usernames-and-public-addresses)) and deletes its object best-effort. If the list update cannot be committed, the new object is removed and the publication answers `503 store_failed`.

An unlisted link is readable by anyone who has it. An account lists your links; it does not make them private. A username is different on purpose: the addresses under it are public to anyone who knows the name.

## Providers and identity

The supported provider order is Google, GitHub, X, Kimi. A provider is enabled only when `SESSION_SECRET` is at least 32 characters and every required variable for that provider is set:

| Provider | Required variables | Stable account id and displayed label |
|---|---|---|
| Google | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | ID token `sub`. A verified Google e-mail (`email_verified === true`) is the label; otherwise `Google account`. |
| GitHub | `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | User response `id`. `@login`, or `GitHub account` when no usable name is returned. |
| X | `X_CLIENT_ID`, `X_CLIENT_SECRET` | `data.id` from `/2/users/me`. `@username`, or `X account` when no usable name is returned. |
| Kimi, using the generic OAuth provider | `KIMI_CLIENT_ID`, `KIMI_CLIENT_SECRET`, `KIMI_AUTHORIZE_URL`, `KIMI_TOKEN_URL`, `KIMI_USERINFO_URL` | The configured subject field (default `sub`) and label field (default `name`); the fallback label is `Kimi account`. `KIMI_SCOPE` is optional. |

Each provider identity is a separate account; there is no account linking. The stored account key is `sha256Hex(provider + ":" + subject)`, a 64-character lowercase hex hash of the provider name and its stable account id.

A label is at most 64 characters with control characters removed. It is only in the signed session cookie. The server does not store the raw e-mail address, display name or provider id in the account record or on the snapshot object.

Sign-in uses authorization-code flow with PKCE `S256`. The redirect URI is `<request origin>/auth/<provider>/callback`. The optional `return` parameter accepts only `/`, `/account` and `/oauth/authorize` (which continues the request of an [assistant](AGENT-CONNECTOR.md#sign-in)), defaulting to `/account`. Provider errors map to the fixed account-page outcomes `failed` or `denied`; provider error text is not echoed. Secrets, authorization codes, tokens and provider response bodies are not logged or returned to the client.

Google's ID token is accepted on its claims without a separate signature check, as OpenID Connect Core 3.1.3.7 permits when the token is received directly from the token endpoint over TLS. The implementation requires the `RS256` header, an accepted issuer, this client as the only audience, the same authorised party when `azp` is present, and an unexpired `exp` claim.

Kimi uses the generic provider because its actual endpoints are not known yet. All five required Kimi variables must be present before it is enabled. The authorize, token and userinfo URLs must be HTTPS; HTTP is accepted only for `127.0.0.1` and `localhost` in tests. Optional variables are `KIMI_SCOPE`, `KIMI_SUBJECT_FIELD` (default `sub`) and `KIMI_LABEL_FIELD` (default `name`).

Without a valid session secret and completely configured provider, publishing remains anonymous and there is no account-backed list. Setup and the release gate are in [DEPLOY.md](DEPLOY.md#accounts-gated--do-not-ship-until-configured-and-verified).

## Cookies and revocation

The session is stateless: it is a signed cookie, not a record in a server session store.

- On HTTPS its name is `__Host-xs_session`; on HTTP, only for `127.0.0.1` or `localhost`, it is `xs_session`. The other host/protocol combinations are not accepted for cookies.
- Its value is `v1.<base64url(JSON)>.<base64url(HMAC-SHA256 over "v1." + payload)>`, with payload `{ u: userKey, p: provider, n: label, exp }`.
- Its lifetime is 30 days. Attributes are `HttpOnly; SameSite=Lax; Path=/`, plus `Secure` on HTTPS.
- An OAuth flow cookie (`__Host-xs_oauth` on HTTPS or `xs_oauth` on loopback HTTP) has the same signing and attributes, a 10-minute lifetime, and `{ s: state, v: pkceVerifier, p: provider, r: returnPath, exp }` as its payload.
- While someone signs in to connect an assistant, its request waits in `__Host-xs_connect` (`xs_connect` on loopback), with the same signing and attributes and a 10-minute lifetime.

`POST /auth/logout` requires an exactly same-origin `Origin` header and clears the session cookie in that browser. A copied still-valid session cookie is not revoked by signing out in another browser; it works until its own expiry. The only global revocation mechanism is rotating `SESSION_SECRET`, which invalidates the signatures of all existing session and flow cookies. Cookie values are accepted only when signature, payload, lifetime and cookie length checks pass.

## What the account record contains

The user record is `users/<userKey>.json` in the same `SNAPSHOTS` R2 binding:

```json
{
  "v": 1,
  "provider": "github",
  "created_at": "…",
  "username": "veigapunk",
  "pins": { "lkg": "…32 hex… or null", "front": "…32 hex… or null" },
  "snapshots": [
    {
      "id": "…32 hex…",
      "published_at": "…",
      "expires_at": "…",
      "snapshot_id": "…",
      "host": "…",
      "captured_at": "…"
    }
  ]
}
```

The record stores the hashed account key in its object key, the provider name, its creation time, the username when one is set, the two address pointers when either is set, and each snapshot's id, publication and expiry times, capture date, capture time and host name. `snapshot_id`, `host` and `captured_at` are stored only when they are strings, truncated to 128 characters; entries listed before 2026-11-10's username release have no `captured_at`. The host comes from `host.hostname` and otherwise is empty. This is the captured machine name, not the provider's account name.

Writes use ETag-conditional puts and retry up to three times. A read sorts the list newest first and filters expired entries, including entries whose expiry equals the current time, without rewriting the stored record. Malformed records are treated as an empty account rather than returned to the browser.

Snapshot objects are separate:

- Anonymous: `snapshots/<id>.json`, with a 30-day `expires_at` in custom metadata.
- Owned: `owned/<id>.json`, with a 180-day `expires_at` and `owner` equal to the hashed account key.

An id exists under only one of those object keys. The stored snapshot body remains the exact submitted JSON. New publications receive these expiry fields; an object without `expires_at`, from before this release, never expires unless the owner separately enables an R2 lifecycle rule. Optional lifecycle cleanup is described in [DEPLOY.md](DEPLOY.md#accounts-gated--do-not-ship-until-configured-and-verified).

An object whose expiry is at or in the past is reported as not found on every snapshot read path and deletion is attempted best-effort. `GET /api/me` also leaves expired entries out of the account's list. This per-read cleanup is distinct from an optional bucket lifecycle rule that can remove unrequested expired objects later.

Each assistant the person connects has one object, `agent-grants/<userKey>/<id>.json`, with the app's name, the host it returned to, a hash of its client id, its permission and dates. It holds no token or secret. See [AGENT-CONNECTOR.md](AGENT-CONNECTOR.md#sign-in).

## Deletion and sign-out

A snapshot can be deleted with its original delete token regardless of whether it is anonymous or owned. The stored token is only a SHA-256 hash. Alternatively, a session can delete an owned object when its hashed account key matches the object's stored `owner`; that session-authorised path requires an exactly same-origin `Origin` header. The id is also removed from the owner's list. If the object is already absent but the correct owner still lists it, the same-origin owner delete removes that list entry and answers success. A session alone cannot delete anonymous objects or another user's objects.

`DELETE /api/me` also requires the session and an exactly same-origin `Origin`. It first disconnects every assistant; they stay disconnected if a later step fails. For every unexpired entry in that user's list, it removes the snapshot when it is an owned object whose stored owner matches the session's account key. It then conditionally writes an empty user record against the ETag read before those objects were removed. If that step succeeds, it deletes the `users/<userKey>.json` key, then an e-mail account's password record `credentials/<userKey>.json`, and clears the session cookie. The address can then register again. If the password record cannot be removed, the answer is `503`, the session is retained, and a retry finishes it. If the conditional write fails after retries because a concurrent publication changed the account, the answer is `503`, the session is retained, and nothing further is deleted by that request: the concurrent object's existing list entry is preserved. A missing session answers `401`; an already absent list is success with zero listed snapshots. A successful response is `{ "deleted": true, "snapshots": n }`, where `n` is the number of unexpired listed account entries in the deleted version, not an attestation that every object was actually present or removed.

**Known deletion race limit, accepted by the owner:** R2 supports conditional puts but not conditional deletes. A publication that lands after the conditional empty-record write but before the physical key deletion may have its list entry removed together with the account. Its snapshot object remains readable by its unlisted link and delete token and expires on its own original date. This is the remaining window after the pre-commit concurrent-change protection above, not a guarantee to return the account or history.

Best-effort rotation checks the current object's owner matches the publishing session before deleting it. A stale entry whose id now belongs to an anonymous snapshot or another account does not delete that object. A recovery replay cannot rotate out its own just-confirmed object; if it is oldest in a full history it stays outside that list until its expiry.

Deleting an account or a snapshot through the account page also removes that tab's saved delete-token entry for the affected id. Signing out does not clear tab tokens and does not delete the account list: signing in with the same provider identity displays that list again.

`GET /api/me` is the own-account list, not a general index. While signed out it returns `signed_in: false` and the enabled provider ids; while signed in it returns the provider, cookie label, the username this account holds (or `null`), the two pointers, 10-entry limit, 180-day retention and own snapshots newest first, each with its id, `/s/<id>` path, publication/expiry timestamps, capture date and host, and `capture_date`. Account and auth responses use `Cache-Control: no-store` and `X-Robots-Tag: noindex, nofollow`.

## Usernames and public addresses

A signed-in account can hold one username: 2 to 30 of `a-z`, `0-9` and single hyphens, starting and ending with a letter or digit, stored and compared lower-case. Reserved names (`public/assets/username.js`) cover every top-level path and file of `public/` and `functions/` (a test derives that set from the tree), the address words `latest` and `lkg`, paths the platform answers itself or that name the source folders (`cdn-cgi`, `well-known`, `functions`, `public`), and a fixed list of names that could become a route or mislead (`admin`, `support`, `login`, `settings`, `www`, `security`, `xsnapshot`, `me`, `new`, `u`, `snapshots`, `privacy` and others).

After sign-in the account page shows a first-run block above everything else while no username is set: a field prefilled from the provider label when that label is a valid unreserved name (`@VeigaPunk` becomes `veigapunk`), the address it gives, and that anyone who knows the name can open the snapshots kept in this account. "Skip for now" is remembered in that browser (`localStorage`); the same form stays on the page. Once set, the section shows the name, the root, `latest` and `lkg` addresses with Copy and what each serves now, and Change and Remove.

**Addresses.** `/<name>` (and `/<name>/`) serves the snapshot the owner chose to show there, else the newest; `/<name>/latest` the newest kept snapshot; `/<name>/lkg` the one marked last known good, else the newest; `/<name>/<YYYY-MM-DD>` the newest kept snapshot captured that day (`snapshot_id` when it is a date, else the date part of `captured_at`; for an entry without `captured_at` the stored record is read). Each has a `.md` sheet form. They are served exactly like `/s/<id>`: `noindex`, `Cache-Control: private, no-store` because their meaning moves with each publication, the snapshot's expiry. A snapshot behind an address is still an owned object of that account; expired, deleted or foreign objects are skipped, so they never resolve. A name no account holds is not an address at all: its paths behave exactly as before usernames existed (the static 404). A held name with nothing to show answers the designed 404 of `/s/<id>`. Removing the name makes every address answer 404 at once.

**The fixed link travels with every address.** An address page and its sheet name the snapshot's fixed `/s/<id>` link (the page's share note, the sheet's "Unlisted link to this exact snapshot" line, the JSON link). So anyone who opened an address also has the fixed link to that snapshot, and it keeps working after a newer publication, a moved pointer, a renamed or removed username: only deleting the snapshot stops it. Because dated addresses can be tried day by day, anyone who knows the name can find every kept snapshot with a distinct capture day and its fixed link.

**Pointers.** `pins.lkg` and `pins.front` each name a listed snapshot or nothing (`PUT /api/me/pins`). A pointed snapshot is never the one an eleventh publication rotates out; it still expires on its own date, and deleting it clears the pointer. A pointer whose snapshot left the list is dropped on the next read and write.

**Uniqueness.** R2 is the only store, and the claim object `usernames/<name>.json` is the single source of truth for who holds a name: `{ v, user: <userKey>, claimed_at }` while held, a tombstone `{ v, user: null, released_at }` once released. It is only ever written conditionally, never deleted (R2 has no conditional delete): created with `If-None-Match: *`, or written over exactly the ETag that was just read, which must be this account's own claim or a tombstone. An address resolves only when the claim names an account whose record names the same username; `GET /api/me` reports a username only under the same condition. Each account also keeps an empty marker `username-claims/<userKey>/<name>` per name it has tried to hold, so its claims can be found without its record.

- *Claim or change:* write the marker, then the claim object (conditionally, as above; rewriting one's own claim changes its ETag), then the record's `username` against the record's ETag, then release the replaced name. If the record write fails, the claim is undone (released) before the request fails.
- *Remove:* clear the record's `username` first, so the addresses stop at once, then release the claim.
- *Release:* when the claim is this account's and its record no longer names the name, write a tombstone conditionally on the ETag read with that holder, then drop the marker. A claim written since by anyone, including this account taking the name back, changes the ETag, so a stale release cannot land.
- *Account deletion:* after the record is gone (or when there never was one), release every name the account has a marker for.

No sequence lets two accounts hold one name, and no sequence lets a stale release take a name from the account that holds it now. Remaining limits: (1) if a release or an undo itself fails (a storage error), the name stays held by its account, which can claim and release it again, and deleting the account frees it; (2) a claim that is still in flight while `DELETE /api/me` runs can finish after the release sweep, leaving that one name held (and a record holding only that username, which the same provider identity sees again on sign-in); (3) if an account's marker write succeeds but the claim is refused, the stray marker is harmless: release checks the holder.

See [README.md](README.md#http-contract) for the complete HTTP surface and [SECURITY_HEADERS.md](SECURITY_HEADERS.md#accounts-and-credential-boundaries) for browser credential and `Origin` boundaries.
