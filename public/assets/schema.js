/**
 * xsnapshot/v1 helpers shared by the browser and the Pages Functions.
 *
 * Field names match VeigaPunk/xsnapshot-pc `lib/xsnapshot.py`.
 * The required-key list matches `cmd_validate`'s JSON check. The on-disk
 * ARTIFACTS.sha256 seal stays with the local snapshot directory; v0 publishes
 * snapshot.json only, so this module does not pretend to re-seal files.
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

const IPV4_INFO_PREFIXES = ["$.packages", "$.dev", "$.docker", "$.collector", "$.omarchy", "$.os"];
const MAX_SCAN_CHARS = 500_000;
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
 * xsnapshot-pc tests/test_snapshot.py, plus emails, bearers, private keys,
 * and secret-shaped assignments. SHA-256 fields are skipped. Four-part
 * numbers under package and tool lists are "info" because versions often
 * look like IPv4 (the collector documents the same false positive).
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

  function scanString(text, path) {
    let sample = text;
    if (sample.length > MAX_SCAN_CHARS) {
      truncated = true;
      sample = sample.slice(0, MAX_SCAN_CHARS);
    }
    const rules = rulesFor(path);
    for (const rule of rules) {
      const re = new RegExp(rule.source, rule.flags);
      for (const match of sample.matchAll(re)) {
        add(rule.id, rule.severity, path, match[0]);
      }
    }
  }

  function walk(value, path) {
    if (typeof value === "string") {
      if (path.endsWith(".sha256") || path.endsWith(".snapshot_sha256")) return;
      scanString(value, path);
      return;
    }
    if (Array.isArray(value)) {
      value.forEach((item, index) => walk(item, `${path}[${index}]`));
      return;
    }
    if (value && typeof value === "object") {
      for (const [key, child] of Object.entries(value)) walk(child, `${path}.${key}`);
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

function rulesFor(path) {
  const ipv4Severity = IPV4_INFO_PREFIXES.some((prefix) => path.startsWith(prefix)) ? "info" : "review";
  return [
    {
      id: "uuid",
      severity: "review",
      source: "\\b[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\\b",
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
      severity: ipv4Severity,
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
      source: "\\b[\\w.+-]+@[\\w.-]+\\.[A-Za-z]{2,}\\b",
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
      id: "secret-assign",
      severity: "review",
      source: "\\b[A-Z0-9_]{0,40}(?:TOKEN|SECRET|PASSWORD|PASSWD|API_KEY|ACCESS_KEY|PRIVATE_KEY|AUTH_KEY)\\b\\s*[:=]\\s*[\"']?[A-Za-z0-9._~+/=-]{12,}",
      flags: "g",
    },
  ];
}
