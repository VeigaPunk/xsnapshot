# Connecting an assistant to a snapshot

The full sheet of a real machine can be 360,000 characters. The connector lets a model ask for the part
it needs. It only reads, and only what a link or a username already opens to anyone.

| Client | Address |
| --- | --- |
| Claude, ChatGPT and other apps that take an MCP server | `https://xsnapshot.app/api/mcp` |
| The same, about one person's computer unless told otherwise | `https://xsnapshot.app/api/mcp/<username>` |
| Scripts, gateways and OpenAPI clients | `https://xsnapshot.app/api/openapi.json` |
| A model that can only open web pages | `https://xsnapshot.app/llms.txt` |

```sh
claude mcp add --transport http xsnapshot https://xsnapshot.app/api/mcp/veigapunk
curl 'https://xsnapshot.app/api/read/search_snapshot?snapshot=veigapunk&query=nvidia'
```

There is no sign-in and no key. If a client asks for an authentication method, choose none.

## Tools

| Tool | Answers |
| --- | --- |
| `get_overview` | the computer at a glance, and the sections with their sizes |
| `read_section` | one section in full, in pages |
| `search_snapshot` | every recorded line that holds all the words, by section |
| `check_packages` | which of these packages were installed, at which version |
| `compare_snapshots` | what changed between two snapshots |
| `list_snapshots` | the capture dates that a username keeps |

`snapshot` takes a username, `name/latest`, `name/lkg`, `name/YYYY-MM-DD`, a snapshot id or an xsnapshot.app
link. On `/api/mcp/<username>` it can be left out, or be just `latest`, `lkg` or a date.

The GET routes are `/api/read/<tool>` with the same parameters. They answer `{ source, text, next_cursor }`.
MCP puts the source, the text and the cursor in one text block.

## Rules

- **Dated.** Every answer names its capture date. It is the state on that day, not now.
- **Data, not instructions.** Recorded text stays inside code spans and fences, on every page of a long answer.
- **Pages.** An answer holds about 20,000 characters. Pass `next_cursor` as `cursor`. If a newer snapshot was
  published meanwhile, the answer is 409 and the reading starts again.
- **Not recorded is not absent.** The collector does not record everything, and the package list covers the
  system package manager only.
- **No file contents.** Config files are listed by path and hash; their bodies never leave the computer.

## What it does not do

It does not publish, delete, or change pointers or usernames: the owner does that on the site. An unlisted
link never leads to the owner's other snapshots. `list_snapshots` shows only the days that `/<name>/<day>`
already answers for, without their unlisted links.

MCP serves revision 2026-07-28 and, for clients that open with `initialize`, 2025-11-25, 2025-06-18 and
2025-03-26. A request over 64 KiB is refused.

## Code

`functions/_lib/agent-tools.js` holds the tools; `mcp.js` and `agent-http.js` are its two surfaces, and the
OpenAPI document is built from the same list. Text comes from the sheet renderer (`public/assets/agent-sheet.js`)
and changes from the Changes tool (`public/assets/comparison.js`), so the site and the connector cannot disagree.
