import { MAX_BYTES } from "./schema.js";
import { renderSnapshot } from "./viewer.js";

const drop = document.querySelector("[data-drop]");
const input = document.querySelector("[data-file]");
const stage = document.querySelector("[data-stage]");
const sample = document.querySelector("[data-sample]");

if (drop && input && stage) {
  for (const button of document.querySelectorAll("[data-copy]")) {
    button.addEventListener("click", () => copyText(button.dataset.copy || "", button));
  }
  drop.addEventListener("dragover", (event) => {
    event.preventDefault();
    drop.classList.add("hot");
  });
  drop.addEventListener("dragleave", () => drop.classList.remove("hot"));
  drop.addEventListener("drop", (event) => {
    event.preventDefault();
    drop.classList.remove("hot");
    const file = event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0];
    if (file) readFile(file);
  });
  input.addEventListener("change", () => {
    const file = input.files && input.files[0];
    if (file) readFile(file);
  });
  if (sample) {
    sample.addEventListener("click", async () => {
      sample.disabled = true;
      try {
        const response = await fetch("/fixtures/sample-snapshot.json");
        if (!response.ok) throw new Error(String(response.status));
        ingest(await response.text(), "sample-snapshot.json");
      } catch {
        stage.replaceChildren(banner("The sample fixture could not be loaded."));
      } finally {
        sample.disabled = false;
      }
    });
  }
}

function readFile(file) {
  if (file.size > MAX_BYTES) {
    stage.replaceChildren(banner(`That file is over the ${MAX_BYTES} byte request limit.`));
    return;
  }
  const reader = new FileReader();
  reader.onload = () => ingest(String(reader.result || ""), file.name);
  reader.onerror = () => stage.replaceChildren(banner("The file could not be read."));
  reader.readAsText(file);
}

function ingest(text, name) {
  stage.replaceChildren();
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    stage.append(banner(`${name} is not JSON.`));
    return;
  }
  const render = document.createElement("div");
  render.className = "render";
  const result = renderSnapshot(render, data);
  stage.append(render);
  if (!result.publishable) return;
  const panel = publishPanel(text, result.scan);
  const scan = render.querySelector("#scan");
  if (scan) scan.after(panel);
  else render.prepend(panel);
}

function publishPanel(text, scan) {
  const review = scan.reviewCount > 0;
  const reviewed = checkbox("I reviewed the redaction preview.");
  const anyway = checkbox("Publish anyway. I reviewed the matches above.");
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = "Publish unlisted link";
  const status = document.createElement("p");
  status.className = "status";
  status.setAttribute("role", "status");
  const result = document.createElement("div");
  result.className = "publish-result";

  const panel = document.createElement("section");
  panel.className = "publish";
  panel.append(
    el("h2", {}, ["Publish"]),
    el("p", {}, [
      "Nothing is uploaded until you press publish. The link is unlisted: anyone who has it can read the JSON. There is no account. Save the delete token; the server stores only its hash.",
    ]),
  );
  if (review) {
    panel.append(el("p", { class: "warn-text" }, [
      `${scan.reviewCount} pattern${scan.reviewCount === 1 ? "" : "s"} still need a look. A private-key block is refused even if you confirm.`,
    ]));
  }
  panel.append(reviewed.label);
  if (review) panel.append(anyway.label);
  panel.append(button, status, result);

  const sync = () => {
    button.disabled = !reviewed.input.checked || (review && !anyway.input.checked);
  };
  reviewed.input.addEventListener("change", sync);
  anyway.input.addEventListener("change", sync);
  sync();

  button.addEventListener("click", async () => {
    button.disabled = true;
    status.textContent = "Publishing…";
    result.replaceChildren();
    try {
      const response = await fetch("/api/snapshots", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: text,
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        status.textContent = body.message || "Publish failed.";
        sync();
        return;
      }
      status.textContent = "Published. The token is shown once.";
      remember(body.id, body.delete_token);
      result.append(published(body));
    } catch {
      status.textContent = "The Pages function did not answer. Local dev needs wrangler pages dev so the SNAPSHOTS binding exists.";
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
