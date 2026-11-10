# Accounts

Sign-in is optional. Publishing without an account produces an anonymous snapshot that lasts 30 days. A snapshot published with a valid session lasts 180 days and is added to that account's list. Each list holds at most 10 snapshots; after a list is full, the next new publication removes the oldest entry by `published_at` and deletes its object best-effort. If the list update cannot be committed, the new object is removed and the publication answers `503 store_failed`.

An unlisted link is readable by anyone who has it. An account lists your links; it does not make them private.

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

Sign-in uses authorization-code flow with PKCE `S256`. The redirect URI is `<request origin>/auth/<provider>/callback`. The optional `return` parameter accepts only `/` and `/account`, defaulting to `/account`. Provider errors map to the fixed account-page outcomes `failed` or `denied`; provider error text is not echoed. Secrets, authorization codes, tokens and provider response bodies are not logged or returned to the client.

Google's ID token is accepted on its claims without a separate signature check, as OpenID Connect Core 3.1.3.7 permits when the token is received directly from the token endpoint over TLS. The implementation requires the `RS256` header, an accepted issuer, this client as the only audience, the same authorised party when `azp` is present, and an unexpired `exp` claim.

Kimi uses the generic provider because its actual endpoints are not known yet. All five required Kimi variables must be present before it is enabled. The authorize, token and userinfo URLs must be HTTPS; HTTP is accepted only for `127.0.0.1` and `localhost` in tests. Optional variables are `KIMI_SCOPE`, `KIMI_SUBJECT_FIELD` (default `sub`) and `KIMI_LABEL_FIELD` (default `name`).

Without a valid session secret and completely configured provider, publishing remains anonymous and there is no account-backed list. Setup and the release gate are in [DEPLOY.md](DEPLOY.md#accounts-gated--do-not-ship-until-configured-and-verified).

## Cookies and revocation

The session is stateless: it is a signed cookie, not a record in a server session store.

- On HTTPS its name is `__Host-xs_session`; on HTTP, only for `127.0.0.1` or `localhost`, it is `xs_session`. The other host/protocol combinations are not accepted for cookies.
- Its value is `v1.<base64url(JSON)>.<base64url(HMAC-SHA256 over "v1." + payload)>`, with payload `{ u: userKey, p: provider, n: label, exp }`.
- Its lifetime is 30 days. Attributes are `HttpOnly; SameSite=Lax; Path=/`, plus `Secure` on HTTPS.
- An OAuth flow cookie (`__Host-xs_oauth` on HTTPS or `xs_oauth` on loopback HTTP) has the same signing and attributes, a 10-minute lifetime, and `{ s: state, v: pkceVerifier, p: provider, r: returnPath, exp }` as its payload.

`POST /auth/logout` requires an exactly same-origin `Origin` header and clears the session cookie in that browser. A copied still-valid session cookie is not revoked by signing out in another browser; it works until its own expiry. The only global revocation mechanism is rotating `SESSION_SECRET`, which invalidates the signatures of all existing session and flow cookies. Cookie values are accepted only when signature, payload, lifetime and cookie length checks pass.

## What the account record contains

The user record is `users/<userKey>.json` in the same `SNAPSHOTS` R2 binding:

```json
{
  "v": 1,
  "provider": "github",
  "created_at": "…",
  "snapshots": [
    {
      "id": "…32 hex…",
      "published_at": "…",
      "expires_at": "…",
      "snapshot_id": "…",
      "host": "…"
    }
  ]
}
```

The record stores the hashed account key in its object key, the provider name, its creation time, and each snapshot's id, publication and expiry times, capture date and host name. `snapshot_id` and `host` are stored only when they are strings, truncated to 128 characters; the host comes from `host.hostname` and otherwise is empty. This is the captured machine name, not the provider's account name.

Writes use ETag-conditional puts and retry up to three times. A read sorts the list newest first and filters expired entries, including entries whose expiry equals the current time, without rewriting the stored record. Malformed records are treated as an empty account rather than returned to the browser.

Snapshot objects are separate:

- Anonymous: `snapshots/<id>.json`, with a 30-day `expires_at` in custom metadata.
- Owned: `owned/<id>.json`, with a 180-day `expires_at` and `owner` equal to the hashed account key.

An id exists under only one of those object keys. The stored snapshot body remains the exact submitted JSON. New publications receive these expiry fields; an object without `expires_at`, from before this release, never expires unless the owner separately enables an R2 lifecycle rule. Optional lifecycle cleanup is described in [DEPLOY.md](DEPLOY.md#accounts-gated--do-not-ship-until-configured-and-verified).

An object whose expiry is at or in the past is reported as not found on every snapshot read path and deletion is attempted best-effort. `GET /api/me` also leaves expired entries out of the account's list. This per-read cleanup is distinct from an optional bucket lifecycle rule that can remove unrequested expired objects later.

## Deletion and sign-out

A snapshot can be deleted with its original delete token regardless of whether it is anonymous or owned. The stored token is only a SHA-256 hash. Alternatively, a session can delete an owned object when its hashed account key matches the object's stored `owner`; that session-authorised path requires an exactly same-origin `Origin` header. The id is also removed from the owner's list. If the object is already absent but the correct owner still lists it, the same-origin owner delete removes that list entry and answers success. A session alone cannot delete anonymous objects or another user's objects.

`DELETE /api/me` also requires the session and an exactly same-origin `Origin`. For every unexpired entry in that user's list, it removes the snapshot when it is an owned object whose stored owner matches the session's account key. It then conditionally writes an empty user record against the ETag read before those objects were removed. If that step succeeds, it deletes the `users/<userKey>.json` key and clears the session cookie. If the conditional write fails after retries because a concurrent publication changed the account, the answer is `503`, the session is retained, and nothing further is deleted by that request: the concurrent object's existing list entry is preserved. A missing session answers `401`; an already absent list is success with zero listed snapshots. A successful response is `{ "deleted": true, "snapshots": n }`, where `n` is the number of unexpired listed account entries in the deleted version, not an attestation that every object was actually present or removed.

**Known deletion race limit, accepted by the owner:** R2 supports conditional puts but not conditional deletes. A publication that lands after the conditional empty-record write but before the physical key deletion may have its list entry removed together with the account. Its snapshot object remains readable by its unlisted link and delete token and expires on its own original date. This is the remaining window after the pre-commit concurrent-change protection above, not a guarantee to return the account or history.

Best-effort rotation checks the current object's owner matches the publishing session before deleting it. A stale entry whose id now belongs to an anonymous snapshot or another account does not delete that object. A recovery replay cannot rotate out its own just-confirmed object; if it is oldest in a full history it stays outside that list until its expiry.

Deleting an account or a snapshot through the account page also removes that tab's saved delete-token entry for the affected id. Signing out does not clear tab tokens and does not delete the account list: signing in with the same provider identity displays that list again.

`GET /api/me` is the own-account list, not a general index. While signed out it returns `signed_in: false` and the enabled provider ids; while signed in it returns the provider, cookie label, 10-entry limit, 180-day retention and own snapshots newest first, each with its id, `/s/<id>` path, publication/expiry timestamps, capture date and host. Account and auth responses use `Cache-Control: no-store` and `X-Robots-Tag: noindex, nofollow`.

See [README.md](README.md#http-contract) for the complete HTTP surface and [SECURITY_HEADERS.md](SECURITY_HEADERS.md#accounts-and-credential-boundaries) for browser credential and `Origin` boundaries.
