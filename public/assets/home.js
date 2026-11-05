import { inspectPublishText } from "./schema.js";
import { importSnapshot, MAX_IMPORT_FILES } from "./import.js";
import { renderSnapshot } from "./viewer.js";

const drop = document.querySelector("[data-drop]");
const input = document.querySelector("[data-file]");
const folder = document.querySelector("[data-folder]");
const stage = document.querySelector("[data-stage]");
const sample = document.querySelector("[data-sample]");
let generation = 0;
let publishing = false;

for (const button of document.querySelectorAll("[data-copy]")) {
  button.addEventListener("click", () => copyText(button.dataset.copy || "", button));
}
if (drop && input && stage) {
  drop.addEventListener("dragover", event => { event.preventDefault(); drop.classList.add("hot"); });
  drop.addEventListener("dragleave", () => drop.classList.remove("hot"));
  drop.addEventListener("drop", async event => {
    event.preventDefault(); drop.classList.remove("hot");
    if (publishing) return;
    const turn = ++generation;
    stage.replaceChildren(banner("Reading your selection locally…"));
    try {
      const items = [...(event.dataTransfer?.items || [])];
      const entries = items.map(item => item.webkitGetAsEntry?.()).filter(Boolean);
      const files = entries.length ? await droppedFiles(entries) : [...event.dataTransfer.files];
      await load(files, turn);
    } catch (error) { if (turn === generation) stage.replaceChildren(banner(error.message)); }
  });
  for (const picker of [input, folder].filter(Boolean)) picker.addEventListener("change", () => {
    if (publishing) return;
    const files = [...picker.files]; picker.value = "";
    if (files.length) load(files, ++generation);
  });
  sample?.addEventListener("click", async () => {
    if (publishing) return;
    const turn = ++generation;
    stage.replaceChildren(banner("Loading the synthetic example…"));
    try {
      const response = await fetch("/fixtures/sample-snapshot.json");
      if (!response.ok) throw new Error("The sample fixture could not be loaded.");
      const text = await response.text();
      const file = new File([text], "sample-snapshot.json", { type: "application/json" });
      await load([file], turn);
    } catch (error) { if (turn === generation) stage.replaceChildren(banner(error.message)); }
  });
}
async function droppedFiles(entries) {
  const files = [];
  async function visit(entry, prefix = "", depth = 0) {
    if (depth > 32 || files.length >= MAX_IMPORT_FILES) throw new Error("The selected directory is too large or too deeply nested.");
    const path = prefix + entry.name;
    if (entry.isFile) {
      const file = await new Promise((resolve, reject) => entry.file(resolve, reject));
      files.push({ name: file.name, size: file.size, webkitRelativePath: prefix ? path : "", arrayBuffer: () => file.arrayBuffer() });
    } else if (entry.isDirectory) {
      const reader = entry.createReader();
      for (;;) {
        const batch = await new Promise((resolve, reject) => reader.readEntries(resolve, reject));
        if (!batch.length) break;
        for (const child of batch) await visit(child, path + "/", depth + 1);
      }
    }
  }
  for (const entry of entries) await visit(entry);
  return files;
}
async function load(files, turn) {
  if (turn !== generation) return;
  stage.replaceChildren(banner("Verifying locally. Your files are not being uploaded…"));
  try {
    const imported = await importSnapshot(files);
    if (turn !== generation) return;
    stage.replaceChildren();
    const render = el("div", { class: "render" });
    stage.append(render);
    renderSnapshot(render, imported.gate.data);
    const panel = publishPanel(imported, turn);
    const scan = render.querySelector("#scan");
    if (scan) scan.after(panel); else render.prepend(panel);
  } catch (error) { if (turn === generation) stage.replaceChildren(banner(error.message || "The selection could not be read.")); }
}
function publishPanel(imported, turn) {
  const { text, gate, verified, report, reasons } = imported;
  const reviewed = checkbox("I reviewed this REPORT.md, the excluded-material list, and the identifier scan. I want to publish only this snapshot JSON.");
  const button = el("button", { type: "button" }, ["Publish unlisted link"]);
  const status = el("p", { class: "status", role: "status" });
  const result = el("div", { class: "publish-result" });
  const panel = el("section", { class: "publish" }, [
    el("p", { class: "eyebrow" }, ["Local review → optional publish"]),
    el("h2", {}, [verified && gate.ok ? "Ready for your review" : "Preview only"]),
    el("p", {}, ["Only snapshot.json is published. Report and artifact bodies stay in this browser. An unlisted link is readable by anyone who has it. Save the delete token."]),
  ]);
  if (report) {
    const details = el("details", { class: "report-review" }, [el("summary", {}, ["Read REPORT.md · local only"]), el("pre", {}, [report])]);
    panel.append(details);
  }
  if (!gate.ok) panel.append(banner("Publishing is blocked by the exact-byte privacy or structure check. Correct the source capture and import again. There is no override."));
  for (const reason of reasons) panel.append(banner(reason));
  if (verified) panel.append(el("p", { class: "verified-note" }, ["Selected file hashes, seal coverage, config metadata and package counts verified locally. This is not a substitute for running the collector’s own validate command or reviewing the capture."]));
  panel.append(reviewed.label, button, status, result);
  let submitted = false;
  const sync = () => { button.disabled = submitted || publishing || turn !== generation || !verified || !gate.ok || !reviewed.input.checked; };
  reviewed.input.addEventListener("change", sync); sync();
  button.addEventListener("click", async () => {
    if (button.disabled || turn !== generation || !inspectPublishText(text).ok) return;
    publishing = true; submitted = true; sync();
    for (const control of [input, folder, sample].filter(Boolean)) control.disabled = true;
    status.textContent = "Publishing your reviewed snapshot…";
    try {
      const response = await fetch("/api/snapshots", { method: "POST", headers: { "content-type": "application/json" }, body: text });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) { status.textContent = body.message || "Publish rejected. No link was returned."; submitted = false; return; }
      if (!/^[a-f0-9]{32}$/.test(body.id) || typeof body.delete_token !== "string" || body.path !== `/s/${body.id}` || body.delete_path !== `/api/snapshots/${body.id}`) throw new Error("unexpected response");
      status.textContent = "Published. Save your link and delete token below.";
      remember(body.id, body.delete_token); result.append(published(body));
    } catch {
      status.textContent = "The publish outcome is uncertain. Do not retry automatically: the server may have stored it. No valid link or token was received.";
      // No blind retries after a network failure: they may create orphaned objects.
    } finally {
      publishing = false;
      for (const control of [input, folder, sample].filter(Boolean)) control.disabled = false;
      sync();
    }
  });
  return panel;
}

function published(body) {
  const url = new URL(body.path, location.origin).href;
  const curl = `curl -X DELETE -H "Authorization: Bearer ${body.delete_token}" ${location.origin}${body.delete_path}`;
  const wrap = document.createElement("div");
  wrap.className = "result-card";
  const link = document.createElement("a");
  link.href = body.path;
  link.textContent = url;
  const token = document.createElement("code");
  token.textContent = body.delete_token;
  const copyLink = smallButton("Copy link", url);
  const copyToken = smallButton("Copy token", body.delete_token);
  const copyCurl = smallButton("Copy delete command", curl);
  wrap.append(
    el("p", {}, ["Unlisted link"]),
    el("p", { class: "command-line" }, [link, copyLink]),
    el("p", {}, ["Delete token"]),
    el("p", { class: "command-line" }, [token, copyToken]),
    el("p", { class: "muted" }, ["Kept in this tab until you close it, so the snapshot page can offer delete. It is not sent anywhere else."]),
    el("pre", {}, [curl]),
    copyCurl,
  );
  return wrap;
}

function remember(id, token) {
  try {
    sessionStorage.setItem(`xsnapshot:delete:${id}`, token);
  } catch {
    // The on-page token is the copy of record.
  }
}

function checkbox(label) {
  const input = document.createElement("input");
  input.type = "checkbox";
  const wrap = document.createElement("label");
  wrap.className = "check";
  wrap.append(input, document.createTextNode(` ${label}`));
  return { input, label: wrap };
}

function smallButton(label, value) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "ghost";
  button.textContent = label;
  button.addEventListener("click", () => copyText(value, button));
  return button;
}

async function copyText(value, button) {
  const original = button.textContent;
  try {
    await navigator.clipboard.writeText(value);
    button.textContent = "Copied";
  } catch {
    button.textContent = "Copy failed";
  }
  setTimeout(() => { button.textContent = original; }, 1200);
}

function banner(message) {
  return el("p", { class: "banner" }, [message]);
}

function el(tag, attrs, children) {
  const node = document.createElement(tag);
  if (attrs) {
    for (const [key, value] of Object.entries(attrs)) {
      if (value == null) continue;
      if (key === "class") node.className = value;
      else node.setAttribute(key, String(value));
    }
  }
  for (const child of children || []) {
    if (child == null) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

