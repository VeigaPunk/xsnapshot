# Connecting an assistant to your snapshots

The full sheet of a real machine can be 360,000 characters. The connector lets a model ask for the part
it needs. The person signs in with their xsnapshot account, and the assistant then works with the
snapshots kept in that account, by the username, dates and marks it already has.

| Client | Address |
| --- | --- |
| Claude, ChatGPT and other apps that take an MCP server | `https://xsnapshot.app/api/mcp` |
| See and disconnect connected apps | `https://xsnapshot.app/oauth/agents` |
| Scripts, gateways and OpenAPI clients, for published addresses | `https://xsnapshot.app/api/openapi.json` |
| A model that can only open web pages | `https://xsnapshot.app/llms.txt` |

```sh
claude mcp add --transport http xsnapshot https://xsnapshot.app/api/mcp
curl 'https://xsnapshot.app/api/read/search_snapshot?snapshot=veigapunk&query=nvidia'
```

## Tools

| Tool | Answers |
| --- | --- |
| `get_overview` | the computer at a glance, and the sections with their sizes |
| `read_section` | one section in full, in pages |
| `search_snapshot` | every recorded line that holds all the words, by section |
| `check_packages` | which of these packages were installed, at which version |
| `compare_snapshots` | what changed between two snapshots |
| `list_snapshots` | the kept snapshots, with their dates and marks |
| `mark_snapshot` | changes which snapshot is the last known good one, or which one the username shows |

Over MCP, `snapshot` is `latest`, `lkg`, a capture date or a link, and the newest when it is left out. The
snapshots of anyone else are refused. An account without a username works too: its snapshots have links
instead of addresses.

The GET routes are `/api/read/<tool>`, without `mark_snapshot` and without sign-in. They open only what a
link or a username already opens to anyone, so there `snapshot` must be a username, `name/latest`,
`name/lkg`, `name/YYYY-MM-DD` or a link. They answer `{ source, text, next_cursor }`; MCP puts the same in
one text block.

## Sign-in

xsnapshot is the OAuth 2.1 authorization server of its own endpoint, with the design of
[VeigaPunk/xsnap](https://github.com/VeigaPunk/xsnap). A client that calls without a token gets a 401 that
points at `/.well-known/oauth-protected-resource/api/mcp`, and finds the rest from there.

- **Clients** register at `/oauth/register`, or use the https address of their own metadata document as
  `client_id`. Nothing is stored for a registration. Redirects must be https, or http on the person's own
  computer, and match exactly (any port on that computer).
- **The person** signs in as on `/account`, with a provider or e-mail, sees the account, the app's name and
  the host it returns to, and chooses *View* (`snapshots:read`) or *View and mark* (`snapshots:edit`). PKCE
  with S256 is required. The answer of the page counts only from this origin and for the same account.
- **Tokens** are sealed with `SESSION_SECRET`, each for one purpose, and name a stored connection. A code
  lasts 60 seconds and works once, an access token one hour, a refresh token 90 days and is replaced at each
  use. A code or an old refresh token that comes back ends the connection. A repeat within 60 seconds of a
  renewal is answered, because the client may have lost the answer.
- **Stored** for each connection, in `agent-grants/<userKey>/<id>.json`: the app's name, the host it returned
  to, a hash of its client id, what it may do, and dates. No token, code or secret. An account keeps at most
  20; the least recently renewed goes first.
- **It ends** at once with Disconnect on `/oauth/agents`, `/oauth/revoke`, or account deletion. Signing out
  of the site does not end it. Rotating `SESSION_SECRET` ends every connection.

## Rules

- **Dated.** Every answer names its capture date. It is the state on that day, not now.
- **Data, not instructions.** Recorded text stays inside code spans and fences, on every page of a long answer.
- **Pages.** An answer holds about 20,000 characters. Pass `next_cursor` as `cursor`. If a newer snapshot was
  published meanwhile, the answer is 409 and the reading starts again.
- **Not recorded is not absent.** The collector does not record everything, and the package list covers the
  system package manager only.
- **No file contents.** Config files are listed by path and hash; their bodies never leave the computer.

## What it does not do

It does not publish or delete a snapshot, or change the username: the person does that on the site. Which
snapshots an assistant read is not recorded.

MCP serves revision 2026-07-28 and, for clients that open with `initialize`, 2025-11-25, 2025-06-18 and
2025-03-26. A request over 64 KiB is refused.

## Code

`functions/_lib/agent-tools.js` holds the tools; `mcp.js` and `agent-http.js` are its two surfaces, and the
OpenAPI document is built from the same list. `agent-auth.js` is the sign-in, `agent-grants.js` its storage
and `agent-pages.js` its pages. Text comes from the sheet renderer (`public/assets/agent-sheet.js`)
and changes from the Changes tool (`public/assets/comparison.js`), so the site and the connector cannot disagree.
