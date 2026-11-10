/* Only the record-free /view URL needs an immediate actionable state. Using
   one synchronous parser observer avoids innerHTML and stays inside CSP. */
const cleanView = (location.pathname === "/view" || location.pathname === "/view.html" || location.pathname === "/view/") && !new URLSearchParams(location.search).has("demo");
if (cleanView) {
  const observer = new MutationObserver(() => {
    const root = document.getElementById("xsnapshot-app");
    if (!root) return;
    observer.disconnect();
    const section = document.createElement("section");
    section.className = "viewer-state";
    const kicker = document.createElement("p");
    kicker.className = "kicker";
    kicker.textContent = "SNAPSHOT VIEWER";
    const title = document.createElement("h2");
    title.id = "viewer-state-title";
    title.textContent = "A machine, ready when you are";
    const message = document.createElement("p");
    message.className = "viewer-state-message";
    message.textContent = "No snapshot is loaded here. Open your snapshot.json for a local-only preview, or start with the built-in synthetic machine. Nothing uploads before you explicitly publish.";
    const actions = document.createElement("div");
    actions.className = "viewer-state-actions";
    const open = document.createElement("a");
    open.className = "button";
    open.href = "/#share";
    open.textContent = "Open a snapshot";
    const sample = document.createElement("a");
    sample.className = "text-link";
    sample.href = "/view?demo=1";
    sample.textContent = "Explore the sample";
    actions.append(open, sample);
    section.append(kicker, title, message, actions);
    root.append(section);
  });
  observer.observe(document, { childList: true, subtree: true });
}
