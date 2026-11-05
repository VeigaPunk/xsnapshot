# xsnapshot

A last-known-good checkpoint of a PC: hardware, packages, config paths, and wiring. A record, not a disk image. Secrets, keys, and serials stay out.

Linux first. The collector lives in [VeigaPunk/xsnapshot-pc](https://github.com/VeigaPunk/xsnapshot-pc) (schema `xsnapshot/v1`). It writes `snapshot.json` and `REPORT.md` on the machine and uploads nothing. This repo is the website: a landing page, a browser viewer, and an optional unlisted share.

No accounts, snapshot diffs, or fleet dashboard in this version.

## Install the collector

```bash
curl -fsSL https://xsnapshot.app/install.sh | bash
```

The same script is `public/install.sh`. It clones `xsnapshot-pc` into `./xsnapshot-pc` (or `$XSNAPSHOT_DIR`) and runs `./bin/xsnapshot collect`. A snapshot that already exists for today is left alone. Set `XSNAPSHOT_FORCE=1` to recapture it.

Or run the collector from a checkout:

```bash
git clone https://github.com/VeigaPunk/xsnapshot-pc.git
cd xsnapshot-pc
./bin/xsnapshot collect
```

Read `snapshots/<date>/REPORT.md` before sharing anything. The allow-list is the privacy control. Redaction is the second line. Windows and macOS collectors are not in this version.

## Share a snapshot

Drop `data/snapshot.json` on the site. Rendering happens in the browser. Publish is separate: after the redaction preview, `POST /api/snapshots` stores that JSON and returns an unlisted id plus a delete token. The server stores the token only as a SHA-256 hash.

The viewer renders the `xsnapshot/v1` fields the collector writes: host, OS, hardware, storage, network, boot, desktop, services, packages, dev tools, docker, agents, config index, artifacts, privacy, and commands. Config file bodies stay in the local snapshot directory. They are not in `snapshot.json` and are not uploaded. An unknown `schema` is refused and not half-rendered.

`/view.html?demo=1` renders `public/fixtures/sample-snapshot.json`, a synthetic fixture, not a real machine.

## Local dev

Node 22 or newer.

```bash
npm install
npm test
npm run dev
```

Open http://127.0.0.1:8788. `wrangler pages dev` simulates the `SNAPSHOTS` R2 binding on this machine. It does not need a Cloudflare login and it does not create a remote bucket.

With the dev server running:

```bash
npm run smoke
```

## Deploy

Production host is **xsnapshot.app**. João owns that domain. Attach it in the Cloudflare dashboard when you are ready. This repo does not change DNS or Cloudflare zone settings.

```bash
npx wrangler r2 bucket create xsnapshot-snapshots
npx wrangler login
npm run deploy
```

`wrangler.toml` binds the bucket as `SNAPSHOTS`. No secrets belong in the repo. `npm run deploy` is `wrangler pages deploy --project-name xsnapshot`.

Objects stay until someone deletes them with the token. There is no list endpoint and no account.

## HTTP contract

| Request | Result |
|---|---|
| `POST /api/snapshots` | Body is `snapshot.json` (`application/json`, max 8 MiB). `201` returns `{ id, path, delete_token, delete_path }`. The stored object is the request body, unchanged. |
| `GET /s/:id` | HTML viewer with that JSON embedded. Unlisted, `noindex`. |
| `GET /api/snapshots/:id` | The stored JSON. |
| `DELETE /api/snapshots/:id` | `Authorization: Bearer <delete_token>` or `X-Delete-Token`. `200` `{ deleted: true }`. |
| `DELETE /s/:id` | Same delete. |
| `GET /api/snapshots` | `405`. There is no index. |

`id` is 32 hex characters (128 random bits). A wrong or missing token is `401`. An unknown id is `404`.

Rejected publishes: invalid JSON, schema other than `xsnapshot/v1`, missing required keys, a private-key block, or a body over 8 MiB. The 8 MiB cap is a single-request limit, not a quota. The required keys match the collector's JSON check: `schema`, `snapshot_id`, `captured_at`, `host`, `os`, `hardware`, `storage`, `desktop`, `packages`, `config_index`, `artifacts`, `privacy`.

`xsnapshot validate` in the collector repo also seals the snapshot directory. This site cannot do that check, because v0 never receives those files.

## Handoff

`PLAN.md` is the v0 plan, the shipped-vs-contract gap list, and the open questions. `DEPLOY.md` is the go-live runbook — merge, deploy, and DNS all wait for Joao. `AGENTS.md` records agent rules for this repo.

## License

MIT. See [LICENSE](LICENSE).
