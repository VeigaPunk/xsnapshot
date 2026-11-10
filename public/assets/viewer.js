import { createInventoryTable, printInventories } from './inventory.js';
import { SCHEMA, scanSnapshot, validateSnapshot } from "./schema.js";
import { createWorkbench } from "./workbench.js";
import { deletionResult } from "./deletion.js";
import { fetchMe, isoDay, providerName } from "./account-state.js";

const KNOWN_KEYS = new Set([
  "schema", "snapshot_id", "captured_at", "collector", "host", "os", "omarchy",
  "hardware", "storage", "network", "services", "boot", "desktop", "dev", "docker",
  "agents", "packages", "config_footprint", "config_index", "privacy", "commands",
  "notes", "artifacts",
]);

// One controller owns every global listener belonging to the mounted record.
let recordAbort = null;

const SCAN_LABELS = {
  uuid: "UUID",
  mac: "MAC address",
  ipv4: "IPv4 shape",
  ipv6: "IPv6 address",
  "machine-id": "machine-id or boot-id",
  "machine-id-shape": "32-hex token",
  email: "email",
  "url-credential": "password in URL",
  "systemd-unit": "systemd unit instance",
  "json-secret": "JSON secret field",
  bearer: "bearer token",
  "private-key": "private key",
  "secret-assign": "secret-shaped assignment",
};

// Whose record this is, said plainly: the Summary pill and the page eyebrow.
const MODES = {
  sample: { pill: "Synthetic sample", eyebrow: () => "Synthetic sample · read-only" },
  shared: { pill: "Shared · unlisted", eyebrow: (data, expires) => `Shared snapshot · unlisted · captured ${captureDate(data)}${expires ? ` · expires ${expires}` : ""}` },
  address: { pill: "Public address", eyebrow: (data, expires) => `Public address · captured ${captureDate(data)}${expires ? ` · expires ${expires}` : ""}` },
  local: { pill: "Local preview", eyebrow: () => "Local preview · nothing uploaded" },
};
function captureDate(data) {
  const value = data && typeof data.captured_at === "string" ? data.captured_at : "";
  return /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : "date not recorded";
}
function markMode(mode, data, expires = "") {
  const target = document.querySelector("[data-viewer-mode]");
  if (target) target.textContent = MODES[mode].eyebrow(data, expires);
}

export function renderSnapshot(root, data, { mode = "local" } = {}) {
  recordAbort?.abort();
  recordAbort = null;
  root.replaceChildren();
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    root.append(viewerState("The snapshot is not a JSON object", "This file is not a JSON object. Choose a snapshot.json produced by the collector, or explore the synthetic sample."));
    return { ok: false, publishable: false, scan: null };
  }
  if (data.schema !== SCHEMA) {
    root.append(viewerState("This schema cannot be displayed", `This viewer reads schema ${SCHEMA}. This file says ${schemaLabel(data)}. Unknown schema versions are not rendered.`));
    return { ok: false, publishable: false, scan: null };
  }

  const validation = validateSnapshot(data);
  const scan = scanSnapshot(data);
  const host = asObject(data.host);
  const hw = asObject(data.hardware);
  if (host.hostname) document.title = `${host.hostname} · xsnapshot`;

  const blocks = [];
  const add = (id, title, nodes) => {
    const present = (nodes || []).filter(Boolean);
    if (!present.length) return;
    blocks.push({
      id,
      title,
      node: el("section", { id, class: "block" }, [el("h2", { tabindex: "-1" }, [title]), present]),
    });
  };

  add("summary", "Summary", [summaryBlock(data, host, hw, MODES[mode] ? mode : "local")]);
  add("scan", "Redaction preview", [scanBlock(scan)]);
  add("specs", "Specs", [specsBlock(data, host, hw)]);
  add("components", "Components", [componentsBlock(hw)]);
  add("storage", "Storage", [storageBlock(data.storage)]);
  add("wiring", "Wiring", [wiringBlock(data.network)]);
  add("boot", "Boot", [bootBlock(data.boot)]);
  add("desktop", "Desktop", [desktopBlock(data.desktop)]);
  add("services", "Services", [servicesBlock(data.services)]);
  add("packages", "Packages", [packagesBlock(data.packages)]);
  add("tooling", "Tooling", [toolingBlock(data.dev)]);
  add("containers", "Containers", [containersBlock(data.docker)]);
  add("agents", "Agents", [agentsBlock(data.agents)]);
  add("configs", "Configs", [configsBlock(data)]);
  add("artifacts", "Artifacts", [artifactsBlock(data.artifacts)]);
  add("privacy", "Privacy", [privacyBlock(data.privacy)]);
  add("commands", "Commands", [commandsBlock(data.commands)]);
  add("notes", "Notes", [notesBlock(data.notes)]);
  add("other", "Other fields", [otherBlock(data)]);

  const nav = el("nav", { class: "sidenav", "aria-label": "Snapshot sections" }, [
    blocks.map((block) => el("a", { href: `#${block.id}` }, [block.title])),
  ]);
  const article = el("div", { class: "sections" }, blocks.map((block) => block.node));
  const Controller = root.ownerDocument.defaultView?.AbortController || AbortController;
  const controller = new Controller();
  recordAbort = controller;
  const jump = sectionJump(blocks, controller.signal);
  root.append(el("div", { class: "layout" }, [nav, jump, article]));
  markMode(MODES[mode] ? mode : "local", data);
  const markCurrent = trackSections([nav, jump.querySelector("nav")], blocks, controller);
  const view = root.ownerDocument.defaultView;
  // Each history entry carries its own scroll position. Chromium restores it
  // natively on Back/Forward; Firefox does not for same-document pushState
  // entries, so popstate re-applies it.
  const rememberScroll = () => view.history.replaceState({ ...view.history.state, snapshotScrollY: view.scrollY }, "");
  view.addEventListener("popstate", (event) => {
    if (typeof event.state?.snapshotScrollY === "number") view.scrollTo({ top: event.state.snapshotScrollY, behavior: "instant" });
  }, { signal: controller.signal });
  for (const link of root.querySelectorAll(".sidenav a, .section-jump a")) {
    link.addEventListener("click", event => {
      if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      const section = document.getElementById(link.hash.slice(1));
      const heading = section?.querySelector("h2");
      if (!section || !heading) return;
      // Jump synchronously: open folds make the browser's deferred native
      // anchor stale on long records. scrollIntoView honours scroll-padding plus
      // the section scroll-margin, clearing the top bar and the compact menu.
      link.closest(".section-jump")?.removeAttribute("open");
      rememberScroll();
      if (link.hash !== view.location.hash) view.history.pushState(null, "", link.hash);
      heading.focus({ preventScroll: true });
      section.scrollIntoView({ behavior: "instant", block: "start" });
      rememberScroll();
      markCurrent();
    });
  }

  if (!validation.ok) {
    root.prepend(note(validation.errors.join(" ")));
  }
  return { ok: true, publishable: validation.ok, scan, validation };
}

export async function boot(root) {
  const embedded = document.getElementById("xsnapshot-data");
  if (embedded && embedded.textContent.trim()) {
    let data;
    try {
      data = JSON.parse(embedded.textContent);
    } catch {
      root.append(viewerState("The stored JSON cannot be read", "The stored snapshot JSON could not be parsed. The record was not rendered. Ask the publisher for a new link, or recover a saved publication receipt.", { recovery: true }));
      return;
    }
    // The server names the stored id and the address it was asked for; a page
    // without them (the static viewer) is a local preview.
    const shareId = /^[0-9a-f]{32}$/.test(root.dataset.shareId || "") ? root.dataset.shareId : location.pathname.match(/^\/s\/([0-9a-f]{32})$/)?.[1];
    const sharePath = shareId ? root.dataset.sharePath || `/s/${shareId}` : "";
    const mode = !shareId ? "local" : sharePath === `/s/${shareId}` ? "shared" : "address";
    const expires = shareId ? isoDay(root.getAttribute("data-expires")) : "";
    const rendered = renderSnapshot(root, data, { mode });
    if (rendered.ok) markMode(mode, data, expires);
    if (rendered.ok && shareId) root.prepend(createWorkbench({data,mode:"shared",id:shareId}));
    if (rendered.ok && mode === "address") root.prepend(addressNote(sharePath, shareId));
    root.append(deletePanel({ expires, id: shareId }));
    revealHash(root);
    return;
  }

  const demo = new URLSearchParams(location.search).get("demo") === "1";
  if (demo) root.replaceChildren();
  if (!demo) {
    if (!root.querySelector(".viewer-state")) root.append(viewerState("A machine, ready when you are", "No snapshot is loaded here. Open your snapshot.json for a local-only preview, or start with the built-in synthetic machine. Nothing uploads before you explicitly publish."));
    return;
  }
  try {
    const response = await fetch("/fixtures/sample-snapshot.json");
    if (!response.ok) throw new Error(String(response.status));
    const data = await response.json();
    const rendered = renderSnapshot(root, data, { mode: "sample" });
    if (rendered.ok) markMode("sample", data);
    root.prepend(createWorkbench({data,mode:"sample"}));
  } catch {
    root.replaceChildren(viewerState("The sample could not be loaded", "The sample fixture could not be loaded. Retry the sample, or open your own snapshot.json instead.", { retry: true }));
    return;
  }
  revealHash(root);
}

// The record renders after load (and after a fetch for the sample), so the
// browser's own jump to a #section in the URL finds nothing. Repeat it once.
// Section ids are plain ASCII, so the raw hash is looked up without decoding;
// a malformed hash simply matches nothing.
function revealHash(root) {
  const id = location.hash.slice(1);
  const target = id ? document.getElementById(id) : null;
  const heading = target?.querySelector("h2");
  if (target && heading && root.contains(target)) {
    heading.focus({ preventScroll: true });
    if (typeof target.scrollIntoView === "function") target.scrollIntoView({ behavior: "instant", block: "start" });
  }
}

function viewerState(title, message, { retry = false, recovery = false } = {}) {
  const actions = [
    el("a", { class: retry ? "button ghost" : "button", href: retry ? "/view?demo=1" : "/#share" }, [retry ? "Retry the sample" : "Open a snapshot"]),
    el("a", { class: "text-link", href: retry ? "/#share" : "/view?demo=1" }, [retry ? "Open your JSON" : "Explore the sample"]),
  ];
  if (recovery) actions.push(el("a", { class: "text-link", href: "/recover" }, ["Recover a publication"]));
  return el("section", { class: "viewer-state", "aria-labelledby": "viewer-state-title" }, [
    el("p", { class: "kicker" }, ["SNAPSHOT VIEWER"]),
    el("h2", { id: "viewer-state-title" }, [title]),
    el("p", { class: "viewer-state-message" }, [message]),
    el("div", { class: "viewer-state-actions" }, actions),
  ]);
}

// A complete native disclosure replaces the clipped horizontal rail on small
// screens. Its open list overlays the record, so Escape, an outside press and
// focus leaving it all close it.
function sectionJump(blocks, signal) {
  const summary = el("summary", {}, [
    el("span", {}, ["Jump to a section"]),
    el("span", { class: "muted" }, [`${blocks.length} sections`]),
  ]);
  const jump = el("details", { class: "section-jump" }, [
    summary,
    el("nav", { "aria-label": "Jump to a snapshot section" }, blocks.map((block) => el("a", { href: `#${block.id}` }, [block.title]))),
  ]);
  jump.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || !jump.open) return;
    event.preventDefault();
    jump.open = false;
    summary.focus();
  });
  jump.addEventListener("focusout", (event) => {
    if (jump.open && event.relatedTarget && !jump.contains(event.relatedTarget)) jump.open = false;
  });
  const outside = (event) => {
    if (jump.open && !jump.contains(event.target)) jump.open = false;
  };
  document.addEventListener("pointerdown", outside, { capture: true, signal });
  if (typeof window === "object" && typeof window.matchMedia === "function") {
    window.matchMedia("(max-width: 1000px)").addEventListener("change", (event) => {
      if (!event.matches) jump.open = false;
    }, { signal });
  }
  return jump;
}

const app = document.getElementById("xsnapshot-app");
const printable = app || document.querySelector("[data-stage]");
if (printable) {
  if (app) boot(app);
  if (typeof window === "object" && typeof window.addEventListener === "function") {
    window.addEventListener("beforeprint", () => preparePrint(printable));
    window.addEventListener("afterprint", () => restorePrint(printable));
  }
}

const printRestores = new WeakMap();
function preparePrint(root) {
  if (printRestores.has(root)) return;
  const folds = [...root.querySelectorAll("details.fold:not([open])")];
  for (const fold of folds) fold.open = true;
  const restoreTables = printInventories(root);
  printRestores.set(root, () => {
    restoreTables();
    for (const fold of folds) fold.open = false;
  });
}
function restorePrint(root) {
  const restore = printRestores.get(root);
  printRestores.delete(root);
  restore?.();
}

function summaryBlock(data, host, hw, mode) {
  const memory = asObject(hw.memory);
  const gpu = asObject(hw.gpu);
  const cpu = asObject(hw.cpu);
  const packages = asObject(data.packages);
  const privacy = asObject(data.privacy);
  const rows = (pairs) => pairs.map(([label, value]) => el("div", {}, [el("dt", {}, [label]), el("dd", {}, [shown(value)])]));
  // The same record vocabulary as the landing hero: path bar, host, meta, spec rows, counts.
  return el("div", { class: "record" }, [
    el("div", { class: "record-bar" }, [
      el("span", { class: "record-path" }, [`snapshots/${data.snapshot_id || "snapshot"}/`]),
      el("span", { class: "pill" }, [MODES[mode].pill]),
    ]),
    el("div", { class: "record-body" }, [
      el("p", { class: "record-host" }, [shown(host.hostname)]),
      el("p", { class: "meta" }, [
        [data.captured_at || "undated", SCHEMA, collectorLabel(data.collector)].filter(Boolean).join(" · "),
      ]),
      el("dl", { class: "record-specs" }, rows([
        ["OS", asObject(data.os).pretty_name || host.os],
        ["Kernel", host.kernel],
        ["CPU", cpu.model],
        ["Memory", memory.total_human],
        ["GPU", gpu.name],
      ])),
      el("dl", { class: "record-counts" }, rows([
        ["Packages", numberOrDash(packages.all_count)],
        ["Configs", numberOrDash(privacy.config_files_captured)],
        ["Redactions", numberOrDash(privacy.redactions_applied)],
      ])),
    ]),
  ]);
}

function scanBlock(scan) {
  const clean = scan.reviewCount === 0;
  const intro = clean
    ? "Nothing that blocks publishing: no UUID, MAC, routable or private IP address, machine-id, email, URL password, bearer, private-key, or secret-assignment patterns in this JSON. Addresses should already be placeholders such as <ip>, <ipv6>, <mac>, <uuid>, <email>, and <redacted>. A pattern scan is not proof of anonymity."
    : "These matches block publishing. Correct the source capture, then import it again. There is no publish-anyway override.";
  const bits = [el("p", {}, [intro])];
  if (scan.infoCount) {
    bits.push(el("p", { class: "muted" }, [
      `${scan.infoCount} informational match${scan.infoCount === 1 ? "" : "es"}: IPv4-shaped package versions, loopback or unspecified IPv4 (127.0.0.0/8, 0.0.0.0), and systemd unit instance names. They do not block publishing; check instance names for user, VPN or profile names.`,
    ]));
  }
  if (scan.truncated) {
    bits.push(el("p", { class: "muted" }, ["A very long field was scanned only in part."]));
  }
  if (scan.findings.length) {
    bits.push(el("ul", { class: "hits" }, scan.findings.map((hit) => el("li", {}, [
      el("span", { class: hit.severity === "review" ? "tag bad" : "tag" }, [SCAN_LABELS[hit.id] || hit.id]),
      " ",
      el("code", {}, [hit.match]),
      el("span", { class: "muted path" }, [` ${hit.path}`]),
    ]))));
  }
  return el("div", { class: clean ? "scan ok" : "scan warn" }, bits);
}

function specsBlock(data, host, hw) {
  const cpu = asObject(hw.cpu);
  const memory = asObject(hw.memory);
  const gpu = asObject(hw.gpu);
  const board = asObject(hw.board);
  const os = asObject(data.os);
  const omarchy = asObject(data.omarchy);
  return el("div", {}, [
    specGrid([
      ["Hostname", host.hostname],
      ["Chassis", host.chassis],
      ["Machine", host.machine],
      ["OS", os.pretty_name || host.os],
      ["OS id", os.id || host.os_id],
      ["OS version", os.build_id || host.os_version],
      ["Kernel", host.kernel || os.kernel],
      ["Architecture", host.architecture || os.arch],
      ["CPU", cpu.model],
      ["Sockets", cpu.sockets],
      ["Cores", cpu.cores],
      ["Threads", cpu.threads],
      ["CPU min MHz", cpu.min_mhz],
      ["CPU max MHz", cpu.max_mhz],
      ["Microcode", cpu.microcode],
      ["Virtualization", cpu.virtualization],
      ["Memory", memory.total_human],
      ["Memory bytes", numberOrDash(memory.total_bytes)],
      ["GPU", gpu.name],
      ["VRAM", gpu.vram],
      ["GPU driver", gpu.driver],
      ["GPU power", gpu.power_limit],
      ["Board", board.model],
      ["Board version", board.version],
      ["Firmware", board.bios],
      ["Firmware date", board.bios_date],
      ["System product", board.system_product],
      ["Omarchy", omarchy.version],
      ["Omarchy branch", omarchy.branch],
      ["Omarchy channel", omarchy.channel],
      ["Last package update", omarchy.last_package_update],
    ]),
    extraFields(hw, ["cpu", "memory", "gpu", "board", "devices", "usb"]),
  ]);
}

function componentsBlock(hw) {
  if (!hw || !Object.keys(hw).length) return null;
  const memory = asObject(hw.memory);
  const parts = [
    fold("PCI devices", hw.devices),
    fold("USB devices", hw.usb),
    lineList("Memory modules", memory.modules),
  ].filter(Boolean);
  return parts.length ? el("div", {}, parts) : null;
}

function storageBlock(storage) {
  const data = asObject(storage);
  if (!Object.keys(data).length) return null;
  const tree = data.lsblk_json && Array.isArray(data.lsblk_json.blockdevices)
    ? el("div", { class: "tree" }, data.lsblk_json.blockdevices.map((node) => renderDisk(node)))
    : null;
  return el("div", {}, [
    tree ? el("div", {}, [el("h3", {}, ["Block devices"]), tree]) : null,
    fold("df", data.df),
    fold("Swap", data.swap),
    fold("zram", data.zram),
    fold("Snapper", data.snapper),
    fold("Encryption", data.encryption),
    extraFields(data, ["lsblk_json", "df", "swap", "zram", "snapper", "encryption"]),
  ]);
}

function wiringBlock(network) {
  const data = asObject(network);
  if (!Object.keys(data).length) return null;
  return el("div", {}, [
    el("p", { class: "muted" }, [
      "Interfaces, routes, resolver, listeners, and firewall as the collector recorded them.",
    ]),
    fold("Interfaces", data.links),
    fold("Routes", data.routes),
    fold("Resolver", data.dns),
    fold("Listeners", data.listeners),
    fold("Firewall", data.firewall),
    fold("rfkill", data.rfkill),
    extraFields(data, ["links", "routes", "listeners", "dns", "firewall", "rfkill"]),
  ]);
}

function bootBlock(boot) {
  const data = asObject(boot);
  if (!Object.keys(data).length) return null;
  return el("div", {}, [
    fold("bootctl", data.bootctl),
    fold("UEFI entries", data.efibootmgr),
    fold("Secure Boot", data.secure_boot),
    fold("TPM", data.tpm),
    fold("Kernel command line", data.cmdline, true),
    extraFields(data, ["bootctl", "efibootmgr", "secure_boot", "tpm", "cmdline"]),
  ]);
}

function desktopBlock(desktop) {
  const data = asObject(desktop);
  if (!Object.keys(data).length) return null;
  return el("div", {}, [
    specGrid([
      ["Session", data.hyprland],
      ["Theme", data.theme],
      ["Waybar", data.waybar],
    ]),
    fold("Environment", data.env),
    fold("Monitors", data.monitors),
    fold("Bindings", data.bindings),
    fold("Locale", data.locale),
    fold("Time", data.time),
    fold("Audio", data.audio),
    extraFields(data, ["env", "hyprland", "monitors", "bindings", "theme", "waybar", "locale", "time", "audio"]),
  ]);
}

function servicesBlock(services) {
  const data = asObject(services);
  if (!Object.keys(data).length) return null;
  return el("div", {}, [
    fold("Enabled system units", data.system_enabled),
    fold("Running system services", data.system_running),
    fold("Timers", data.timers),
    fold("Enabled user units", data.user_enabled),
    fold("Running user services", data.user_running),
    fold("Failed system units", data.failed),
    fold("Failed user units", data.user_failed),
    extraFields(data, ["system_enabled", "system_running", "timers", "user_enabled", "user_running", "failed", "user_failed"]),
  ]);
}

function packagesBlock(packages) {
  const data = asObject(packages);
  if (!Object.keys(data).length) return null;
  const hints = [];
  const unavailable = [["all", "Installed"], ["explicit", "Explicit"], ["foreign", "Foreign"]]
    .filter(([key]) => data[key] === null && data[`${key}_count`] === null).map(([, label]) => label);
  if (unavailable.length) hints.push(`${unavailable.join(", ")}: unavailable or not applicable, not confirmed empty.`);
  if (typeof data.all_count === "number" && Array.isArray(data.all) && data.all_count !== data.all.length) {
    hints.push(`The recorded count of all packages (${data.all_count}) does not match the ${data.all.length} entries listed.`);
  }
  if (typeof data.explicit_count === "number" && Array.isArray(data.explicit) && data.explicit_count !== data.explicit.length) {
    hints.push(`The recorded count of explicitly installed packages (${data.explicit_count}) does not match the ${data.explicit.length} entries listed.`);
  }
  if (typeof data.foreign_count === "number" && Array.isArray(data.foreign) && data.foreign_count !== data.foreign.length) {
    hints.push(`The recorded count of foreign packages (${data.foreign_count}) does not match the ${data.foreign.length} entries listed.`);
  }
  return el("div", {}, [
    specGrid([
      ...(typeof data.manager === "string" ? [["Package manager", data.manager]] : []),
      ["Installed", numberOrDash(data.all_count)],
      ["Explicit", numberOrDash(data.explicit_count)],
      ["Foreign", numberOrDash(data.foreign_count)],
    ]),
    hints.length ? el("p", { class: "muted" }, [hints.join(" ")]) : null,
    lineList("Explicit", data.explicit),
    lineList("Foreign", data.foreign),
    lineList("Largest", data.largest),
    lineList("All installed", data.all),
    extraFields(data, ["manager", "explicit_count", "all_count", "foreign_count", "foreign", "explicit", "all", "largest"]),
  ]);
}

function toolingBlock(dev) {
  const data = asObject(dev);
  if (!Object.keys(data).length) return null;
  return el("div", {}, [
    data.tools && typeof data.tools === "object" ? specGrid(Object.entries(data.tools)) : null,
    fold("npm global", data.npm_global),
    fold("Cargo", data.cargo_installed),
    fold("pip user", data.pip_user),
    fold("Ruby gems", data.gem_local),
    lineList("Projects", data.projects),
    lineList("Manifests", data.manifests),
    extraFields(data, ["tools", "npm_global", "cargo_installed", "pip_user", "gem_local", "projects", "manifests"]),
  ]);
}

function containersBlock(docker) {
  const data = asObject(docker);
  if (!Object.keys(data).length) return null;
  const info = asObject(data.info), statuses = asObject(data.section_status);
  const label = (labels, value) => typeof value === "string" && Object.hasOwn(labels, value) ? labels[value] : null;
  const summary = label({
    captured: "Capture reported complete", partial: "Partial Docker inventory",
    unavailable: "Docker inventory unavailable",
  }, data.capture_status) || "Docker capture status not recorded";
  const statusText = status => label({
    captured: "Captured", not_attempted: "Not queried", command_failed: "Query failed",
    timeout: "Query timed out", command_unavailable: "Command unavailable",
    invalid_response: "Invalid response",
  }, status) || "Capture status unknown";
  const knownLocal = data.transport === "local-unix-socket-only";
  const section = (key, title) => {
    const status = statuses[key], lines = data[key];
    const valid = Array.isArray(lines) && lines.every(line => typeof line === "string");
    return el("div", { class: "docker-section", "data-docker-section": key }, [
      el("h3", {}, [title]),
      el("p", { class: "muted" }, [statusText(status)]),
      valid && lines.length ? lineList("Recorded entries", lines) :
        el("p", {}, [status === "captured" && valid ? "No entries returned by this query." :
          status === "captured" ? "The recorded inventory has an unsupported format." :
          "No verified inventory here. This does not mean none exist."]),
      valid && lines.length && status !== "captured" ?
        el("p", { class: "muted" }, ["Recorded values are shown, but successful capture is not confirmed."]) : null,
    ]);
  };
  return el("div", {}, [
    el("div", { class: "banner docker-status" }, [
      el("strong", {}, [summary]),
      el("p", {}, [knownLocal ?
        "The collector reports local Unix transport only. Remote, custom and Docker Desktop contexts are omitted. A local socket does not verify the daemon’s identity or physical location." :
        "This snapshot does not record a local-only Docker transport. Do not assume the inventory belongs to a daemon on this PC."]),
      el("p", {}, ["Capture statuses are recorded claims, not independently verified by this website. Missing or failed queries never prove resources are absent."]),
    ]),
    el("div", { class: "docker-section", "data-docker-section": "info" }, [
      el("h3", {}, ["Daemon details"]), el("p", { class: "muted" }, [statusText(statuses.info)]),
      Object.keys(info).length ? specGrid(Object.entries(info).map(([key, value]) => [key, present(value)])) :
        el("p", {}, ["No daemon details recorded."]),
      Object.keys(info).length && statuses.info !== "captured" ?
        el("p", { class: "muted" }, ["Recorded values are shown, but successful capture is not confirmed."]) : null,
    ]),
    section("containers", "Containers"), section("images", "Images"),
    section("volumes", "Volumes"), section("networks", "Networks"),
    extraFields(data, ["info", "containers", "images", "volumes", "networks", "capture_status", "section_status", "transport", "daemon_identity_verified", "socket_kind", "reason"]),
  ]);
}

function agentsBlock(agents) {
  const data = asObject(agents);
  if (!Object.keys(data).length) return null;
  const roles = asObject(data.omp_model_roles);
  return el("div", {}, [
    specGrid([
      ["OMP agents", data.omp_agents],
      ["Devin agents", data.devin_agents],
      ["Devin theme", data.devin_theme],
      ["Devin model", data.devin_model],
      ["Skills", data.agents_skills],
      ["Codex config", data.codex_config],
      ["Grok config", data.grok_config],
      ["Kimi config", data.kimi_tui_config],
      ["Claude settings", data.claude_settings],
    ]),
    Object.keys(roles).length ? el("div", {}, [el("h3", {}, ["OMP model roles"]), specGrid(Object.entries(roles))]) : null,
    lineList("OpenCode configs", data.opencode_configs),
    extraFields(data, [
      "omp_agents", "omp_model_roles", "devin_agents", "devin_theme", "devin_model",
      "agents_skills", "opencode_configs", "codex_config", "grok_config", "kimi_tui_config", "claude_settings",
    ]),
  ]);
}

function configsBlock(data) {
  const footprint = asObject(data.config_footprint);
  const index = Array.isArray(data.config_index) ? data.config_index : [];
  if (!index.length && !Object.keys(footprint).length) return null;
  const rows = index.map((entry) => {
    const item = asObject(entry);
    return [
      shown(item.path),
      shown(item.source),
      formatBytes(item.bytes),
      numberOrDash(item.redactions),
      typeof item.snapshot_sha256 === "string" ? item.snapshot_sha256 : "—",
    ];
  });
  const areaRows = Object.entries(footprint).map(([area, info]) => {
    const bucket = asObject(info);
    return [area, numberOrDash(bucket.files), formatBytes(bucket.bytes)];
  });
  return el("div", {}, [
    el("p", { class: "muted" }, [
      "snapshot.json indexes allow-listed config files. The file bodies stay in the local snapshot folder (applied/ and etc/) and are not part of this JSON.",
    ]),
    areaRows.length ? table(["Area", "Files", "Bytes"], areaRows, "Config footprint") : null,
    rows.length ? filterTable(
      ["Path", "Source", "Bytes", "Redactions", "SHA-256"],
      rows,
      "Search config index", "Captured config index",
    ) : null,
  ]);
}

function artifactsBlock(artifacts) {
  if (!Array.isArray(artifacts) || !artifacts.length) return null;
  const rows = artifacts.map((item) => {
    const entry = asObject(item);
    return [
      shown(entry.path),
      formatBytes(entry.bytes),
      typeof entry.sha256 === "string" ? entry.sha256 : "—",
    ];
  });
  return el("div", {}, [
    el("p", { class: "muted" }, [
      `${artifacts.length} artifact rows. Hashes refer to files in the local snapshot folder. data/snapshot.json itself is not in this list.`,
    ]),
    filterTable(["Path", "Bytes", "SHA-256"], rows, "Search artifact index", "Captured artifacts"),
  ]);
}

function privacyBlock(privacy) {
  const data = asObject(privacy);
  if (!Object.keys(data).length) return null;
  const excluded = Array.isArray(data.excluded) ? data.excluded : [];
  return el("div", {}, [
    data.policy ? el("p", {}, [String(data.policy)]) : null,
    specGrid([
      ["Redactions applied", data.redactions_applied],
      ["Config files captured", data.config_files_captured],
      ["Artifact seal", data.artifact_seal],
    ]),
    excluded.length ? el("ul", {}, excluded.map((item) => el("li", {}, [String(item)]))) : null,
    extraFields(data, ["policy", "excluded", "redactions_applied", "config_files_captured", "artifact_seal"]),
  ]);
}

function commandsBlock(commands) {
  if (!Array.isArray(commands) || !commands.length) return null;
  const rows = commands.map((item) => {
    const entry = asObject(item);
    return [
      shown(entry.command),
      numberOrDash(entry.returncode),
      formatBytes(entry.stdout_bytes),
      formatBytes(entry.stderr_bytes),
      shown(entry.started_at),
    ];
  });
  return el("div", {}, [
    el("p", { class: "muted" }, ["Command output is stored in the local system/ files. This index records the invocation only."]),
    filterTable(["Command", "Exit", "stdout", "stderr", "Started"], rows, "Search recorded commands", "Recorded command invocations"),
  ]);
}

function notesBlock(notes) {
  if (!Array.isArray(notes) || !notes.length) return null;
  return el("ul", {}, notes.map((item) => el("li", {}, [String(item)])));
}

function otherBlock(data) {
  const extra = Object.keys(data).filter((key) => !KNOWN_KEYS.has(key));
  if (!extra.length) return null;
  return el("div", {}, extra.map((key) => fold(key, jsonText(data[key]), true)));
}

function extraFields(obj, known) {
  if (!obj || typeof obj !== "object") return null;
  const extra = Object.keys(obj).filter((key) => !known.includes(key));
  if (!extra.length) return null;
  return el("div", {}, [el("h3", {}, ["Additional fields"]), extra.map((key) => fold(key, jsonText(obj[key])))]);
}

function renderDisk(node) {
  const item = asObject(node);
  const mounts = Array.isArray(item.mountpoints) ? item.mountpoints.filter(Boolean).join(", ") : "";
  const bits = [item.size, item.type, item.fstype, item.model, item.tran, mounts].filter((part) => part);
  const row = el("div", { class: "disk" }, [
    el("strong", {}, [shown(item.name)]),
    bits.length ? el("span", { class: "muted" }, [` ${bits.join(" · ")}`]) : null,
  ]);
  const children = Array.isArray(item.children) ? item.children.map(renderDisk) : [];
  return el("div", {}, [row, children.length ? el("div", { class: "disk-children" }, children) : null]);
}

// Marks the link of the section in view (aria-current) in the sidenav and the
// compact menu; presentation only. The section in view is the last one whose
// top has crossed the reading line (top bar + 100px), or the last one on
// screen once the page cannot scroll further. Scroll and resize drive it,
// coalesced to one measurement per frame. Returns the update so a
// programmatic jump can mark its destination immediately.
function trackSections(navs, blocks, controller) {
  const { signal } = controller;
  const view = typeof window === "object" ? window : null;
  if (!view || typeof view.addEventListener !== "function" || typeof view.requestAnimationFrame !== "function" || !blocks.length) return () => {};
  const linkLists = navs.map((nav) => [...nav.querySelectorAll("a")]);
  let current;
  let frame = 0;
  const update = () => {
    if (blocks.some((block) => !block.node.isConnected)) {
      controller.abort();
      if (recordAbort === controller) recordAbort = null;
      return;
    }
    const topbarBottom = document.querySelector(".topbar")?.getBoundingClientRect().bottom ?? 80;
    const atEnd = Math.ceil(view.scrollY + view.innerHeight) >= document.documentElement.scrollHeight - 2;
    const line = atEnd ? view.innerHeight : topbarBottom + 100;
    const active = blocks.filter((block) => block.node.getBoundingClientRect().top <= line).at(-1) || blocks[0];
    if (active.node === current) return;
    current = active.node;
    blocks.forEach((block, index) => {
      for (const links of linkLists) {
        if (block.node === current) links[index].setAttribute("aria-current", "location");
        else links[index].removeAttribute("aria-current");
      }
    });
  };
  const schedule = () => {
    if (!signal.aborted && !frame) frame = view.requestAnimationFrame(() => { frame = 0; update(); });
  };
  view.addEventListener("scroll", schedule, { passive: true, signal });
  view.addEventListener("resize", schedule, { passive: true, signal });
  signal.addEventListener("abort", () => {
    if (frame) view.cancelAnimationFrame(frame);
    frame = 0;
  }, { once: true });
  schedule();
  return update;
}

/** The address this page was opened at, as the link to share, with the fixed `/s/<id>` beside it. */
function addressNote(path, id) {
  if (!/^\/[a-z0-9-]+(?:\/(?:latest|lkg|\d{4}-\d{2}-\d{2}))?$/.test(path)) return el("span");
  const url = new URL(path, location.origin).href;
  const fixed = new URL(`/s/${id}`, location.origin).href;
  const copy = el("button", { type: "button", class: "ghost", "data-address-copy": "" }, ["Copy address"]);
  copy.addEventListener("click", async () => {
    let copied = true;
    try { await navigator.clipboard.writeText(url); } catch { copied = false; }
    copy.textContent = copied ? "Copied" : "Copy failed";
    setTimeout(() => { copy.textContent = "Copy address"; }, 1200);
  });
  return el("section", { class: "address-note", "data-share-address": "", "aria-label": "Address" }, [
    el("p", { class: "command-line" }, [el("a", { href: path }, [url]), copy]),
    el("p", { class: "muted" }, [
      "Anyone who knows the username can open this address; it can point at a newer snapshot later. This exact snapshot stays at ",
      el("a", { href: `/s/${id}` }, [fixed]), ".",
    ]),
  ]);
}

function deletePanel({ expires = "", id = "" } = {}) {
  if (!/^[0-9a-f]{32}$/.test(id || "")) return el("span");
  const input = el("input", {
    id: "delete-token", type: "password", autocomplete: "off", spellcheck: "false",
    placeholder: "Delete token",
  });
  const status = el("p", { class: "status", role: "status" });
  try {
    const saved = sessionStorage.getItem(`xsnapshot:delete:${id}`);
    if (saved) {
      input.value = saved;
      status.textContent = "Token filled from this browser tab. The token itself is not stored on the server.";
    }
  } catch { /* sessionStorage can be unavailable. */ }
  const consent = el("input", { type: "checkbox", "data-delete-consent": "" });
  const button = el("button", { type: "submit", disabled: "" }, ["Delete snapshot"]);
  let deleting = false;
  let deleted = false;
  let owner = false;
  const heading = el("h2", { tabindex: "-1" }, ["Remove the shared copy"]);
  const expiry = expires
    ? el("p", { class: "muted", "data-share-expires": "" }, [`This link expires on ${expires} (UTC). After that it stops working.`])
    : null;
  const tokenLabel = el("label", { class: "delete-label", for: "delete-token" }, ["Delete token"]);
  const form = el("form", { class: "delete" }, [
    heading,
    expiry,
    el("p", { class: "muted" }, ["Anyone with the link can read this snapshot. Deleting removes the stored JSON and shared page, not copies others saved or your local files. Keep your private recovery receipt if publication was interrupted."]),
    tokenLabel,
    input,
    el("label", { class: "check" }, [consent, " I want to delete this published snapshot."]),
    button, status,
    el("p", { class: "muted" }, ["Have a saved receipt? Use the ", el("a", { href: "/recover" }, ["recovery page"]), " to check or remove its prepared link."]),
  ]);
  const sync = () => {
    button.disabled = deleting || deleted || !consent.checked;
    input.disabled = deleting || deleted;
    consent.disabled = deleting || deleted;
  };
  const enterOwner = state => {
    owner = true;
    tokenLabel.hidden = true;
    input.hidden = true;
    form.setAttribute("data-owner", "");
    (expiry || heading).after(el("p", { class: "muted", "data-owner-note": "" }, [
      "This snapshot is in your account (signed in as ", state.label,
      `, ${providerName(state.provider)}), so you can delete it without the token.`,
    ]));
  };
  const leaveOwner = () => {
    owner = false;
    tokenLabel.hidden = false;
    input.hidden = false;
    form.removeAttribute("data-owner");
    form.querySelector("[data-owner-note]")?.remove();
  };
  consent.addEventListener("change", sync);
  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (deleting || deleted || !consent.checked) return;
    if (!owner && !input.value.trim()) { status.textContent = "Enter the delete token first."; input.focus(); return; }
    const asOwner = owner;
    let refocus = false;
    deleting = true; sync();
    status.textContent = "Deleting from this site. Keep this page open until the result is known…";
    try {
      const response = await fetch(`/api/snapshots/${id}`, asOwner ? {
        method: "DELETE", headers: { accept: "application/json" },
        credentials: "same-origin", cache: "no-store", redirect: "error", referrerPolicy: "no-referrer",
      } : {
        method: "DELETE", headers: { authorization: `Bearer ${input.value.trim()}` },
        credentials: "omit", cache: "no-store", redirect: "error", referrerPolicy: "no-referrer",
      });
      const body = await response.json().catch(() => ({}));
      if (asOwner && (response.status === 401 || response.status === 403)) {
        status.textContent = "Your session did not allow this. Nothing was deleted. Use the delete token instead.";
        leaveOwner();
        refocus = true;
        return;
      }
      const outcome = deletionResult(response.status, body, id);
      status.textContent = outcome.message;
      if (outcome.deleted) {
        status.classList.add("done");
        deleted = true; input.value = "";
        try { sessionStorage.removeItem(`xsnapshot:delete:${id}`); } catch { /* ignore */ }
      }
    } catch {
      status.textContent = deletionResult().message;
    } finally {
      deleting = false; consent.checked = false; sync();
      // A disabled input cannot take focus, so the token field is focused once it is enabled again.
      if (refocus) input.focus();
    }
  });
  fetchMe().then(state => {
    if (!state?.signedIn || deleting || deleted) return;
    if (!state.snapshots.some(item => item.id === id)) return;
    enterOwner(state);
  });
  return form;
}

function specGrid(pairs) {
  const dl = el("dl", { class: "specs" });
  for (const [key, value] of pairs) {
    if (value == null || value === "") continue;
    dl.append(el("div", {}, [el("dt", {}, [String(key)]), el("dd", {}, [present(value)])]));
  }
  return dl.childNodes.length ? dl : null;
}

function fold(title, value, open = false) {
  if (value == null || value === "") return null;
  const text = typeof value === "string" ? value : jsonText(value);
  if (!text.trim()) return null;
  const lines = text.split("\n").length;
  const details = el("details", { class: lines <= 12 ? "fold fold-brief" : "fold", open: open || text.length < 280 }, [
    el("summary", {}, [title, el("span", { class: "muted" }, [` ${lines} ${lines === 1 ? "line" : "lines"}`])]),
    el("pre", {}, [text]),
  ]);
  return details;
}

function lineList(title, lines) {
  if (!Array.isArray(lines) || !lines.length) return null;
  const text = lines.map((line) => String(line)).join("\n");
  return fold(`${title} (${lines.length})`, text, lines.length <= 12);
}

function table(headers, rows, caption) {
  return createInventoryTable({headers, rows, caption});
}

function filterTable(headers, rows, filterLabel, caption) {
  return createInventoryTable({headers, rows, caption, filterLabel});
}

function note(message) {
  return el("p", { class: "banner" }, [message]);
}

function collectorLabel(collector) {
  const data = asObject(collector);
  if (!data.name && !data.version) return "";
  return `${data.name || "collector"} ${data.version || ""}`.trim();
}

function schemaLabel(data) {
  const value = data ? data.schema : undefined;
  if (typeof value === "string" && value) return value.slice(0, 80);
  if (value == null) return "(missing)";
  return "(not a string)";
}

function asObject(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

function shown(value) {
  if (value == null || value === "") return "—";
  return String(value);
}

function present(value) {
  if (typeof value === "boolean") return value ? "yes" : "no";
  if (typeof value === "number") return String(value);
  if (value == null || value === "") return "—";
  if (Array.isArray(value)) return value.map((item) => String(item)).join(", ") || "—";
  if (typeof value === "object") return jsonText(value);
  return String(value);
}

function numberOrDash(value) {
  return typeof value === "number" && Number.isFinite(value) ? String(value) : "—";
}

function formatBytes(value) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  const units = ["B", "KiB", "MiB", "GiB", "TiB"];
  let size = value;
  let index = 0;
  while (size >= 1024 && index < units.length - 1) {
    size /= 1024;
    index += 1;
  }
  const digits = index === 0 ? 0 : 1;
  return `${size.toFixed(digits)} ${units[index]}`;
}

function jsonText(value) {
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

function el(tag, attrs, children = []) {
  const node = document.createElement(tag);
  if (attrs) {
    for (const [key, value] of Object.entries(attrs)) {
      if (value == null || value === false) continue;
      if (key === "class") node.className = value;
      else if (key === "open") node.open = Boolean(value);
      else node.setAttribute(key, String(value));
    }
  }
  append(node, children);
  return node;
}

function append(node, children) {
  const list = Array.isArray(children) ? children : [children];
  for (const child of list) {
    if (child == null || child === false) continue;
    if (Array.isArray(child)) append(node, child);
    else if (child instanceof Node) node.append(child);
    else node.append(document.createTextNode(String(child)));
  }
}


