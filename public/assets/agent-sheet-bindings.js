// Compacts `hyprctl binds` output into one line per bind, or null when the text
// does not match the grammar exactly (the caller then falls back to the raw text).

const KIND = /^bind[a-z]*$/;
const FIELD = /^\t([A-Za-z_][A-Za-z0-9_]*):(?: (.*))?$/;
const MODS = [[64, "SUPER"], [4, "CTRL"], [8, "ALT"], [1, "SHIFT"], [2, "CAPS"], [16, "MOD2"], [32, "MOD3"], [128, "MOD5"]];
const KNOWN = ["modmask", "key", "dispatcher", "arg", "description", "submap", "keycode", "catchall"];

/** Decoded modifier names for an integer modmask, or null when it is not an integer. */
function decodeMods(value) {
  if (!/^-?\d+$/.test(value)) return null;
  const mask = Number(value);
  return MODS.filter(([bit]) => (mask & bit) !== 0).map(([, name]) => name);
}

/** One compact line for a parsed block. */
function line(kind, fields) {
  const raw = fields.modmask ?? "0";
  const mods = decodeMods(raw);
  const prefix = mods === null ? `modmask=${raw}` : mods.join("+");
  const head = `${kind}  ${prefix ? `${prefix}+` : ""}${fields.key ?? ""}  -> ${fields.dispatcher ?? ""}${fields.arg ? ` ${fields.arg}` : ""}`;
  const parts = [head];
  if (fields.description) parts.push(`  # ${fields.description}`);
  if (fields.submap) parts.push(`  submap=${fields.submap}`);
  if (fields.keycode && fields.keycode !== "0") parts.push(`  keycode=${fields.keycode}`);
  if (fields.catchall && fields.catchall !== "false") parts.push(`  catchall=${fields.catchall}`);
  for (const [name, value] of Object.entries(fields)) {
    if (!KNOWN.includes(name)) parts.push(` ${name}=${value}`);
  }
  return parts.join("");
}

/** `{ text, count }` for hyprctl binds output, or null when it does not parse. */
export function compactBindings(text) {
  if (typeof text !== "string") return null;
  const lines = [];
  let kind = null;
  let fields = null;
  const flush = () => {
    if (kind === null) return true;
    const compact = line(kind, fields);
    if (compact === null) return false;
    lines.push(compact);
    return true;
  };
  for (const raw of text.split("\n")) {
    const row = raw.replace(/\r$/, "");
    if (row.trim() === "") {
      if (!flush()) return null;
      kind = null;
      fields = null;
      continue;
    }
    if (kind === null) {
      if (!KIND.test(row)) return null;
      kind = row;
      fields = Object.create(null);
      continue;
    }
    const match = FIELD.exec(row);
    if (!match) return null;
    fields[match[1]] = match[2] ?? "";
  }
  if (!flush() || lines.length === 0) return null;
  return { text: lines.join("\n"), count: lines.length };
}
