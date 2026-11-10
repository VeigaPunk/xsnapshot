# Deploying xsnapshot.app — go-live runbook

> **GATE: do not run any step in this file, merge a PR, or touch DNS /
> Cloudflare zone settings until Joao explicitly approves.** This is a standing
> rule for every deploy. The 2026-11-09 release was approved by Joao on
> 2026-11-09 (merge once CI is green, then deploy to production), the
> 2026-11-10 polish release (PR #30) on 2026-11-10, and the 2026-11-10 accounts
> release (PRs #32 and #33) on 2026-11-10. This document
> exists so the go-live is a copy-paste checklist, not an improvisation.

Production target: **xsnapshot.app** (Joao owns the domain). Stack: Cloudflare
Pages (static `public/` + `functions/`) + one R2 bucket bound as `SNAPSHOTS`.
Optional accounts require `SESSION_SECRET` and provider secrets. No secrets belong in the repo; anonymous publishing needs none.

State as of 2026-11-10:

- Pages project `xsnapshot` exists: production branch `main`, not
  Git-connected (direct upload).
- Custom domains `xsnapshot.app` and `www.xsnapshot.app` are attached, plus
  `xsnapshot.pages.dev`. The zone is on Cloudflare. No DNS or zone change is
  needed to go live.
- Until the 2026-11-09 release the project served an older static page for a
  different product (deployment `87d732f3`, no Functions, no bindings). That
  deployment is the rollback target for the first release.
- Since 2026-11-10 production serves deployment `08d76d61` (`main` at
  `32f0d4b`, PRs #32 and #33). Its rollback target is `5d6ab984` (`a9afb0c`),
  the 2026-11-10 polish release; before that, `6ab943b2` (`2ca8c8d`) was the
  rollback target for the 2026-11-09 release.
- R2 bucket `xsnapshot-snapshots` was created on 2026-11-09.
- Wrangler is authenticated on the owner's workstation; no credentials are in
  the repo.
- **Owner decision, resolved 2026-11-10:** until then the zone's Browser Cache
  TTL was four hours, so the custom domain served `/assets/*.css`,
  `/assets/*.js` and `/og.png` with `Cache-Control: public, max-age=14400,
  must-revalidate` even though `public/_headers` asks for `max-age=0,
  must-revalidate` (observed on production 2026-11-10; HTML is `max-age=0` and
  the same files on `*.pages.dev` are `max-age=0`). After a deploy a returning
  visitor could run new HTML with old CSS and old ES modules for up to four
  hours. The setting that makes the edge honour `_headers` is **Caching →
  Configuration → Browser Cache TTL → "Respect Existing Headers"**; it was set
  to that value on 2026-11-10, and the custom domain now serves `/assets/*.css`
  and `/assets/*.js` with `Cache-Control: public, max-age=0, must-revalidate`,
  the same as `*.pages.dev`.
- Cloudflare Web Analytics for the hostname `xsnapshot.app` was set to
  "Disable" in the dashboard on 2026-11-10 with Joao's approval. A browser load
  of `/`, `/view?demo=1`, `/recover` and `/nope` afterwards showed no beacon
  script, no off-origin request and no console error apart from the 404 page's
  own status.

## 0. Prerequisites

- Node.js **≥ 22** (`engines` in `package.json`; wrangler refuses older).
- A Cloudflare account with access to the `xsnapshot.app` zone.
- `npm ci` run in the repo root.

```bash
node --version   # must be >= v22
npm ci
```

## 1. Authenticate wrangler

Check first; log in only if this fails:

```bash
npx wrangler whoami
npx wrangler login
```

Alternative for CI/automation: set `CLOUDFLARE_API_TOKEN` (and optionally
`CLOUDFLARE_ACCOUNT_ID`) in the environment — never commit them.

## 2. Verify the R2 bucket

The bucket exists (created 2026-11-09). Verify:

```bash
npx wrangler r2 bucket list | grep xsnapshot-snapshots
```

Only if it is missing (new account or recreated environment):

```bash
npx wrangler r2 bucket create xsnapshot-snapshots
```

The binding is in `wrangler.toml`:

```toml
[[r2_buckets]]
binding = "SNAPSHOTS"
bucket_name = "xsnapshot-snapshots"
```

`wrangler.toml` is the source of truth for the Pages project config
(`pages_build_output_dir = "public"` + the binding above). `wrangler pages
deploy` uploads its hash, so dashboard settings follow the file.

## 3. Verify the Pages project and domains

The project and custom domains already exist. Verify, do not recreate:

```bash
npx wrangler pages project list        # xsnapshot, domains listed
```

In the dashboard, Pages project → **Custom domains** should list
`xsnapshot.app` and `www.xsnapshot.app` as active. Only for a new account
would the project need `npx wrangler pages project create xsnapshot
--production-branch main` and the domains need attaching.

## 4. Merge the release PR

Merge the release PR to `main` only after its CI is green.

```bash
git checkout main && git pull
```

## 5. Preview deploy

From `main`:

```bash
npx wrangler pages deploy --project-name xsnapshot --branch preview
```

Wrangler prints the preview URL. Verify there before production
(`PREVIEW` is that URL, no trailing slash):

```bash
curl -s "$PREVIEW/" | head                                   # landing HTML
curl -sI "$PREVIEW/install.sh" | grep -i content-type        # text/plain
curl -s "$PREVIEW/install.sh" | bash -n && echo syntax-ok    # parses, does not run
curl -s -X POST "$PREVIEW/api/snapshots" \
  -H 'content-type: application/json' \
  -d @public/fixtures/sample-snapshot.json                   # 201 + id/token
# open $PREVIEW/s/<id> in a browser — viewer renders
curl -s -X DELETE -H "Authorization: Bearer <delete_token>" \
  "$PREVIEW/api/snapshots/<id>"                              # { deleted: true }
```

If the POST returns `binding_missing`, the R2 binding did not apply — check
**Pages project → Settings → Functions → R2 bucket bindings** and confirm
`SNAPSHOTS → xsnapshot-snapshots` is present (dashboard is the fallback place
to add it; wrangler.toml should have done it).

## Accounts (GitHub configured on production 2026-11-10; checklist for Google, X, Kimi and new environments)

> **GitHub is configured on production as of 2026-11-10** (see
> `VERIFICATION.md`, `## Production release record`). The checklist below
> remains the procedure for adding Google, X or Kimi and for a new environment.
> Configure preview and production provider settings separately where
> appropriate. Never commit values or `.dev.vars`.

With no usable `SESSION_SECRET` and no complete provider credentials, publishing
remains anonymous. A provider is enabled only when `SESSION_SECRET` is at least
32 characters and its required client settings are complete.

### Prepare providers and secrets

1. In each provider's console, create only the OAuth clients you will enable.
   Register these production redirect URIs:

   - Google: `https://xsnapshot.app/auth/google/callback`
   - GitHub: `https://xsnapshot.app/auth/github/callback`
   - X: `https://xsnapshot.app/auth/x/callback`

   When a preview should sign in, additionally register the same paths on its
   origin: `https://<preview-host>/auth/<provider>/callback`. The runtime uses
   the request origin, not a fixed production callback for previews.

2. Generate a random `SESSION_SECRET` of at least 32 characters. Set it and each
   enabled provider's variables on the project with Wrangler. Wrangler prompts
   for the secret value; do not put it in the shell command or this repository.

   ```bash
   npx wrangler pages secret put SESSION_SECRET --project-name xsnapshot

   npx wrangler pages secret put GOOGLE_CLIENT_ID --project-name xsnapshot
   npx wrangler pages secret put GOOGLE_CLIENT_SECRET --project-name xsnapshot
   npx wrangler pages secret put GITHUB_CLIENT_ID --project-name xsnapshot
   npx wrangler pages secret put GITHUB_CLIENT_SECRET --project-name xsnapshot
   npx wrangler pages secret put X_CLIENT_ID --project-name xsnapshot
   npx wrangler pages secret put X_CLIENT_SECRET --project-name xsnapshot
   ```

   These are examples for enabling all three established providers. Set only
   complete pairs; a provider lacking either variable stays unavailable.

3. Kimi is the generic OAuth 2.0 provider. Its real endpoints are not known
   yet: leave it unset until they are known. Then set **all five** of
   `KIMI_CLIENT_ID`, `KIMI_CLIENT_SECRET`, `KIMI_AUTHORIZE_URL`,
   `KIMI_TOKEN_URL` and `KIMI_USERINFO_URL` with the same Wrangler command.
   `KIMI_SCOPE`, `KIMI_SUBJECT_FIELD` (default `sub`) and `KIMI_LABEL_FIELD`
   (default `name`) are optional. Production endpoint URLs must be HTTPS;
   the loopback HTTP exception is only for local tests.

4. Apply the settings to each Pages environment you will use. Confirm that the
   corresponding OAuth client's callback is also registered before previewing.

### Retention and R2 lifecycle (owner decision)

The Function already gives new anonymous objects a 30-day `expires_at` and owned
objects a 180-day `expires_at`. An expired object answers 404 on a later read
and its deletion is best-effort. A user list can have 10 entries; publishing an
eleventh rotates the oldest by publication date.

R2 lifecycle expiry is optional, and can supplement that lazy cleanup for
objects nobody requests again. If the owner chooses it, set lifecycle rules to
expire the `snapshots/` prefix after 30 days and the `owned/` prefix after 180
days. **The `snapshots/` rule also removes snapshots published before this
release**, which have no `expires_at` and otherwise never expire. Do not enable
it without Joao choosing that consequence. No bucket rule has been added here
and no Cloudflare setting has been changed for it.

### Production check: publish a real-size capture

Measured on the development workstation, the publish check takes about
**37 ms of CPU** for a real-size capture (about **500 KB of JSON**). The account
is on **Workers Paid** (read in the dashboard on 2026-11-10), which allows 30 s
of CPU per request; Workers Free would allow 10 ms and answer error 1102
beyond it. Publishing a real-size capture to production has still never been
tested. The owner's post-deploy check **must include publishing a real-size
snapshot** (not just the small synthetic fixture). If the plan is ever
downgraded to Free, real captures will stop publishing.

### Preview and production checks

Run the existing anonymous preview and production checks as well. For Accounts,
complete these against the target environment after configuring at least one
provider and deploying the matching code:

- Request `GET /api/me` with no session: `200`, `signed_in: false`, and the
  enabled provider ids.
- Complete a **real sign-in for each enabled provider** in a browser, landing
  back on `/account`. The generic Kimi provider is part of this check only
  after its five variables are known.
- Publish one real-size snapshot while signed in; confirm the response has
  `owner: true`, an expiry, and that `GET /api/me` lists its id with capture
  date and host. When the list is full, also check that the intended oldest
  entry is rotated out.
- Delete that snapshot from the account UI or with its delete token and
  confirm its link is no longer available.
- Sign out from the account UI (`POST /auth/logout`, 204), then check
  `/api/me` is signed out.
- Fetch the shared link with curl as a non-HTML client before deletion, e.g.
  `curl -H 'Accept: text/markdown' "$PREVIEW/s/<id>"` on the preview, or
  `curl -H 'Accept: text/markdown' https://xsnapshot.app/s/<id>` in production.
  It should be the full `text/markdown; charset=utf-8` sheet, not HTML. Keep a
  separate short-lived test object for this request if the first was deleted.

This release gate is not satisfied by simulated providers or local tests
alone. Record actual results and limits in `VERIFICATION.md` after running
the checklist. Do not loosen the publish gate or security policy to work
around a provider or plan limit.

## 6. Production deploy

From the repo root, on `main`:

```bash
npm run deploy
# equivalent to: npx wrangler pages deploy --project-name xsnapshot
# (directory defaults to pages_build_output_dir = "public" from wrangler.toml)
```

### Expected DNS records (document only — do not hand-edit)

The zone lives in the same Cloudflare account, so Pages manages these; listing
them here is for verification, not manual entry:

| Type | Name | Target | Notes |
|---|---|---|---|
| CNAME | `xsnapshot.app` (apex) | `xsnapshot.pages.dev` | Cloudflare flattens the apex CNAME automatically. |
| CNAME | `www` | `xsnapshot.pages.dev` | `www` is attached as a custom domain, so it serves the same site. |

If the domain's DNS were ever moved off Cloudflare, apex could not be a plain
CNAME — that is a zone decision for Joao, not something to improvise.

`www.xsnapshot.app` is dual-hosted today. A `www` → apex redirect is optional
future work and needs Joao.

## 7. Production verification

```bash
curl -sI https://xsnapshot.app/ | head -5          # 200, HTML
curl -s https://xsnapshot.app/robots.txt           # Allow: /, no Disallow, the Sitemap line
curl -sI https://xsnapshot.app/install.sh | grep -i content-type   # text/plain
curl -s https://xsnapshot.app/install.sh | bash -n && echo syntax-ok
curl -s -X POST https://xsnapshot.app/api/snapshots \
  -H 'content-type: application/json' \
  -d @public/fixtures/sample-snapshot.json         # 201 { id, path, delete_token, ... }
# open https://xsnapshot.app/s/<id> in a browser — viewer renders, noindex
# DELETE it again with the token to leave no test object behind:
curl -s -X DELETE -H "Authorization: Bearer <delete_token>" \
  https://xsnapshot.app/api/snapshots/<id>
# the designed 404: an unknown path and a missing share, as a browser asks
curl -s -o /dev/null -w '%{http_code}\n' -H 'accept: text/html' \
  https://xsnapshot.app/nope                              # 404
curl -s -H 'accept: text/html' -D - -o /dev/null \
  "https://xsnapshot.app/s/$(printf '0%.0s' {1..32})" | grep -i -E 'HTTP/|x-robots-tag|cache-control'
# 404, X-Robots-Tag: noindex, nofollow, Cache-Control: private, no-store
curl -s https://xsnapshot.app/nope | grep -c 'id="status-content"'   # 1: the designed 404 document
curl -s -H 'accept: text/html' "https://xsnapshot.app/s/$(printf '0%.0s' {1..32})" | grep -c 'id="status-content"'
# 1: the same document for a missing share. 0 means the Function fell back to
# plain text because it could not fetch the document from the assets binding.
curl -s -X PATCH -D - -o /dev/null https://xsnapshot.app/api/snapshots | grep -i -E 'HTTP/|allow'
# 405 with Allow: POST
```

`_headers` sets the `install.sh` content type. Record the deployment id and
these results in `VERIFICATION.md` under `## Production release record`.

### Asset cache check (custom domain vs `*.pages.dev`)

Compare one CSS file on both hosts after a deploy:

```bash
curl -sI https://xsnapshot.app/assets/base.css | grep -i cache-control
curl -sI https://xsnapshot.pages.dev/assets/base.css | grep -i cache-control
```

Both hosts should answer `public, max-age=0, must-revalidate` (the `_headers`
value); they did on 2026-11-10 after the zone's Browser Cache TTL was set to
"Respect Existing Headers". If the custom domain answers `max-age=14400`, the
zone setting was changed back; record the two values and raise it with Joao
rather than changing the zone setting.

## 8. Rollback

- **Site code/assets:** Pages project → **Deployments** → pick the last good
  deployment → **Rollback**. Instant; no rebuild needed. For the first release
  the last good deployment is `87d732f3` (the previous product's static page,
  not built from this repo). For later releases the CLI path also works: check
  out the previous good commit and `npm run deploy` again.
- **Functions/config:** same rollback — each deployment carries its own
  Functions bundle and wrangler config hash.
- **R2 objects:** anonymous and owned snapshots live at different keys and
  have 30-day and 180-day expiry respectively. A matching delete token still
  works for either; an owner session can remove its own object via the same
  origin. An eleventh owned publication rotates the oldest list entry, expiry
  cleaning is best-effort, and a signed-in account delete removes listed
  matching owned objects. There is no anonymous bulk delete or list endpoint.
  Historic objects without expiry remain until explicitly deleted; the
  optional lifecycle rule described above would change that only if the owner
  chooses it. Rolling back code or deleting a user record is not a bucket
  rollback: it does not restore already removed objects or delete unlisted
  ones. Treat cleanup and deliberate deletion as irreversible.
- **Domain:** removing the custom domain in the dashboard stops serving it;
  DNS records Pages created can be deleted in the zone's DNS page. Both are
  Joao-only actions.

## 9. What must never happen from this repo

- No commits of tokens, `.dev.vars`, `CLOUDFLARE_*` credentials, or delete
  tokens. `.dev.vars` is gitignored — keep it that way.
- No `wrangler pages project delete`, no bucket deletion, no zone/DNS edits,
  no `wrangler.toml` route/zone changes without Joao.
- No merging of PRs without Joao's approval.
