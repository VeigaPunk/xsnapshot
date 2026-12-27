import { CONTENT_SECURITY_POLICY, securityHeaders } from "./security.js";

/** The pages a person sees when an assistant wants to use their snapshots: consent, the list
 * of connected assistants, and a problem. Script-free, on the site's own stylesheets. */

const html = value => String(value).replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));

/** `formTarget` is the origin a form may lead to besides this site: browsers check it on the redirect as well. */
function page(title, body, { status = 200, formTarget = "" } = {}) {
  const headers = securityHeaders({ "content-type": "text/html; charset=utf-8", "cache-control": "private, no-store" });
  // same-origin, not no-referrer: with the latter a browser sends "Origin: null" with the page's own form.
  headers.set("referrer-policy", "same-origin");
  if (formTarget) headers.set("content-security-policy", CONTENT_SECURITY_POLICY.replace("form-action 'self'", `form-action 'self' ${formTarget}`));
  return new Response(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex, nofollow">
  <meta name="theme-color" content="#000000">
  <title>${html(title)} · xsnapshot</title>
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <link rel="stylesheet" href="/assets/tokens.css">
  <link rel="stylesheet" href="/assets/base.css">
  <link rel="stylesheet" href="/assets/connect.css">
</head>
<body>
  <a class="skip" href="#connect">Skip to content</a>
  <header class="topbar">
    <a class="brand" href="/" aria-label="xsnapshot home" translate="no"><b>x</b>snapshot<i class="brand-cursor" aria-hidden="true"></i></a>
    <nav aria-label="Account navigation"><a href="/account">Account</a></nav>
  </header>
  <main id="connect" class="wrap connect-page" tabindex="-1">
    <h1>${html(title)}</h1>
${body}
  </main>
</body>
</html>
`, { status, headers });
}

export function problemPage(message, status = 400) {
  return page("This connection could not start", `    <p class="banner" role="alert">${html(message)}</p>
    <p><a class="text-link" href="/account">Go to your account</a></p>`, { status });
}

export function consentPage({ ticket, name, canEdit, label, username, host, returnOrigin, local, publisher }) {
  const choice = (value, title, text, checked) => `        <label class="connect-choice"><input type="radio" name="access" value="${value}"${checked ? " checked" : ""}><span><strong>${title}</strong><br>${text}</span></label>`;
  return page(`Connect ${name} to your xsnapshot?`, `    <p>You are signed in as <strong>${html(label)}</strong>${username ? `, username <strong translate="no">${html(username)}</strong>` : ""}. This app will reach only the snapshots kept in this account.</p>
    <dl class="connect-facts">
      <div><dt>Returns to</dt><dd translate="no">${html(host)}${local ? " (this computer)" : ""}</dd></div>${publisher ? `
      <div><dt>Described at</dt><dd translate="no">${html(publisher)}</dd></div>` : ""}
    </dl>
    <p>${local ? "This app runs on your computer." : "Apps choose their own name, so check the address."} Connect only if you just started this yourself.</p>
    <form method="post" action="/oauth/authorize">
      <input type="hidden" name="request" value="${html(ticket)}">
      <fieldset>
        <legend>What it may do</legend>
${choice("view", "View", "Read, search and compare your snapshots.", !canEdit)}${canEdit ? `
${choice("edit", "View and mark", "Also choose which snapshot is your last known good, and which one your username shows.", true)}` : ""}
      </fieldset>
      <p>It cannot publish or delete a snapshot, change your username, or see config file contents. Those never leave your computer.</p>
      <div class="connect-actions"><button name="decision" value="connect">Connect</button><button class="ghost" name="decision" value="cancel">Cancel</button></div>
    </form>`, { formTarget: returnOrigin });
}

export function agentsPage({ resource, label, grants }) {
  const rows = grants.map(grant => `      <li>
        <div><strong>${html(grant.client_name)}</strong><p>${grant.scope.includes(" ") ? "View and mark" : "View"} · ${html(grant.redirect_host)} · since ${new Date(grant.created_at).toISOString().slice(0, 10)}</p></div>
        <form method="post" action="/oauth/agents"><input type="hidden" name="id" value="${html(grant.id)}"><button class="ghost" aria-label="Disconnect ${html(grant.client_name)}">Disconnect</button></form>
      </li>`);
  const connected = label === null
    ? `    <p>Sign in to see what is connected to your snapshots.</p>
    <p><a class="button" href="/account">Sign in</a></p>`
    : `    <h2>Connected to ${html(label)}</h2>
${rows.length ? `    <ul class="connect-list">\n${rows.join("\n")}\n    </ul>` : "    <p>Nothing is connected.</p>"}`;
  return page("Connected assistants", `    <p>Connect Claude or another assistant that supports MCP. It signs in as you and works with your own snapshots.</p>
    <h2>Address to add</h2>
    <pre class="connect-code" translate="no">${html(resource)}</pre>
    <p>In Claude, open Settings, then Connectors, and add a custom connector with this address. In Claude Code, run:</p>
    <pre class="connect-code" translate="no">claude mcp add --transport http xsnapshot ${html(resource)}</pre>
${connected}`);
}
