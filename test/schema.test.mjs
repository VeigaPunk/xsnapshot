import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import {
  SCHEMA,
  containsPrivateKey,
  escapeForScriptJson,
  scanSnapshot,
  sha256Hex,
  validateSnapshot,
} from "../public/assets/schema.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const fixture = JSON.parse(readFileSync(join(root, "public/fixtures/sample-snapshot.json"), "utf8"));

test("install.sh is valid bash", () => {
  const script = readFileSync(join(root, "public/install.sh"), "utf8");
  execFileSync("bash", ["-n"], { input: script });
});

test("sample fixture is xsnapshot/v1 and publishable", () => {
  const result = validateSnapshot(fixture);
  assert.equal(result.ok, true, result.errors && result.errors.join(" "));
  assert.equal(fixture.schema, SCHEMA);
  assert.equal(fixture.packages.all_count, fixture.packages.all.length);
  assert.equal(fixture.packages.explicit_count, fixture.packages.explicit.length);
  assert.equal(fixture.packages.foreign_count, fixture.packages.foreign.length);
  assert.equal(fixture.privacy.config_files_captured, fixture.config_index.length);
});

test("sample fixture has no review-level identifier hits", () => {
  const scan = scanSnapshot(fixture);
  assert.equal(scan.reviewCount, 0, JSON.stringify(scan.findings, null, 2));
  assert.ok(scan.infoCount >= 1);
  assert.ok(scan.findings.every((hit) => hit.severity === "info" && hit.id === "ipv4"));
});

test("scanner separates version-shaped numbers from addresses and skips hashes", () => {
  const token = "3f9a2b7c8d4e5f60a1b2c3d4e5f6a7b8";
  const scan = scanSnapshot({
    packages: { all: ["example 1.2.16.1-1"] },
    network: { routes: "default via 192.0.2.10" },
    notes: [
      "8f1c2d3e-4a5b-4c6d-8e9f-0a1b2c3d4e5f",
      "Bearer exampletokenvalue123",
      token,
    ],
    artifacts: [{ path: "etc/hosts", sha256: token, bytes: 1 }],
  });
  const ids = (severity) => scan.findings.filter((hit) => hit.severity === severity).map((hit) => hit.id);
  assert.ok(ids("info").includes("ipv4"));
  assert.ok(ids("review").includes("ipv4"));
  assert.ok(ids("review").includes("uuid"));
  assert.ok(ids("review").includes("bearer"));
  assert.ok(ids("review").includes("machine-id-shape"));
  assert.equal(scan.findings.filter((hit) => hit.path.endsWith(".sha256")).length, 1);
});

test("unknown schema fails closed", () => {
  const result = validateSnapshot({ ...fixture, schema: "xsnapshot/v2" });
  assert.equal(result.ok, false);
  assert.equal(result.code, "schema_mismatch");
});

test("snapshot_id cannot be a path", () => {
  const result = validateSnapshot({ ...fixture, snapshot_id: "../etc/passwd" });
  assert.equal(result.ok, false);
});

test("private key block is detected", () => {
  const pem = "-----BEGIN OPENSSH PRIVATE KEY-----\nAAA\n-----END OPENSSH PRIVATE KEY-----";
  assert.equal(containsPrivateKey(pem), true);
  assert.equal(containsPrivateKey(JSON.stringify(fixture)), false);
});

test("script embedding cannot close the script element", () => {
  const raw = JSON.stringify({ notes: ["</script><b>owned</b>", "a & b"] });
  const escaped = escapeForScriptJson(raw);
  assert.equal(escaped.includes("<"), false);
  assert.equal(escaped.includes(">"), false);
  assert.equal(JSON.parse(escaped).notes[0], "</script><b>owned</b>");
  assert.equal(JSON.parse(escaped).notes[1], "a & b");
});

test("script embedding escapes ampersands", () => {
  const escaped = escapeForScriptJson(JSON.stringify({ notes: ["a & b"] }));
  assert.equal(escaped.includes("&"), false);
  assert.equal(JSON.parse(escaped).notes[0], "a & b");
});

test("script embedding escapes line and paragraph separators", () => {
  const escaped = escapeForScriptJson(JSON.stringify({ notes: ["x\u2028y", "p\u2029q"] }));
  assert.equal(escaped.includes("\u2028"), false);
  assert.equal(escaped.includes("\u2029"), false);
  assert.deepEqual(JSON.parse(escaped).notes, ["x\u2028y", "p\u2029q"]);
});

test("sha256 hex matches node crypto", async () => {
  const digest = await sha256Hex("xsnapshot");
  assert.equal(digest, createHash("sha256").update("xsnapshot").digest("hex"));
});

test("installer keeps its fail-closed pin guard and never pulls or takes a repo override", () => {
  const script = readFileSync(join(root, "public/install.sh"), "utf8");
  assert.ok(script.includes("Installer unavailable: a verified tagged collector release has not been pinned."));
  assert.ok(!script.includes('git -C "${DEST}" pull'));
  assert.ok(!script.includes('XSNAPSHOT_REPO'));
});
