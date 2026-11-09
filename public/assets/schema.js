import { ipv6Addresses } from './ipv6.js';

/**
 * xsnapshot/v1 helpers shared by the browser and the Pages Functions.
 *
 * Field names match VeigaPunk/xsnapshot-pc `lib/xsnapshot.py`.
 * The required-key list matches `cmd_validate`'s JSON check. The browser importer checks the supplied directory seal. The server receives
 * snapshot.json only and cannot attest to files that remain local.
 */

export const SCHEMA = "xsnapshot/v1";
export const MAX_BYTES = 8 * 1024 * 1024;

export const REQUIRED_KEYS = [
  "schema",
  "snapshot_id",
  "captured_at",
  "host",
  "os",
  "hardware",
  "storage",
  "desktop",
  "packages",
  "config_index",
  "artifacts",
  "privacy",
];

const SNAPSHOT_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const PUBLIC_ID_RE = /^[0-9a-f]{32}$/;
const PRIVATE_KEY_RE = /-----BEGIN (?:OPENSSH |RSA |EC |DSA |ENCRYPTED )?PRIVATE KEY-----/;

const OBJECT_KEYS = ["host", "os", "hardware", "storage", "desktop", "packages", "privacy"];
const ARRAY_KEYS = ["config_index", "artifacts"];

// One pacman inventory line: `<name> <version>` (all/explicit/foreign) or the
// collector's `expac -H M '%m %n %v'` line `<size> MiB <name> <version>` (largest).
// Group 1 ends where the version (after an optional epoch) begins.
const INVENTORY_LINE_RE = /^([A-Za-z0-9@._+:/-]+\s+(?:\d+:)?)[0-9][^\s]*$/;
const LARGEST_LINE_RE = /^(\d+\.\d{2} MiB [A-Za-z0-9@._+-]+ (?:\d+:)?)[0-9][^\s]*$/;
// A whole systemd unit token `name@instance.type` (systemd's unit-name charset
// plus `\xNN` escapes). `target` is excluded because `.target` is a real TLD.
const UNIT_TOKEN_RE = /^(?:[A-Za-z0-9:_.-]|\\x[0-9A-Fa-f]{2})+@(?:[A-Za-z0-9:_.-]|\\x[0-9A-Fa-f]{2})*\.(?:service|socket|timer|path)$/;

const MAX_EXAMPLES = 8;

export function isSnapshotId(id) {
  return typeof id === "string" && PUBLIC_ID_RE.test(id);
}

export function containsPrivateKey(text) {
  return typeof text === "string" && PRIVATE_KEY_RE.test(text);
}

export function validateSnapshot(data) {
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return { ok: false, code: "invalid_snapshot", errors: ["Body must be a JSON object."] };
  }
  if (data.schema !== SCHEMA) {
    const label = typeof data.schema === "string" ? data.schema : "(missing)";
    return {
      ok: false,
      code: "schema_mismatch",
      errors: [`This site accepts schema ${SCHEMA}. This file says ${label}.`],
    };
  }

  const errors = [];
  for (const key of REQUIRED_KEYS) {
    if (!(key in data)) errors.push(`Missing ${key}.`);
  }
  if (typeof data.snapshot_id !== "string" || !SNAPSHOT_ID_RE.test(data.snapshot_id)) {
    errors.push("snapshot_id must be a short token (letters, numbers, dot, underscore, hyphen).");
  }
  if (!isCapturedAt(data.captured_at)) {
    errors.push("captured_at must be an ISO-8601 date or timestamp.");
  }
  for (const key of OBJECT_KEYS) {
    if (!(key in data)) continue;
    const value = data[key];
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      errors.push(`${key} must be an object.`);
    }
  }
  for (const key of ARRAY_KEYS) {
    if (!(key in data)) continue;
    if (!Array.isArray(data[key])) errors.push(`${key} must be an array.`);
  }
  return { ok: errors.length === 0, code: errors.length ? "invalid_snapshot" : "ok", errors };
}

function isCapturedAt(value) {
  return typeof value === "string"
    && /^\d{4}-\d{2}-\d{2}(?:[T\s].*)?$/.test(value)
    && !Number.isNaN(Date.parse(value));
}

/**
 * Escape a JSON document so it can sit inside
 * `<script type="application/json">` without closing the element.
 * JSON.parse restores the original characters.
 */
export function escapeForScriptJson(text) {
  return String(text).replace(/[<>&\u2028\u2029]/g, (ch) => {
    switch (ch) {
      case "<": return "\\u003c";
      case ">": return "\\u003e";
      case "&": return "\\u0026";
      case "\u2028": return "\\u2028";
      case "\u2029": return "\\u2029";
      default: return ch;
    }
  });
}

export async function sha256Hex(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * Best-effort preview of identifier and secret shapes.
 * The collector's allow-list is the real control. This scan is the human gate
 * before an unlisted publish. It follows the raw-identifier patterns in
 * xsnapshot-pc tests/test_snapshot.py, plus emails, URL passwords, bearers, private keys,
 * and secret-shaped assignments. IPv6 text forms use a bounded local parser. Valid 64-hex SHA-256 fields are skipped.
 * Exemptions (see PRIVACY_SCAN.md): an IPv4-shaped token that starts the version field of a
 * recognized package inventory line, and loopback/unspecified IPv4, are "info"; a whole systemd
 * `name@instance.{service,socket,timer,path}` token in a `$.services.<key>` string is an "info"
 * `systemd-unit` finding instead of an email.
 */
export function scanSnapshot(data) {
  const findings = [];
  const counts = {};
  let truncated = false;

  function tally(id, severity) {
    const row = counts[id] || { review: 0, info: 0 };
    row[severity] += 1;
    counts[id] = row;
  }

  function add(id, severity, path, match) {
    tally(id, severity);
    const kept = findings.filter((item) => item.id === id && item.severity === severity).length;
    if (kept < MAX_EXAMPLES) {
      findings.push({ id, severity, path, match: String(match).slice(0, 80) });
    }
  }

  function scanString(text, path, context = {}) {
    for (const address of ipv6Addresses(text)) add("ipv6", "review", path, address);
    for (const rule of rulesFor()) {
      if (rule.needs && !text.includes(rule.needs)) continue;
      const re = new RegExp(rule.source, rule.flags);
      for (const match of text.matchAll(re)) {
        if (rule.id === "email" && context.unitListing) {
          const unit = systemdUnitToken(text, match);
          if (unit) {
            add("systemd-unit", "info", path, unit);
            continue;
          }
        }
        const severity = rule.id === "ipv4"
          && (match.index === context.versionAt || isNonIdentifyingIpv4(match[0])) ? "info" : rule.severity;
        add(rule.id, severity, path, rule.withhold ? "[value withheld]" : match[0]);
      }
    }
  }

  function walk(value, path, segments = []) {
    if (typeof value === "string") {
      if ((path.endsWith(".sha256") || path.endsWith(".snapshot_sha256")) && /^[a-f0-9]{64}$/i.test(value)) return;
      scanString(value, path, {
        versionAt: inventoryVersionAt(value, segments),
        unitListing: segments.length === 2 && segments[0] === "services" && typeof segments[1] === "string",
      });
      return;
    }
    if (Array.isArray(value)) {
      value.forEach((item, index) => walk(item, `${path}[${index}]`, [...segments, index]));
      return;
    }
    if (value && typeof value === "object") {
      for (const [key, child] of Object.entries(value)) {
        scanString(key, `${path}.[key]`);
        if (/^(?:password|passwd|secret|token|api[_-]?key|access[_-]?key|refresh[_-]?token|client[_-]?secret|private[_-]?key|auth[_-]?token|org_id|[a-z0-9_]*(?:token|secret|password|passwd|api_key|access_key|private_key|auth_key))$/i.test(key)
            && ["string", "number"].includes(typeof child) && String(child).length >= 4
            && !/^(?:<(?:redacted|uuid|mac|ip|ipv6|email|redacted-hash)>|org-<redacted>|\$[A-Z_][A-Z0-9_]*|\$\{[A-Z_][A-Z0-9_]*\})$/.test(String(child))) {
          add("secret-assign", "review", `${path}.${key}`, "[value withheld]");
        }
        if (/^(?:machine[-_ ]?id|boot[-_ ]?id)$/i.test(key) && /^[a-f0-9]{16,}$/i.test(String(child))) add("machine-id", "review", `${path}.${key}`, "[value withheld]");
        walk(child, `${path}.${key}`, [...segments, key]);
      }
    }
  }

  walk(data, "$");
  let reviewCount = 0;
  let infoCount = 0;
  for (const row of Object.values(counts)) {
    reviewCount += row.review;
    infoCount += row.info;
  }
  return { findings, counts, reviewCount, infoCount, truncated };
}

/** Index where the version starts in a recognized `packages.<list>[i]` line, else -1. */
function inventoryVersionAt(value, segments) {
  if (segments.length !== 3 || segments[0] !== "packages" || !Number.isInteger(segments[2])) return -1;
  const shape = segments[1] === "largest" ? LARGEST_LINE_RE
    : ["all", "explicit", "foreign"].includes(segments[1]) ? INVENTORY_LINE_RE : null;
  const match = shape && shape.exec(value);
  return match ? match[1].length : -1;
}

/** Canonical 127.0.0.0/8 (loopback) or exactly 0.0.0.0 (unspecified). */
function isNonIdentifyingIpv4(text) {
  const octets = text.split(".");
  if (!octets.every((octet) => /^(?:0|[1-9]\d{0,2})$/.test(octet) && Number(octet) <= 255)) return false;
  return octets[0] === "127" || octets.every((octet) => octet === "0");
}

/** The whitespace-delimited systemd unit token an email-rule match spans exactly, else "". */
function systemdUnitToken(text, match) {
  const end = match.index + match[0].length;
  if (end < text.length && !/\s/.test(text[end])) return "";
  let start = match.index;
  while (start > 0 && !/\s/.test(text[start - 1])) start -= 1;
  const token = text.slice(start, end);
  return token.length <= 255 && UNIT_TOKEN_RE.test(token) ? token : "";
}

function rulesFor() {
  return [
    {
      id: "uuid",
      severity: "review",
      // `\x2d` is systemd's escaped `-` (e.g. `luks\x2d<uuid>` in unit names).
      source: "(?:\\b|(?<=\\\\x2d))[0-9a-fA-F]{8}(?:-|\\\\x2d)[0-9a-fA-F]{4}(?:-|\\\\x2d)[0-9a-fA-F]{4}(?:-|\\\\x2d)[0-9a-fA-F]{4}(?:-|\\\\x2d)[0-9a-fA-F]{12}\\b",
      flags: "g",
    },
    {
      id: "mac",
      severity: "review",
      source: "\\b(?:[0-9A-Fa-f]{2}:){5}[0-9A-Fa-f]{2}\\b",
      flags: "g",
    },
    {
      id: "ipv4",
      severity: "review",
      source: "(?<![\\w.])(?:\\d{1,3}\\.){3}\\d{1,3}(?![\\w.])",
      flags: "g",
    },
    {
      id: "machine-id",
      severity: "review",
      source: "(?:machine[-_]?id|boot[-_]?id)\\s*[:=]\\s*[0-9a-fA-F]{16,}",
      flags: "gi",
    },
    {
      id: "machine-id-shape",
      severity: "review",
      source: "(?<![0-9a-fA-F])[0-9a-fA-F]{32}(?![0-9a-fA-F])",
      flags: "g",
    },
    {
      id: "email",
      severity: "review",
      // Bounded parts keep the scan linear; an over-long local part still matches its tail.
      needs: "@",
      source: "[\\w.+-]{1,64}@[\\w.-]{1,253}\\.[A-Za-z]{2,63}\\b",
      flags: "g",
    },
    {
      // A password in URL userinfo: scheme://[user]:password@ (collector placeholders excepted).
      id: "url-credential",
      severity: "review",
      withhold: true,
      needs: "://",
      source: "\\b[A-Za-z][A-Za-z0-9+.-]{0,31}://[^\\s/?#@:]{0,256}:(?!(?:<redacted>|\\$[A-Z_][A-Z0-9_]*|\\$\\{[A-Z_][A-Z0-9_]*\\})@)[^\\s/?#@]{1,256}@",
      flags: "g",
    },
    {
      id: "bearer",
      severity: "review",
      source: "\\bBearer\\s+[A-Za-z0-9._~+/=-]{12,}",
      flags: "g",
    },
    {
      id: "private-key",
      severity: "review",
      source: "-----BEGIN (?:OPENSSH |RSA |EC |DSA |ENCRYPTED )?PRIVATE KEY-----",
      flags: "g",
    },
    {
      id: "json-secret",
      severity: "review",
      source: `["'](?:password|passwd|secret|token|api_key|access_key|refresh_token|client_secret|private_key|auth_token|org_id)["']\\s*:\\s*["'](?!<(?:redacted|uuid|mac|ip|ipv6|email|redacted-hash)>["']|org-<redacted>["']|\\$[A-Z_][A-Z0-9_]*["']|\\$\\{[A-Z_][A-Z0-9_]*\\}["'])[^"'\\s]{4,}`,
      flags: "gi",
    },
    {
      id: "secret-assign",
      severity: "review",
      source: "\\b[A-Z0-9_]{0,40}(?:TOKEN|SECRET|PASSWORD|PASSWD|API_KEY|ACCESS_KEY|PRIVATE_KEY|AUTH_KEY)\\b[\"']?\\s*[:=]\\s*[\"']?[A-Za-z0-9._~+/=-]{12,}",
      flags: "gi",
    },
  ];
}


/** Validate the exact publish text, including duplicate/escaped JSON keys.
 * Duplicate keys are refused because JSON.parse otherwise discards bytes from review.
 * A depth limit bounds recursive rendering/scanning. No content is rewritten.
 */
export function inspectPublishText(text) {
  if (new TextEncoder().encode(text).byteLength > MAX_BYTES) return { ok: false, code: "too_large" };
  let data;
  try { data = JSON.parse(text); } catch { return { ok: false, code: "invalid_json" }; }
  const validation = validateSnapshot(data);
  if (!validation.ok) return { ...validation, data };
  const tokens = text.match(/"(?:[^"\\]|\\.)*"|[{}\[\]:,]|true|false|null|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/gs) || [];
  if (tokens.length > 200_000) return { ok: false, code: "too_complex", data };
  let pos = 0;
  function value(depth) {
    if (depth > 64) throw new Error("too_deep");
    const token = tokens[pos++];
    if (token === "{") {
      const keys = new Set();
      while (tokens[pos] !== "}") {
        const key = JSON.parse(tokens[pos++]);
        if (keys.has(key)) throw new Error("duplicate_key");
        keys.add(key);
        pos++; // colon: syntax was already checked by JSON.parse
        value(depth + 1);
        if (tokens[pos] !== ",") break;
        pos++;
      }
      pos++;
    } else if (token === "[") {
      while (tokens[pos] !== "]") {
        value(depth + 1);
        if (tokens[pos] !== ",") break;
        pos++;
      }
      pos++;
    }
  }
  try { value(0); } catch (error) { return { ok: false, code: error.message, data }; }
  for (const token of tokens) {
    if (/^-?\d/.test(token) && /(?<![0-9a-fA-F])[0-9a-fA-F]{32}(?![0-9a-fA-F])/.test(token)) return { ok: false, code: "privacy_blocked", data };
  }
  const scan = scanSnapshot(data);
  return { ok: scan.reviewCount === 0 && !scan.truncated, code: scan.reviewCount ? "privacy_blocked" : "ok", data, scan };
}

