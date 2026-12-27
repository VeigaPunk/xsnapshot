import { renderSheet } from "../../public/assets/agent-sheet.js";
import { compareSnapshots } from "../../public/assets/comparison.js";
import { isSnapshotId } from "../../public/assets/schema.js";
import { captureDay } from "../../public/assets/username.js";
import { addressPath, parseName, parseSelector, resolveAddress, resolveOwned, storedCaptureDay } from "./addresses.js";
import { fence, inline } from "../../public/assets/agent-sheet-format.js";
import { findSnapshot } from "./store.js";
import { claimHolder } from "./usernames.js";
import { readUserRecord, setUserPins } from "./users.js";

/** The tools behind both agent surfaces.
 *
 * - MCP (`mcp.js`) always acts for a signed-in person, `owner` below: every tool works on
 *   the snapshots that account keeps, and on no one else's.
 * - The plain GET routes with their OpenAPI description (`agent-http.js`) have no owner.
 *   They only read what `/s/<id>` and the username addresses already serve to anyone.
 *
 * `owner` is `{ userKey, canEdit, username, record }` from `authenticate` in agent-auth.js. */

/** Characters of one answer, about 7,000 tokens. A full sheet can be 50 times that. */
export const PAGE_CHARS = 20_000;
const MAX_QUERY = 200;
const MAX_NAMES = 100;

/** Section names an agent asks for, by the heading `renderSheet` prints. */
export const SECTIONS = {
  "at a glance": "overview", notes: "notes", hardware: "hardware", "operating system and boot": "system",
  storage: "storage", network: "network", services: "services", desktop: "desktop", "development tools": "development",
  containers: "containers", "agent tooling": "agents", packages: "packages", "config files": "configs",
  "commands the collector ran": "commands", privacy: "privacy", artifacts: "artifacts", "other fields": "other",
};
const SECTION_NAMES = Object.values(SECTIONS);

/** A mistake the caller can read and correct. */
export class ToolError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

// ---------- which snapshot ----------

/** `{ id }` or `{ name, selector }` for anything a person may paste: a username,
 * `name/latest`, `name/lkg`, `name/2026-11-10`, a snapshot id, or a link to any of these. */
export function parseReference(value, origin, owner = null) {
  let text = String(value ?? "").trim();
  if (/^https?:\/\//i.test(text) || /^(?:www\.)?xsnapshot\.app\//i.test(text)) {
    let url;
    try { url = new URL(/^https?:/i.test(text) ? text : `https://${text}`); } catch { throw badReference(); }
    if (![new URL(origin).hostname, "xsnapshot.app", "www.xsnapshot.app"].includes(url.hostname)) throw badReference();
    text = url.pathname;
  }
  const parts = text.replace(/^@/, "").split("/").filter(Boolean);
  if (!parts.length && owner) return { name: owner.username, selector: "latest" };
  if (!parts.length) throw new ToolError("Say which snapshot: a username such as veigapunk, a username and date such as veigapunk/2026-11-10, or an xsnapshot.app link.");
  const last = parts.at(-1).replace(/\.md$/, "");
  if (isSnapshotId(last) && (parts.length === 1 || ["s", "api/snapshots"].includes(parts.slice(0, -1).join("/")))) return { id: last };
  if (parts.length === 1 && owner) {
    const selector = parseSelector(parts[0]);
    if (selector) return { name: owner.username, selector: selector.selector };
  }
  const name = parseName(parts[0]);
  const selector = parts.length === 2 ? parseSelector(parts[1]) : { selector: "front" };
  if (!name || !selector || parts.length > 2) throw badReference();
  if (owner && name.name !== owner.username) throw notYours();
  return { name: name.name, selector: selector.selector };
}

const badReference = () => new ToolError("That is not a snapshot. Use a username, username/latest, username/lkg, username/YYYY-MM-DD, or an xsnapshot.app link.");
const notYours = () => new ToolError("This connection reaches only the snapshots kept in the signed-in account. list_snapshots shows them.", 403);
const notFound = () => new ToolError("Snapshot not found. It may have expired, been deleted, or the name or date may be wrong. list_snapshots shows the kept dates.", 404);

async function load(context, value) {
  const { bucket, owner } = context;
  const reference = parseReference(value, context.origin, owner);
  let found, id = reference.id, path = `/s/${id}`;
  if (id) {
    found = await findSnapshot(bucket, id);
    if (found && owner && !(found.owned && found.object.customMetadata?.owner === owner.userKey)) throw notYours();
  } else if (owner) {
    ({ found, id } = await resolveOwned(bucket, owner.userKey, owner.record, reference.selector));
    // An account without a username has no addresses, only links.
    path = reference.name ? addressPath(reference.name, reference.selector) : `/s/${id}`;
  } else {
    ({ found, id } = await resolveAddress(bucket, reference.name, reference.selector));
    path = addressPath(reference.name, reference.selector);
  }
  if (!found) throw notFound();
  return { id, path, expiresAt: found.expiresAt, data: JSON.parse(await found.object.text()) };
}

const sheetOf = (context, snapshot) => renderSheet(snapshot.data, { id: snapshot.id, origin: context.origin, path: snapshot.path, expiresAt: snapshot.expiresAt || "" });

/** Where every answer comes from, so a model can date and cite it. */
const sourceOf = (context, snapshot) => ({
  url: `${context.origin}${snapshot.path}`,
  permalink: `${context.origin}/s/${snapshot.id}`,
  captured_at: snapshot.data.captured_at,
  expires_at: snapshot.expiresAt,
});

// ---------- text ----------

/** Yields each line with its offset and the fence it is inside. Snapshot text
 * can hold lines that look like headings; those are always inside a fence. */
function* fencedLines(text) {
  let open = "", at = 0;
  for (const line of text.split("\n")) {
    const ticks = /^`{3,}/.exec(line)?.[0] ?? "";
    const delimiter = open ? line === open : ticks !== "" && line === `${ticks}text`;
    yield { line, at, open, delimiter };
    if (delimiter) open = open ? "" : ticks;
    at += line.length + 1;
  }
}

/** The sheet cut at its `##` headings: `{ name, title, text }`. The link header before the first is left out. */
export function splitSections(sheet) {
  const cuts = [];
  for (const { line, at, open } of fencedLines(sheet)) {
    if (!open && line.startsWith("## ")) cuts.push({ title: line.slice(3), at });
  }
  return cuts.map(({ title, at }, index) => ({
    name: SECTIONS[title.replace(/ \(\d+\)$/, "").toLowerCase()] ?? "other",
    title,
    text: sheet.slice(at, cuts[index + 1]?.at).trimEnd(),
  }));
}

/** One page of `text`, cut at a line end. A cursor names what it pages through, so
 * a newer publication behind the same address cannot be mixed into an older one. */
export function paginate(text, cursor, tag, limit = PAGE_CHARS) {
  let start = 0;
  if (cursor) {
    const match = /^([a-z0-9]+)\.(\d{1,9})$/.exec(String(cursor));
    if (!match) throw new ToolError("cursor must be the next_cursor of the previous answer.");
    if (match[1] !== tag) throw new ToolError("The snapshot or the question changed since the previous page. Start again without cursor.", 409);
    start = Number(match[2]);
    if (start >= text.length) throw new ToolError("There is nothing after this cursor.");
  }
  let end = text.length;
  if (end - start > limit) {
    const newline = text.lastIndexOf("\n", start + limit);
    end = newline > start ? newline + 1 : start + limit;
  }
  // A page that begins or ends inside a fence gets its own, so recorded text always reads as data.
  let before = "", after = "";
  for (const { at, open } of fencedLines(text)) {
    if (at <= start) before = open;
    if (at > end) break;
    after = open;
  }
  const page = text.slice(start, end).replace(/\n$/, "");
  return {
    text: `${before ? `${before}text\n` : ""}${page}${after && end < text.length ? `\n${after}` : ""}`,
    next: end < text.length ? `${tag}.${end}` : null,
  };
}

/** A short tag of the snapshot and the question for cursors. FNV-1a: it guards against mix-ups, not attackers. */
function tagOf(...parts) {
  let hash = 0x811c9dc5;
  for (const char of JSON.stringify(parts)) hash = Math.imul(hash ^ char.codePointAt(0), 0x01000193) >>> 0;
  return hash.toString(36);
}

const words = value => String(value).split(/[\s,]+/).filter(Boolean);

// ---------- tools ----------

const MINE = "`latest`, `lkg` (last known good), a capture date such as `2026-11-10`, or its link.";
/** With an owner, `mine` replaces the description and the newest snapshot is the default, unless `needed`. */
const SNAPSHOT = {
  type: "string", maxLength: 300,
  mine: `Which of your snapshots: ${MINE} Leave it out for the newest.`,
  description: "Which snapshot: a username (`veigapunk`), `veigapunk/latest`, `veigapunk/lkg` (last known good), `veigapunk/2026-11-10`, or any xsnapshot.app link.",
};
const CURSOR = { type: "string", maxLength: 40, description: "`next_cursor` of the previous answer. Keep the other parameters the same." };

export const TOOLS = [
  {
    name: "get_overview", title: "PC at a glance",
    description: "Start here. The computer at a glance (CPU, memory, GPU, disks, OS, kernel, desktop, package counts), the capture date, and the sections that read_section can open with their sizes.",
    properties: { snapshot: SNAPSHOT }, required: ["snapshot"],
    async run(context, args) {
      const snapshot = await load(context, args.snapshot);
      const sections = splitSections(sheetOf(context, snapshot));
      const list = sections.filter(item => item.name !== "overview")
        .map(item => `- ${item.name}: ${item.title}, ${Math.max(1, Math.round(item.text.length / 1000))}k characters`);
      const glance = sections.find(item => item.name === "overview")?.text ?? "";
      return { source: sourceOf(context, snapshot), text: `${glance}\n\n## Sections for read_section\n${list.join("\n")}` };
    },
  },
  {
    name: "read_section", title: "Read one section",
    description: "Read one part of the snapshot in full: hardware, system (OS and boot), storage, network, services, desktop (monitors, key bindings), development (tools and versions), containers, agents (AI tooling), packages, configs (paths and hashes, never file contents), and others that get_overview lists. Long sections come in pages.",
    properties: { snapshot: SNAPSHOT, section: { type: "string", enum: SECTION_NAMES, description: "Section name." }, cursor: CURSOR },
    required: ["snapshot", "section"],
    async run(context, args) {
      const snapshot = await load(context, args.snapshot);
      const sections = splitSections(sheetOf(context, snapshot));
      const text = sections.filter(item => item.name === args.section).map(item => item.text).join("\n\n");
      if (!text) throw new ToolError(`This snapshot has no ${args.section} section. It has: ${[...new Set(sections.map(item => item.name))].join(", ")}.`, 404);
      const page = paginate(text, args.cursor, tagOf(snapshot.id, args.section));
      return { source: sourceOf(context, snapshot), text: page.text, next_cursor: page.next };
    },
  },
  {
    name: "search_snapshot", title: "Search a snapshot",
    description: "Find every recorded line that holds all the given words, in any letter case, grouped by section. Good for a program, driver, device, service, port, key binding or config path.",
    properties: {
      snapshot: SNAPSHOT,
      query: { type: "string", minLength: 1, maxLength: MAX_QUERY, description: "Words that must all occur in the same line." },
      section: { type: "string", enum: SECTION_NAMES, description: "Search only this section." },
      cursor: CURSOR,
    },
    required: ["snapshot", "query"],
    async run(context, args) {
      const wanted = args.query.toLowerCase().split(/\s+/).filter(Boolean);
      if (!wanted.length) throw new ToolError("query must hold at least one word.");
      const snapshot = await load(context, args.snapshot);
      const blocks = [];
      let count = 0;
      for (const { name, text } of splitSections(sheetOf(context, snapshot))) {
        if (args.section && args.section !== name) continue;
        const hits = [];
        for (const { line, delimiter } of fencedLines(text)) {
          const lower = line.toLowerCase();
          if (!delimiter && wanted.every(word => lower.includes(word))) hits.push(line);
        }
        count += hits.length;
        if (hits.length) blocks.push(`### ${name} (${hits.length})\n${fence(hits.join("\n"))}`);
      }
      const head = `${count} matching ${count === 1 ? "line" : "lines"}${args.section ? ` in ${args.section}` : ""}.`;
      const body = count ? `${head}\n\n${blocks.join("\n\n")}` : `${head} Not recorded is not proof of absence: the collector does not record everything.`;
      const page = paginate(body, args.cursor, tagOf(snapshot.id, wanted, args.section ?? ""));
      return { source: sourceOf(context, snapshot), text: page.text, next_cursor: page.next };
    },
  },
  {
    name: "check_packages", title: "Check packages",
    description: "Say for each package name whether it was installed, at which version, and whether it was explicitly installed or foreign (AUR). Similar names are offered for a miss.",
    properties: { snapshot: SNAPSHOT, names: { type: "string", minLength: 1, maxLength: 4000, description: `Exact package names, separated by spaces or commas, at most ${MAX_NAMES}.` } },
    required: ["snapshot", "names"],
    async run(context, args) {
      const names = [...new Set(words(args.names))];
      if (!names.length || names.length > MAX_NAMES) throw new ToolError(`Give 1 to ${MAX_NAMES} package names.`);
      const snapshot = await load(context, args.snapshot);
      const packages = snapshot.data.packages;
      const index = key => new Map((Array.isArray(packages[key]) ? packages[key] : []).filter(item => typeof item === "string")
        .map(item => { const [name, ...version] = item.trim().split(/\s+/); return [name, version.join(" ")]; }));
      const all = index("all"), explicit = index("explicit"), foreign = index("foreign");
      if (!all.size) throw new ToolError("This snapshot has no package inventory, so nothing can be said about installed packages. Try search_snapshot.", 404);
      const lines = names.map(name => {
        if (all.has(name)) {
          const marks = [explicit.has(name) && "explicit", foreign.has(name) && "foreign"].filter(Boolean);
          return `- ${inline(name)}: installed, ${all.get(name) ? inline(all.get(name)) : "version not recorded"}${marks.length ? ` (${marks.join(", ")})` : ""}`;
        }
        const similar = [...all.keys()].filter(other => other.includes(name.toLowerCase())).slice(0, 5);
        return `- ${inline(name)}: not in the package list${similar.length ? `; similar: ${similar.map(inline).join(", ")}` : ""}`;
      });
      return { source: sourceOf(context, snapshot), text: `${lines.join("\n")}\n\nThe list covers the system package manager only. Tools from npm, pip, cargo, Flatpak or a script are found with search_snapshot.` };
    },
  },
  {
    name: "compare_snapshots", title: "Compare two snapshots",
    description: "What changed between two snapshots: system facts, packages added, removed or updated, and config files whose hash differs. Use it for \"it worked last month\".",
    properties: {
      before: { ...SNAPSHOT, mine: `The older of your snapshots. ${MINE}`, needed: true, description: `The older snapshot. ${SNAPSHOT.description}` },
      after: { ...SNAPSHOT, mine: `The newer of your snapshots. ${MINE}`, needed: true, description: `The newer snapshot. ${SNAPSHOT.description}` },
      packages: { type: "string", enum: ["all", "explicit", "foreign"], default: "all", description: "Which package list to compare." },
      cursor: CURSOR,
    },
    required: ["before", "after"],
    async run(context, args) {
      const before = await load(context, args.before), after = await load(context, args.after);
      const kind = args.packages ?? "all";
      const result = compareSnapshots(before.data, after.data, { packageKind: kind });
      const counts = (title, side) => side.available
        ? `- ${title}: ${["added", "removed", "changed", "not-comparable"].map(status => `${side.rows.filter(row => row.status === status).length} ${status}`).join(", ")}, ${side.unchanged} unchanged`
        : `- ${title}: not comparable, a list is missing or unreadable`;
      const out = [
        `Before: ${inline(result.beforeDate)}. After: ${inline(result.afterDate)}.`,
        ...(before.id === after.id ? ["Both are the same snapshot."] : []),
        ...(result.reversedDates ? ["The first snapshot is newer than the second: added and removed read backwards."] : []),
        "", counts(`Packages (${kind})`, result.packages), counts("Config files", result.configs),
      ];
      const changed = result.system.filter(row => row.status === "changed");
      out.push("", "### System", changed.length ? fence(changed.map(row => `${row.name}: ${row.before} -> ${row.after}`).join("\n")) : "No difference in the compared facts.");
      for (const [title, side] of [["Packages", result.packages], ["Config files", result.configs]]) {
        for (const status of ["changed", "added", "removed", "not-comparable"]) {
          const rows = side.rows.filter(row => row.status === status);
          if (!rows.length) continue;
          const detail = row => title === "Config files" ? "" : status === "added" ? ` ${row.after}` : status === "removed" ? ` ${row.before}` : ` ${row.before} -> ${row.after}`;
          out.push("", `### ${title} ${status} (${rows.length})`, fence(rows.map(row => `${row.name}${detail(row)}`).join("\n")));
        }
      }
      out.push("", result.limits);
      const page = paginate(out.join("\n"), args.cursor, tagOf(before.id, after.id, kind));
      return { source: { before: sourceOf(context, before), after: sourceOf(context, after) }, text: page.text, next_cursor: page.next };
    },
  },
  {
    name: "list_snapshots", title: "List kept snapshots",
    description: "The kept snapshots by capture date, newest first, with the address of each and its marks. Pass two of them to compare_snapshots.",
    properties: { username: { publicOnly: true, type: "string", maxLength: 100, description: "Username on xsnapshot.app, such as veigapunk." } },
    required: ["username"],
    async run(context, args) {
      if (context.owner) return listOwn(context);
      const reference = parseReference(args.username, context.origin);
      if (!reference.name) throw new ToolError("An unlisted link belongs to one snapshot and does not show others. Give a username.");
      const { name } = reference;
      const holder = await claimHolder(context.bucket, name);
      const record = holder && (await readUserRecord(context.bucket, holder))?.record;
      if (!record || record.username !== name) throw new ToolError("No snapshots are published under that username.", 404);
      // One line for each day that `/<name>/<day>` already answers for, and no unlisted link of an older capture of that day.
      const days = new Set();
      for (const entry of record.snapshots) days.add(captureDay(entry) || await storedCaptureDay(context.bucket, entry.id));
      const lines = [];
      for (const day of [...days].filter(Boolean).sort().reverse()) {
        const { found, id } = await resolveAddress(context.bucket, name, day);
        if (!found) continue;
        const marks = [id === record.pins.lkg && "last known good", id === record.pins.front && "shown at the username's root"].filter(Boolean);
        lines.push(`- ${name}/${day}${marks.length ? ` (${marks.join(", ")})` : ""}: ${context.origin}/${name}/${day}`);
      }
      return { source: { url: `${context.origin}/${name}` }, text: lines.length ? lines.join("\n") : "This username keeps no snapshot now." };
    },
  },
  {
    name: "mark_snapshot", title: "Mark a snapshot", edit: true,
    description: "Change which snapshot is the last known good one, or which one the person's public username address shows. Do it only when they ask for it. Without a mark, both follow the newest snapshot. Nothing else about a snapshot changes, and marking another one undoes it.",
    properties: {
      mark: { type: "string", enum: ["last_known_good", "shown_at_username"], description: "`last_known_good` is what `lkg` means in every tool. `shown_at_username` is what xsnapshot.app/<username> opens." },
      snapshot: { type: "string", maxLength: 300, description: "The snapshot to mark: `latest`, a capture date such as `2026-11-10`, or its link. `none` removes the mark." },
    },
    required: ["mark", "snapshot"],
    async run(context, args) {
      const { bucket, owner, origin } = context;
      const pin = args.mark === "last_known_good" ? "lkg" : "front";
      const target = args.snapshot === "none" ? null : await load(context, args.snapshot);
      const result = await setUserPins(bucket, { userKey: owner.userKey, provider: "" }, { [pin]: target?.id ?? null });
      if (result.error) throw notFound();
      const before = owner.record.pins[pin], label = pin === "lkg" ? "Last known good" : "Shown at the username";
      const name = async id => id ? `${await dayOf(bucket, owner.record.snapshots.find(entry => entry.id === id) ?? { id }) || "date not recorded"} (${origin}/s/${id})` : "not marked, so the newest";
      return {
        source: target ? sourceOf(context, target) : { url: owner.username ? `${origin}/${owner.username}` : `${origin}/account` },
        text: `${label} was: ${await name(before)}.\n${label} is now: ${await name(result.record.pins[pin])}.`,
      };
    },
  },
];

/** What anyone may call without signing in. */
export const PUBLIC_TOOLS = TOOLS.filter(tool => !tool.edit);

const dayOf = async (bucket, entry) => captureDay(entry) || await storedCaptureDay(bucket, entry.id);

/** Every snapshot the account keeps, also two of one day and those of an account without a username. */
async function listOwn({ bucket, origin, owner }) {
  const { record, username, userKey } = owner, lines = [], days = new Set();
  for (const entry of record.snapshots) {
    const found = await findSnapshot(bucket, entry.id);
    if (!found?.owned || found.object.customMetadata?.owner !== userKey) continue;
    const day = await dayOf(bucket, entry);
    const marks = [entry.id === record.pins.lkg && "last known good", username && entry.id === record.pins.front && "shown at the username"].filter(Boolean);
    // A day's address answers for its newest publication; an earlier one of that day has only its link.
    const address = username && day && !days.has(day) ? `, ${origin}/${username}/${day}` : "";
    days.add(day);
    lines.push({ day, text: `- ${day || "date not recorded"}${entry.host ? `, ${inline(entry.host)}` : ""}${marks.length ? ` (${marks.join(", ")})` : ""}: ${origin}/s/${entry.id}${address}` });
  }
  lines.sort((a, b) => b.day.localeCompare(a.day));
  return {
    source: { url: username ? `${origin}/${username}` : `${origin}/account` },
    text: lines.length ? lines.map(line => line.text).join("\n") : `This account keeps no snapshot yet. ${origin}/ explains how to publish one while signed in.`,
  };
}

/** The JSON Schema of a tool's arguments, for a signed-in person or for anyone. */
export function inputSchema(tool, signedIn = false) {
  const properties = {}, required = [];
  for (const [key, { mine, needed, publicOnly, ...schema }] of Object.entries(tool.properties)) {
    if (publicOnly && signedIn) continue;
    properties[key] = signedIn && mine ? { ...schema, description: mine } : schema;
    if (tool.required.includes(key) && !(signedIn && mine && !needed)) required.push(key);
  }
  return { type: "object", properties, required, additionalProperties: false };
}

function checkArguments(tool, args, signedIn) {
  const schema = inputSchema(tool, signedIn);
  for (const key of Object.keys(args)) if (!Object.hasOwn(schema.properties, key)) throw new ToolError(`Unknown parameter ${key.slice(0, 40)}. ${tool.name} takes ${Object.keys(schema.properties).join(", ") || "none"}.`);
  const clean = {};
  for (const [key, rule] of Object.entries(schema.properties)) {
    const value = args[key];
    if (value === undefined || value === null || value === "") {
      if (schema.required.includes(key)) throw new ToolError(`${key} is required. ${rule.description}`);
      continue;
    }
    if (typeof value !== "string") throw new ToolError(`${key} must be a string.`);
    if (value.length > (rule.maxLength ?? 300)) throw new ToolError(`${key} is too long.`);
    if (rule.enum && !rule.enum.includes(value)) throw new ToolError(`${key} must be one of ${rule.enum.join(", ")}.`);
    clean[key] = value;
  }
  return clean;
}

/** Runs a tool. `{ source, text, next_cursor }`; throws ToolError for what the caller can correct. */
export async function runTool(tool, args, { bucket, origin, owner = null }) {
  if (tool.edit && !owner?.canEdit) throw new Error("not permitted");
  const result = await tool.run({ bucket, origin, owner }, checkArguments(tool, args, owner !== null));
  return { source: result.source, text: result.text, next_cursor: result.next_cursor ?? null };
}
