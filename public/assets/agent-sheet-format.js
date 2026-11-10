// Markdown-safety primitives and the generic renderer for the agent sheet.
// Snapshot values are data: they only ever reach the output through inline() or fence().

const CONTROL = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g;
const CONTROL_KEEP_NEWLINE = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u2028\u2029]/g;

/** Longest run of backticks in text, 0 when there is none. */
function longestRun(text, char) {
  let longest = 0;
  let run = 0;
  for (const c of text) {
    run = c === char ? run + 1 : 0;
    if (run > longest) longest = run;
  }
  return longest;
}

/** Single-line value as a CommonMark code span, or a plain word for null/empty. */
export function inline(value) {
  if (value === null) return "(null)";
  if (value === undefined) return "";
  const text = String(value).replace(/\t/g, " ").replace(CONTROL, "");
  if (text === "") return "(empty)";
  const ticks = "`".repeat(longestRun(text, "`") + 1);
  const pad = text.startsWith("`") || text.endsWith("`") || text.startsWith(" ") || text.endsWith(" ") ? " " : "";
  return `${ticks}${pad}${text}${pad}${ticks}`;
}

/** Single scan: no quadratic backtracking on a newline run followed by text. */
function trimEndNewlines(text) {
  let end = text.length - 1;
  while (end >= 0 && text.charCodeAt(end) === 10) end -= 1;
  return end + 1 === text.length ? text : text.slice(0, end + 1);
}

/** Multi-line value as a fenced block starting at column 0. */
export function fence(text, info = "text") {
  const body = trimEndNewlines(String(text)
    .replace(/\r\n?/g, "\n")
    .replace(CONTROL_KEEP_NEWLINE, ""));
  const ticks = "`".repeat(Math.max(3, longestRun(body, "`") + 1));
  return `${ticks}${info}\n${body}\n${ticks}`;
}

/** True for a value the generic renderer prints on one line. */
export function isScalar(value) {
  return value === null || typeof value === "number" || typeof value === "boolean"
    || (typeof value === "string" && !value.includes("\n"));
}

/** `1 item`, `2 items`. */
export function plural(count, word, many = `${word}s`) {
  return `${count} ${count === 1 ? word : many}`;
}

/** Push a line, collapsing runs of blank lines and never starting with one. */
export function push(out, line) {
  if (line === "" && (out.length === 0 || out[out.length - 1] === "")) return;
  out.push(line);
}

/** Push a block of lines (a fence or a heading group) with blank lines around it. */
export function block(out, lines) {
  push(out, "");
  for (const line of lines) push(out, line);
  push(out, "");
}

/** `- <label>: <value>`; the label is the renderer's own text, the value is data. */
export function bullet(out, label, value) {
  push(out, `- ${label}: ${inline(value)}`);
}

/** Bullet for a single-line value, labelled fence for a multi-line one. */
export function textField(out, label, value) {
  if (value === undefined) return;
  if (typeof value === "string" && value.includes("\n")) {
    block(out, [`${label} (${value.split("\n").length} lines):`, fence(value)]);
    return;
  }
  if (isScalar(value)) {
    bullet(out, label, value);
    return;
  }
  generic(label, value, out);
}

/** Bound copying adversarial ancestor names into every descendant's display path. */
const MAX_GENERIC_PATH = 512;
function boundedPath(label) {
  return label.length <= MAX_GENERIC_PATH ? label : `${label.slice(0, MAX_GENERIC_PATH)}… [path omitted; see JSON]`;
}

/** Generic renderer: prints any value under a raw path string. */
export function generic(label, value, out) {
  label = boundedPath(label);
  const path = inline(label);
  if (typeof value === "string" && value.includes("\n")) {
    block(out, [`${path} (${value.split("\n").length} lines):`, fence(value)]);
    return;
  }
  if (isScalar(value)) {
    push(out, `- ${path}: ${inline(value)}`);
    return;
  }
  if (Array.isArray(value)) {
    if (value.length === 0) {
      push(out, `- ${path}: (empty list)`);
      return;
    }
    if (value.every(isScalar)) {
      block(out, [`${path} (${plural(value.length, "item")}):`, fence(value.map((item) => (item === null ? "(null)" : String(item))).join("\n"))]);
      return;
    }
    value.forEach((item, index) => generic(`${label}[${index}]`, item, out));
    return;
  }
  if (value && typeof value === "object") {
    const keys = Object.keys(value);
    if (keys.length === 0) {
      push(out, `- ${path}: (empty object)`);
      return;
    }
    for (const key of keys) generic(`${label}.${key}`, value[key], out);
  }
}

/** Generic renderer for every own key of obj that is not in knownKeys. */
export function extras(obj, knownKeys, prefix, out) {
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return;
  for (const key of Object.keys(obj)) {
    if (knownKeys.includes(key)) continue;
    generic(`${prefix}.${key}`, obj[key], out);
  }
}

/** Object or an empty object, as viewer.js does. */
export function asObject(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

/** Byte count in binary units, as viewer.js does. */
export function formatBytes(value) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  const units = ["B", "KiB", "MiB", "GiB", "TiB"];
  let size = value;
  let index = 0;
  while (size >= 1024 && index < units.length - 1) {
    size /= 1024;
    index += 1;
  }
  return `${size.toFixed(index === 0 ? 0 : 1)} ${units[index]}`;
}

/** JSON text for a value that has no better rendering. */
export function jsonText(value) {
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}
