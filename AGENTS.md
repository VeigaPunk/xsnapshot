# Agent notes — xsnapshot

- Local Devin runs `swe-2-flash-max` with bypass permissions; use at most 6
  subagents, and only for genuinely parallel work.
- Do **not** merge PRs, deploy to production, or change DNS / Cloudflare zone
  settings. All of those wait for Joao — `DEPLOY.md` is the gated runbook.
- The `xsnap` bot owns `VeigaPunk/xsnap` only. Stay inside `VeigaPunk/xsnapshot`.
- Collector code lives in `VeigaPunk/xsnapshot-pc`; this repo is the website.
  Schema of record: `xsnapshot/v1` (`public/assets/schema.js`).
- Verify with `npm test` (Node ≥ 22 recommended; tests also run on Node 20)
  and, when touching Functions or pages, `npm run dev` + `npm run smoke`.
- No secrets in the repo. `.dev.vars`, tokens, and `CLOUDFLARE_*` env vars stay
  out of git.
