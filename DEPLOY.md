# Deploying xsnapshot.app — go-live runbook

> **GATE: do not run any step in this file, merge a PR, or touch DNS /
> Cloudflare zone settings until Joao explicitly approves.** This is a standing
> rule for every deploy. The 2026-11-09 release was approved by Joao on
> 2026-11-09 (merge once CI is green, then deploy to production), and the
> 2026-11-10 polish release (PR #30) on 2026-11-10. This document
> exists so the go-live is a copy-paste checklist, not an improvisation.

Production target: **xsnapshot.app** (Joao owns the domain). Stack: Cloudflare
Pages (static `public/` + `functions/`) + one R2 bucket bound as `SNAPSHOTS`.
No secrets are required and none belong in the repo.

State as of 2026-11-10:

- Pages project `xsnapshot` exists: production branch `main`, not
  Git-connected (direct upload).
- Custom domains `xsnapshot.app` and `www.xsnapshot.app` are attached, plus
  `xsnapshot.pages.dev`. The zone is on Cloudflare. No DNS or zone change is
  needed to go live.
- Until the 2026-11-09 release the project served an older static page for a
  different product (deployment `87d732f3`, no Functions, no bindings). That
  deployment is the rollback target for the first release.
- Since 2026-11-10 production serves deployment `5d6ab984` (`main` at
  `a9afb0c`). Its rollback target is `6ab943b2` (`2ca8c8d`), the 2026-11-09
  release.
- R2 bucket `xsnapshot-snapshots` was created on 2026-11-09.
- Wrangler is authenticated on the owner's workstation; no credentials are in
  the repo.
- **Owner decision, open:** the zone's Browser Cache TTL is four hours, so the
  custom domain serves `/assets/*.css`, `/assets/*.js` and `/og.png` with
  `Cache-Control: public, max-age=14400, must-revalidate` even though
  `public/_headers` asks for `max-age=0, must-revalidate` (observed on
  production 2026-11-10; HTML is `max-age=0` and the same files on
  `*.pages.dev` are `max-age=0`). After a deploy a returning visitor can run
  new HTML with old CSS and old ES modules for up to four hours. The setting
  that makes the edge honour `_headers` is **Caching → Configuration → Browser
  Cache TTL → "Respect Existing Headers"**. It has not been changed; it is
  Joao's decision.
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

`*.pages.dev` should answer `public, max-age=0, must-revalidate` (the
`_headers` value). If the custom domain answers `max-age=14400`, the zone's
Browser Cache TTL is overriding the header; record the two values and raise the
owner decision above rather than changing the zone setting.

## 8. Rollback

- **Site code/assets:** Pages project → **Deployments** → pick the last good
  deployment → **Rollback**. Instant; no rebuild needed. For the first release
  the last good deployment is `87d732f3` (the previous product's static page,
  not built from this repo). For later releases the CLI path also works: check
  out the previous good commit and `npm run deploy` again.
- **Functions/config:** same rollback — each deployment carries its own
  Functions bundle and wrangler config hash.
- **R2 objects:** published snapshots are independent objects; deleting one
  requires its delete token (`DELETE /api/snapshots/:id`). There is no bulk
  delete surface. Bucket-level rollback is not a thing — objects are only
  removed deliberately. Retention is unchanged: objects stay until deleted with
  the token.
- **Domain:** removing the custom domain in the dashboard stops serving it;
  DNS records Pages created can be deleted in the zone's DNS page. Both are
  Joao-only actions.

## 9. What must never happen from this repo

- No commits of tokens, `.dev.vars`, `CLOUDFLARE_*` credentials, or delete
  tokens. `.dev.vars` is gitignored — keep it that way.
- No `wrangler pages project delete`, no bucket deletion, no zone/DNS edits,
  no `wrangler.toml` route/zone changes without Joao.
- No merging of PRs without Joao's approval.
