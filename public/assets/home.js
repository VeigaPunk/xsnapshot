import { inspectPublishText } from "./schema.js";
import { importSnapshot, droppedFiles } from "./import.js";
import { renderSnapshot } from "./viewer.js";
import { createWorkbench } from "./workbench.js";
import { createPublication, matchingPublication, publicationHeaders, publicationOutcome, recoveryText } from "./publication.js";
import { ANONYMOUS_DAYS, HISTORY_LIMIT, OWNED_DAYS, fetchMe, isFull, isoDay, oldestSnapshot, onAccountChange, providerName } from "./account-state.js";

const drop = document.querySelector("[data-drop]");
const input = document.querySelector("[data-file]");
const folder = document.querySelector("[data-folder]");
const stage = document.querySelector("[data-stage]");
const sample = document.querySelector("[data-sample]");
const dropStatus = document.querySelector("[data-drop-status]");
const copyStatus = document.querySelector("[data-copy-status]");
const importProgress = document.querySelector("[data-import-progress]");
let generation = 0;
let publishing = false;
let importing;
/* A publication from this tab survives a reload: its link, expiry and account
   state, never the delete token or any snapshot content. */
const PUBLICATIONS_KEY = "xsnapshot:publications";
const PUBLICATION_LIMIT = 10;
const PUBLICATION_ID = /^[a-f0-9]{32}$/;
function deleteToken(id) {
  try { return sessionStorage.getItem(`xsnapshot:delete:${id}`) || ""; } catch { return ""; }
}
/** Shape-checked entries only: an id, its own path, and inert text fields. */
function storedPublications() {
  let raw;
  try { raw = sessionStorage.getItem(PUBLICATIONS_KEY); } catch { return []; }
  if (typeof raw !== "string" || !raw) return [];
  let parsed;
  try { parsed = JSON.parse(raw); } catch { return []; }
  if (!Array.isArray(parsed)) return [];
  const kept = [];
  for (const entry of parsed) {
    if (!entry || typeof entry !== "object") continue;
    const { id, path } = entry;
    if (typeof id !== "string" || !PUBLICATION_ID.test(id) || path !== `/s/${id}`) continue;
    if (kept.some(item => item.id === id)) continue;
    kept.push({
      id,
      path,
      expires_at: typeof entry.expires_at === "string" ? entry.expires_at : "",
      owner: entry.owner === true,
      published_at: typeof entry.published_at === "string" ? entry.published_at : "",
    });
    if (kept.length === PUBLICATION_LIMIT) break;
  }
  return kept;
}
function writePublications(entries) {
  try {
    if (entries.length) sessionStorage.setItem(PUBLICATIONS_KEY, JSON.stringify(entries));
    else sessionStorage.removeItem(PUBLICATIONS_KEY);
  } catch {
    // Storage is a convenience: the result card and the receipt stay the record.
  }
}
function rememberPublication({ id, path, expires_at, owner }) {
  const entry = { id, path, expires_at: expires_at || "", owner: owner === true, published_at: new Date().toISOString() };
  writePublications([entry, ...storedPublications().filter(item => item.id !== id)].slice(0, PUBLICATION_LIMIT));
  // A reload of this page will show the notice at the top: do not restore today's deep scroll.
  try { history.scrollRestoration = "manual"; } catch { /* not supported */ }
}
function publishedEntry(entry) {
  const url = new URL(entry.path, location.origin).href;
  const fine = el("p", { class: "fine" });
  const day = isoDay(entry.expires_at);
  if (day) fine.append(`Expires ${day} (UTC).`);
  if (entry.owner) fine.append(" Kept in your account. ", el("a", { href: "/account" }, ["Account page"]));
  const actions = el("div", { class: "recovery-actions" });
  const token = deleteToken(entry.id);
  if (token) actions.append(smallButton("Copy delete token", token));
  actions.append(el("a", { class: "text-link", href: "/recover" }, ["Recovery page"]));
  return el("div", { class: "published-notice-entry", "data-published-entry": entry.id }, [
    el("p", { class: "command-line" }, [el("a", { href: entry.path }, [url]), smallButton("Copy link", url)]),
    fine,
    actions,
  ]);
}
function publishedNotice(entries) {
  const section = el("section", { class: "published-notice", "data-published-notice": "", "aria-labelledby": "published-notice-title" }, [
    el("p", { class: "kicker", id: "published-notice-title" }, ["Published from this tab"]),
  ]);
  for (const entry of entries) section.append(publishedEntry(entry));
  const dismiss = el("button", { type: "button", class: "ghost", "data-published-dismiss": "" }, ["Dismiss"]);
  dismiss.addEventListener("click", () => {
    section.remove();
    writePublications([]);
    document.querySelector("#share")?.focus();
  });
  section.append(dismiss);
  return section;
}
{
  // A missing delete token means the snapshot was deleted from this tab (or the
  // token was never kept), so the entry is dropped and the pruned list written back.
  const stored = storedPublications();
  const live = stored.filter(entry => deleteToken(entry.id));
  if (live.length !== stored.length) writePublications(live);
  if (live.length) {
    document.querySelector("main")?.prepend(publishedNotice(live));
    // A reload would restore the old scroll position, deep in a page that no longer
    // holds the record; start at the top, where the notice is.
    try { history.scrollRestoration = "manual"; } catch { /* not supported */ }
  }
}
let destinationListeners;
function beginImport() {
  importing?.abort();
  importing = new AbortController();
  stage?.removeAttribute("role");
  stage?.removeAttribute("aria-label");
  if (dropStatus) dropStatus.textContent = "";
  stage?.replaceChildren();
  return { turn: ++generation, signal: importing.signal };
}
function progress(turn, message) {
  if (turn !== generation) return;
  importProgress.textContent = message;
}
function rejection(turn, message) {
  if (turn !== generation) return;
  importProgress.textContent = "";
  const alert = banner(message, "alert");
  stage.replaceChildren(alert);
  alert.scrollIntoView?.({ block: "nearest" });
}

for (const button of document.querySelectorAll("[data-copy]")) {
  button.addEventListener("click", () => copyText(button.dataset.copy || "", button));
}
if (drop && input && stage && importProgress) {
  drop.addEventListener("dragover", event => { event.preventDefault(); drop.classList.add("hot"); });
  drop.addEventListener("dragleave", () => drop.classList.remove("hot"));
  drop.addEventListener("drop", async event => {
    event.preventDefault(); drop.classList.remove("hot");
    if (publishing) return;
    const { turn, signal } = beginImport();
    progress(turn, "Reading your selection locally…");
    try {
      const items = [...(event.dataTransfer?.items || [])];
      const entries = items.map(item => item.webkitGetAsEntry?.()).filter(Boolean);
      const files = entries.length ? await droppedFiles(entries, { signal }) : [...event.dataTransfer.files];
      await load(files, turn, signal);
    } catch (error) { rejection(turn, error.message); }
  });
  for (const picker of [input, folder].filter(Boolean)) {
    // Clear before opening the chooser so reselecting the same file still emits
    // change. Clearing during change can interrupt WebKit's directory-input
    // event completion. Keep the selected FileList intact until the next choice.
    picker.addEventListener("click", () => { if (!publishing) picker.value = ""; });
    picker.addEventListener("change", () => {
      if (publishing) return;
      const files = [...picker.files];
      if (files.length) { const { turn, signal } = beginImport(); load(files, turn, signal); }
      else if (picker.hasAttribute("data-folder")) {
        // A cancelled dialog fires no change; an empty folder is a real choice.
        const { turn } = beginImport();
        rejection(turn, "This folder has no files. Choose the complete dated snapshot folder the collector wrote.");
      }
    });
  }
  sample?.addEventListener("click", async () => {
    if (publishing) return;
    const { turn, signal } = beginImport();
    progress(turn, "Loading the synthetic sample…");
    try {
      const response = await fetch("/fixtures/sample-snapshot.json", { signal });
      if (!response.ok) throw new Error("The sample fixture could not be loaded.");
      const text = await response.text();
      const file = new File([text], "sample-snapshot.json", { type: "application/json" });
      await load([file], turn, signal, { sample: true });
    } catch (error) { rejection(turn, error.message); }
  });
}
async function load(files, turn, signal, { sample: isSample = false } = {}) {
  if (turn !== generation) return;
  progress(turn, "Verifying locally. Your files are not being uploaded…");
  try {
    const imported = await importSnapshot(files, { signal });
    if (turn !== generation) return;
    importProgress.textContent = "";
    stage.setAttribute("role", "region");
    stage.setAttribute("aria-label", "Snapshot preview and publish review");
    stage.replaceChildren();
    const render = el("div", { class: "render" });
    stage.append(render);
    renderSnapshot(render, imported.gate.data, { mode: isSample ? "sample" : "local" });
    const panel = publishPanel(imported, turn, isSample);
    const scan = render.querySelector("#scan");
    if (scan) scan.after(panel); else render.prepend(panel);
    announceLoaded(imported, isSample, render);
  } catch (error) { rejection(turn, error.message || "The selection could not be read."); }
}
/** Successful loads only: a polite status in the drop zone, then focus on the rendered record. */
function announceLoaded(imported, isSample, render) {
  if (dropStatus) {
    const id = imported.gate.data?.snapshot_id;
    dropStatus.textContent = isSample
      ? "Synthetic sample loaded below as a JSON-only preview. Nothing was uploaded."
      : `${imported.directory ? "Snapshot folder" : "snapshot.json"}${typeof id === "string" && id ? ` ${id.slice(0, 80)}` : ""} loaded below. Nothing was uploaded.`;
    // The status text stays a full sentence; the jump is an element after it.
    const review = el("a", { class: "text-link", href: "#publish-review", "data-review-link": "" }, ["Go to the publish\u00a0review\u00a0", el("span", { "aria-hidden": "true" }, ["↓"])]);
    review.addEventListener("click", event => {
      event.preventDefault();
      const heading = document.querySelector("#publish-review");
      if (!heading) return;
      // Instant: the page's smooth scrolling would leave the heading off screen while focused.
      heading.scrollIntoView?.({ block: "start", behavior: "instant" });
      heading.focus({ preventScroll: true });
    });
    dropStatus.append(review);
  }
  const heading = render.querySelector(".block > h2");
  if (heading) {
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
    heading.scrollIntoView?.({ block: "start" });
  }
}
function publishPanel(imported, turn, isSample = false) {
  destinationListeners?.abort();
  // The document's own AbortController: its signals are the ones its listeners accept.
  destinationListeners = new (document.defaultView?.AbortController || AbortController)();
  const { text, gate, verified, report, reasons, localFindings = [] } = imported;
  const reviewed = checkbox(imported.directory
    ? "I reviewed this REPORT.md, the excluded-material list, and the identifier scan. I want to publish only this snapshot JSON."
    : "I reviewed this snapshot JSON and its identifier scan. I want to publish only this snapshot JSON.");
  const button = el("button", { type: "button" }, ["Publish unlisted link"]);
  const status = el("p", { class: "status publish-status", role: "status" });
  status.tabIndex = -1;
  status.addEventListener("focus", () => status.scrollIntoView?.({ block: "nearest" }));
  const result = el("div", { class: "publish-result" });
  const workbench = gate.ok ? createWorkbench({data:gate.data,mode:"local"}) : null;
  const panel = el("section", { class: "publish" }, [
    el("p", { class: "eyebrow" }, ["Local review → optional publish"]),
    el("h2", { id: "publish-review", tabindex: -1 }, [verified && gate.ok ? "Ready for your review" : "Preview only"]),
    el("p", {}, ["Only snapshot.json is published. Report and artifact bodies stay in this browser. An unlisted link is readable by anyone who has it. Save the delete token."]),
  ]);
  if (report) {
    const details = el("details", { class: "report-review" }, [el("summary", {}, ["Read REPORT.md · local only"]), el("pre", {}, [report])]);
    panel.append(details);
  }
  if (!gate.ok) panel.append(banner("Publishing is blocked because the snapshot JSON failed the privacy or structure check. Correct the source capture and import again. There is no override."));
  if (isSample) panel.append(banner("This is the synthetic sample: a JSON-only preview with no report or artifact files. Publishing is disabled for it. To publish, choose a complete snapshot folder of your own."));
  else for (const reason of reasons) panel.append(banner(reason));
  if (verified) panel.append(el("p", { class: "verified-note" }, ["Selected file hashes, seal coverage, config metadata and package counts verified locally. This is not a substitute for running the collector’s own validate command or reviewing the capture."]));
  if (localFindings.length) panel.append(localFindingsBlock(localFindings));
  panel.append(reviewed.label);
  // Present only with local findings, so a clean capture keeps today's DOM.
  const acknowledged = localFindings.length ? checkbox(`I checked the ${plural(localFindings.length, "local file")} reported above. They stay on this machine; only snapshot.json is published.`) : null;
  if (acknowledged) { acknowledged.label.classList.add("local-ack"); acknowledged.input.setAttribute("data-local-ack", ""); panel.append(acknowledged.label); }
  // Where the link goes: its own block, so the review checkbox stays a direct child of .publish.
  const destination = verified && gate.ok && !isSample ? el("div", { class: "publish-destination", "data-publish-destination": "" }) : null;
  if (destination) panel.append(destination);
  panel.append(button, status, result);
  if (workbench) panel.append(workbench);
  let submitted = false;
  let receipt;
  let me = null;
  let choice = null;
  let checking = 0;
  const destinationId = `publish-destination-${turn}`;
  const signal = destinationListeners.signal;
  const check = async () => {
    if (!destination) return;
    const started = ++checking;
    const state = await fetchMe({ signal });
    if (started !== checking || turn !== generation || submitted || publishing) return;
    me = state;
    renderDestination();
  };
  const renderDestination = () => {
    if (!destination) return;
    const children = [el("p", { class: "kicker", id: destinationId }, ["Where it goes"])];
    if (me?.signedIn) {
      const name = `publish-destination-${turn}`;
      const account = el("input", { type: "radio", name, "data-destination": "account" });
      const anonymous = el("input", { type: "radio", name, "data-destination": "anonymous" });
      account.checked = choice !== "anonymous";
      anonymous.checked = choice === "anonymous";
      const who = me.label || `${providerName(me.provider)} account`;
      const accountText = [`Keep it in your account, signed in as ${who} (${providerName(me.provider)}). It stays up ${OWNED_DAYS} days and is listed on your account page.`];
      if (me.username) accountText.push(` It will also be at ${location.host}/${me.username}/latest, open to anyone who knows the name.`);
      if (isFull(me)) {
        const oldest = oldestSnapshot(me);
        if (oldest) accountText.push(` Your account already holds ${me.limit}, so publishing this one deletes the oldest: ${oldest.host || "host not recorded"}, published ${oldest.publishedAt || ""}.`);
      }
      const accountLabel = el("label", { class: "check" }, [account, ...accountText]);
      const anonymousLabel = el("label", { class: "check" }, [anonymous, `Publish without the account. The link lasts ${ANONYMOUS_DAYS} days and is not listed.`]);
      const choose = () => { choice = account.checked ? "account" : "anonymous"; };
      account.addEventListener("change", choose, { signal });
      anonymous.addEventListener("change", choose, { signal });
      children.push(el("div", { role: "radiogroup", "aria-labelledby": destinationId }, [accountLabel, anonymousLabel]));
    } else if (me && me.providers.length) {
      children.push(el("p", { class: "fine" }, [`Without an account this link lasts ${ANONYMOUS_DAYS} days. Signed in, it would stay up ${OWNED_DAYS} days and be listed in your account, which keeps your last ${HISTORY_LIMIT}.`]));
      const signin = el("a", { class: "text-link", href: "/account", target: "_blank", rel: "noopener", "data-account-signin": "" }, ["Sign in to keep it\u00a0", el("span", { "aria-hidden": "true" }, ["↗"])]);
      const recheck = el("button", { type: "button", class: "ghost", "data-account-recheck": "" }, ["I signed in, check again"]);
      recheck.addEventListener("click", check, { signal });
      children.push(el("div", { class: "recovery-actions" }, [signin, recheck]));
      children.push(el("p", { class: "fine" }, ["Sign-in opens in a new tab, so this review stays loaded here."]));
    } else {
      children.push(el("p", { class: "fine" }, [`Without an account this link lasts ${ANONYMOUS_DAYS} days.`]));
    }
    destination.replaceChildren(...children);
    sync();
  };
  const sync = () => {
    button.disabled = submitted || publishing || turn !== generation || !verified || !gate.ok || !reviewed.input.checked || (acknowledged !== null && !acknowledged.input.checked);
    for (const radio of destination ? destination.querySelectorAll("input[type=radio]") : []) radio.disabled = submitted || publishing;
  };
  reviewed.input.addEventListener("change", sync); acknowledged?.input.addEventListener("change", sync); sync();
  if (destination) {
    renderDestination();
    document.defaultView?.addEventListener("focus", check, { signal });
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") check(); }, { signal });
    // Another tab signing in or out changes the answer without any focus event here.
    onAccountChange(check, { signal });
    check();
  }
  button.addEventListener("click", async () => {
    if (button.disabled || turn !== generation || !inspectPublishText(text).ok) return;
    const keep = me?.signedIn === true && destination?.querySelector('[data-destination="account"]')?.checked === true;
    publishing = true; submitted = true; sync();
    for (const control of [input, folder, sample].filter(Boolean)) control.disabled = true;
    status.textContent = "Publishing your reviewed snapshot…";
    try {
      if (!receipt) {
        receipt = await createPublication();
        const saved = remember(receipt.id,receipt.delete_token);
        result.append(recoveryCard(receipt,saved));
      }
      const response = await fetch("/api/snapshots", { method: "POST", headers: publicationHeaders(receipt), body: text, credentials: keep ? "same-origin" : "omit", cache: "no-store", redirect: "error", referrerPolicy: "no-referrer" });
      const body = await response.json().catch(() => ({}));
      // Only the API’s pre-write validation responses are safe to retry. A 5xx may follow
      // a committed write or come from an intermediary after the write.
      if ([400, 413, 415].includes(response.status) && typeof body?.error === "string") {
        status.textContent = typeof body?.message === "string" ? body.message : "Publish rejected. No link was returned.";
        submitted = false;
        return;
      }
      if (response.status === 409 && body?.error === 'publication_conflict') {
        status.textContent = 'Publication conflict. No existing snapshot was replaced. Keep this receipt and contact the site operator; do not reuse it for a different snapshot.';
        status.focus();
        return;
      }
      if (response.status !== 201 && !(response.status === 200 && body?.replayed === true)) throw new Error("uncertain publish response");
      if (!matchingPublication(body,receipt)) throw new Error("unexpected response");
      status.textContent = "Published. Save your link and delete token below.";
      const outcome = publicationOutcome(body, receipt);
      rememberPublication({ id: body.id, path: body.path, expires_at: outcome.expiresAt, owner: outcome.owner });
      result.append(published(body, outcome, { keep, me }));
      workbench?.replaceWith(createWorkbench({data:gate.data,mode:"shared",id:body.id}));
      status.focus();
    } catch {
      status.textContent = receipt
        ? "The publish outcome is uncertain. Do not retry automatically. Your private recovery receipt below contains the prepared link and delete token, even if the response was lost. Open the link to check; a missing page does not prove a delayed request cannot finish."
        : "Publication could not be prepared securely. Nothing was uploaded. Reload the page before trying again.";
      // No blind retries after a network failure: they may create orphaned objects.
      status.focus();
    } finally {
      publishing = false;
      for (const control of [input, folder, sample].filter(Boolean)) control.disabled = false;
      sync();
    }
  });
  return panel;
}

const LOCAL_FINDING_ROWS = 50;
const RULE_LABELS = {
  uuid: "UUID",
  mac: "MAC address",
  ipv4: "IPv4 shape",
  ipv6: "IPv6 address",
  "machine-id": "machine-id or boot-id",
  "machine-id-shape": "32-hex token",
  email: "email",
  bearer: "bearer token",
  "private-key": "private key",
  "json-secret": "JSON secret field",
  "secret-assign": "secret-shaped assignment",
  "url-credential": "password in URL",
  "systemd-unit": "systemd unit instance",
};
function plural(count, noun) { return `${count} ${noun}${count === 1 ? "" : "s"}`; }
/** Local-only findings: paths, rule kinds and counts. Matched text never enters the DOM. */
function localFindingsBlock(findings) {
  const rows = findings.slice(0, LOCAL_FINDING_ROWS).map((finding, index) => {
    const kinds = finding.rules.map(rule => `${RULE_LABELS[rule.id] || rule.id} (${rule.review + rule.info})`);
    if (finding.truncated) kinds.push("scanned only in part");
    const total = finding.rules.reduce((n, rule) => n + rule.review + rule.info, 0);
    const pathId = `local-findings-row-${index}`;
    const labelled = column => ({ role: "cell", headers: `local-findings-column-${column} ${pathId}`, "aria-labelledby": `local-findings-column-${column} ${pathId}` });
    return el("tr", { role: "row" }, [
      el("th", { id: pathId, scope: "row", role: "rowheader" }, [el("code", {}, [finding.path])]),
      el("td", labelled(1), [
        el("span", { class: "local-findings-cell-label", "aria-hidden": "true" }, ["Identifier kinds (matches): "]),
        kinds.join(", "),
      ]),
      el("td", labelled(2), [
        el("span", { class: "local-findings-cell-label", "aria-hidden": "true" }, ["Total matches: "]),
        String(total),
      ]),
    ]);
  });
  const hidden = findings.length - rows.length;
  return el("section", { class: "local-findings", "aria-labelledby": "local-findings-title" }, [
    el("h3", { id: "local-findings-title" }, ["Local files with identifier-shaped text"]),
    el("p", {}, [`The identifier scan matched text in ${plural(findings.length, "local-only file")} from this folder. These files stay on this machine and are not uploaded: only snapshot.json is published. Matched values are not shown here; open the files locally if you want to check them.`]),
    el("div", { class: "table-wrap" }, [el("table", { role: "table" }, [
      el("caption", {}, [`Local-only files with identifier-shaped text (${findings.length})`]),
      el("thead", { role: "rowgroup" }, [el("tr", { role: "row" }, [
        el("th", { id: "local-findings-column-0", scope: "col", role: "columnheader" }, ["File"]),
        el("th", { id: "local-findings-column-1", scope: "col", role: "columnheader" }, ["Identifier kinds (matches)"]),
        el("th", { id: "local-findings-column-2", scope: "col", role: "columnheader" }, ["Total matches"]),
      ])]),
      el("tbody", { role: "rowgroup" }, rows),
    ])]),
    hidden > 0 ? el("p", { class: "local-findings-more" }, [`and ${plural(hidden, "more file")}`]) : null,
  ]);
}

function recoveryCard(receipt,saved) {
  const download=el('button',{type:'button',class:'ghost'},['Save private recovery receipt']);
  const status=el('p',{class:'recovery-status',role:'status'});
  const link=el('a',{href:receipt.path},[new URL(receipt.path,location.origin).href]);
  const card=el('details',{class:'recovery-card',open:''},[
    el('summary',{},['Private recovery receipt · prepared before upload']),
    el('p',{},['Prepared destination, not confirmation of publication. Keep this receipt if the response is interrupted. Anyone with the delete token can remove the published copy. Do not share the receipt.']),
    el('p',{class:'command-line'},[link]),
    el('p',{},['Delete token: ',el('code',{},[receipt.delete_token])]),
    el('p',{class:'muted'},[saved?'Delete token is also available in this tab until it closes.':'This browser could not keep the token in session storage. Save or copy this receipt before leaving.']),
    download,smallButton('Copy delete token',receipt.delete_token),status,
    el('p',{},['After closing this tab, open the saved receipt on the ',el('a',{href:'/recover',target:'_blank',rel:'noopener noreferrer'},['recovery page']),'.']),
  ]);
  download.addEventListener('click',()=>{
    let url;
    try{url=URL.createObjectURL(new Blob([recoveryText(receipt,location.origin)],{type:'application/json'}));const a=el('a',{href:url,download:'xsnapshot-private-recovery-'+receipt.id+'.json'});card.append(a);a.click();a.remove();status.textContent='Private recovery download requested. Keep it somewhere safe, separate from the public snapshot JSON.';}
    catch{status.textContent='Download could not start. Copy the prepared link and delete token instead.';}
    finally{if(url)setTimeout(()=>URL.revokeObjectURL(url),1000);}
  });
  return card;
}

function published(body, outcome, { keep, me }) {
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
  const copyToken = smallButton("Copy delete token", body.delete_token);
  const copyCurl = smallButton("Copy delete command", curl);
  // Kept in an account with a username: its newest-snapshot address comes first.
  if (outcome.owner && me?.username) {
    const path = `/${me.username}/latest`;
    const address = new URL(path, location.origin).href;
    wrap.append(
      el("p", {}, ["Your address"]),
      el("p", { class: "command-line", "data-result-address": "" }, [el("a", { href: path }, [address]), smallButton("Copy address", address)]),
      el("p", { class: "muted" }, ["Anyone who knows the name can open it. It shows your newest kept snapshot, so it moves on when you publish again."]),
    );
  }
  wrap.append(
    el("p", {}, ["Unlisted link"]),
    el("p", { class: "command-line" }, [link, copyLink]),
  );
  if (outcome.expiresAt) {
    wrap.append(
      el("p", {}, ["Expires"]),
      el("p", { class: "muted", "data-result-expires": "" }, [`${isoDay(outcome.expiresAt)} (UTC). ${outcome.owner ? `Kept in your account for ${OWNED_DAYS} days.` : `This link lasts ${ANONYMOUS_DAYS} days.`}`]),
    );
  }
  if (outcome.owner) {
    wrap.append(el("p", { class: "muted", "data-result-account": "" }, ["Listed on your ", el("a", { href: "/account" }, ["account page"]), "."]));
    if (outcome.rotatedId) {
      const rotated = me?.snapshots?.find(item => item.id === outcome.rotatedId);
      const described = rotated ? `${rotated.host || "host not recorded"}, published ${rotated.publishedAt}` : `/s/${outcome.rotatedId}`;
      wrap.append(el("p", { class: "muted", "data-result-rotated": "" }, ["Your account was full, so the oldest snapshot was deleted: ", described, "."]));
    }
  }
  if (keep && !outcome.owner) {
    wrap.append(el("p", { class: "muted", "data-result-not-kept": "" }, ["Not kept in your account: the site did not see you signed in when it was published. ", outcome.expiresAt ? "" : `This link lasts ${ANONYMOUS_DAYS} days.`]));
  }
  wrap.append(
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
    return true;
  } catch {
    // The on-page token is the copy of record.
    return false;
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
    if (copyStatus) copyStatus.textContent = "Copied to the clipboard.";
  } catch {
    button.textContent = "Copy failed";
    if (copyStatus) copyStatus.textContent = "Copy failed. Select the text and copy it manually.";
  }
  setTimeout(() => { button.textContent = original; }, 1200);
}

function banner(message, role) {
  return el("p", { class: "banner", ...(role ? { role } : {}) }, [message]);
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


