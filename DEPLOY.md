# Deploying xsnapshot.app — go-live runbook

> **GATE: do not run any step in this file, merge the PR, or touch DNS /
> Cloudflare zone settings until Joao explicitly approves.** This document
> exists so the go-live is a copy-paste checklist, not an improvisation.
> Nothing here has been executed against the production account yet.

Production target: **xsnapshot.app** (Joao owns the domain). Stack: Cloudflare
Pages (static `public/` + `functions/`) + one R2 bucket bound as `SNAPSHOTS`.
No secrets are required and none belong in the repo.

## 0. Prerequisites

- Node.js **≥ 22** (`engines` in `package.json`; wrangler refuses older).
- A Cloudflare account with access to the `xsnapshot.app` zone.
- `npm ci` run in the repo root.

```bash
node --version   # must be >= v22
npm ci
```

## 1. Authenticate wrangler

```bash
npx wrangler login
```

Alternative for CI/automation: set `CLOUDFLARE_API_TOKEN` (and optionally
`CLOUDFLARE_ACCOUNT_ID`) in the environment — never commit them.

## 2. Create the R2 bucket (once)

```bash
npx wrangler r2 bucket create xsnapshot-snapshots
```

Verify:

```bash
npx wrangler r2 bucket list | grep xsnapshot-snapshots
```

The binding already exists in `wrangler.toml`:

```toml
[[r2_buckets]]
binding = "SNAPSHOTS"
bucket_name = "xsnapshot-snapshots"
```

`wrangler.toml` is the source of truth for the Pages project config
(`pages_build_output_dir = "public"` + the binding above). `wrangler pages
deploy` uploads its hash, so dashboard settings follow the file.

## 3. Create the Pages project (once)

```bash
npx wrangler pages project create xsnapshot --production-branch main
```

(`wrangler pages deploy` can also create the project interactively, but the
explicit command keeps go-live non-interactive and deterministic.)

## 4. Deploy

From the repo root, on `main`, after the PR is merged:

```bash
git checkout main && git pull
npm run deploy
# equivalent to: npx wrangler pages deploy --project-name xsnapshot
# (directory defaults to pages_build_output_dir = "public" from wrangler.toml)
```

First deploy gives a `*.pages.dev` URL — verify the site works there **before**
attaching the domain:

```bash
curl -s https://xsnapshot.pages.dev/ | head        # landing HTML
curl -s -X POST https://xsnapshot.pages.dev/api/snapshots \
  -H 'content-type: application/json' \
  -d @public/fixtures/sample-snapshot.json          # expect 201 + id/token
```

If the POST returns `binding_missing`, the R2 binding did not apply — check
**Pages project → Settings → Functions → R2 bucket bindings** and confirm
`SNAPSHOTS → xsnapshot-snapshots` is present (dashboard is the fallback place
to add it; wrangler.toml should have done it).

## 5. Attach xsnapshot.app (dashboard, after Joao approves)

Pages project → **Custom domains** → **Set up a custom domain** → enter
`xsnapshot.app` → continue. Because the zone is on Cloudflare, it validates
and writes the DNS records automatically.

### Expected DNS records (document only — do not hand-edit)

When the zone lives in the same Cloudflare account, Pages manages these for
you; listing them here is for verification, not manual entry:

| Type | Name | Target | Notes |
|---|---|---|---|
| CNAME | `xsnapshot.app` (apex) | `xsnapshot.pages.dev` | Cloudflare flattens the apex CNAME automatically. |
| CNAME | `www` | `xsnapshot.pages.dev` | Only if `www` is also attached as a custom domain — see open question in PLAN.md. |

If the domain's DNS were ever moved off Cloudflare, apex could not be a plain
CNAME — that is a zone decision for Joao, not something to improvise.

`www.xsnapshot.app`: **undecided** (PLAN.md open question). Either attach it
as a second custom domain (serves the same site) or leave it unattached. Do
not create records for it until Joao picks.

## 6. Post-attach verification

```bash
curl -sI https://xsnapshot.app/ | head -5          # 200, HTML
curl -s https://xsnapshot.app/robots.txt           # Disallow /s/ /api/
curl -s -X POST https://xsnapshot.app/api/snapshots \
  -H 'content-type: application/json' \
  -d @public/fixtures/sample-snapshot.json         # 201 { id, path, delete_token, ... }
# open https://xsnapshot.app/s/<id> in a browser — viewer renders, noindex
# DELETE it again with the token to leave no test object behind:
curl -s -X DELETE -H "Authorization: Bearer <delete_token>" \
  https://xsnapshot.app/api/snapshots/<id>
```

Also confirm `https://xsnapshot.app/install.sh` serves `text/plain` and
`bash -n` accepts it (`_headers` sets the content type).

## 7. Rollback

- **Site code/assets:** Pages project → **Deployments** → pick the last good
  deployment → **Rollback**. Instant; no rebuild needed. Equivalent CLI path:
  check out the previous good commit and `npm run deploy` again.
- **Functions/config:** same rollback — each deployment carries its own
  Functions bundle and wrangler config hash.
- **R2 objects:** published snapshots are independent objects; deleting one
  requires its delete token (`DELETE /api/snapshots/:id`). There is no bulk
  delete surface. Bucket-level rollback is not a thing — objects are only
  removed deliberately.
- **Domain:** removing the custom domain in the dashboard stops serving it;
  DNS records Pages created can be deleted in the zone's DNS page. Both are
  Joao-only actions.

## 8. What must never happen from this repo

- No commits of tokens, `.dev.vars`, `CLOUDFLARE_*` credentials, or delete
  tokens. `.dev.vars` is gitignored — keep it that way.
- No `wrangler pages project delete`, no bucket deletion, no zone/DNS edits,
  no `wrangler.toml` route/zone changes without Joao.
- No merging of PRs — merge is Joao's call.
