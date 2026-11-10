// One script-free document for a browser-facing storage failure. This is not
// a not-found page: retrying preserves the reader's original share link.
export const STORAGE_UNAVAILABLE_PAGE = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex, nofollow">
  <meta name="theme-color" content="#000000">
  <title>Temporarily unavailable · xsnapshot</title>
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <link rel="preload" href="/assets/fonts/jetbrains-mono-nl-nerd-regular.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="preload" href="/assets/fonts/jetbrains-mono-nl-nerd-bold.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="stylesheet" href="/assets/tokens.css">
  <link rel="stylesheet" href="/assets/base.css">
  <link rel="stylesheet" href="/assets/status.css">
</head>
<body>
  <a class="skip" href="#status-content">Skip to status</a>
  <header class="topbar">
    <a class="brand" href="/" aria-label="xsnapshot home" translate="no"><b>x</b>snapshot<i class="brand-cursor" aria-hidden="true"></i></a>
    <nav aria-label="Status navigation">
      <a href="/view.html?demo=1">Explore the sample <span aria-hidden="true">↗</span></a>
      <a class="button" href="/#share">Open a snapshot</a>
    </nav>
  </header>
  <main id="status-content" class="wrap status-page" tabindex="-1">
    <p class="eyebrow"><span class="signal" aria-hidden="true"></span>HTTP 503 · Temporary interruption</p>
    <h1>The record is<br><em>out of reach<span class="tuck">.</span></em></h1>
    <p class="lede">Snapshot storage could not be read right now. This is a temporary service failure, not a report that the snapshot is missing or deleted.</p>
    <div class="status-facts">
      <p>Wait a moment, then try the same link again. No conclusion about the shared copy or its owner’s local files can be drawn from this page.</p>
    </div>
    <div class="status-actions">
      <a class="button" href="">Try this link again <span aria-hidden="true">↗</span></a>
      <a class="button ghost" href="/">Return to xsnapshot</a>
    </div>
  </main>
  <footer class="site-footer">
    <div class="wrap footer-row">
      <div>
        <a class="brand" href="/" aria-label="xsnapshot home" translate="no"><b>x</b>snapshot<i class="brand-cursor" aria-hidden="true"></i></a>
        <p>A record, not a backup. Report and config artifact bodies stay local unless you deliberately publish the snapshot JSON.</p>
      </div>
      <nav aria-label="Footer"><a href="/#share">Open a snapshot</a><a href="/view.html?demo=1">Explore the sample</a><a href="/recover.html">Recover a publication</a></nav>
    </div>
  </footer>
</body>
</html>
`;
