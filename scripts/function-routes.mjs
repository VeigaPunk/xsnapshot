/** Local tooling only: lists which requests invoke a Pages Function.
 *
 * Copies `public/`, `functions/` and `wrangler.toml` into a scratch directory,
 * adds a root `_middleware.js` that marks every response it handles with
 * `x-function-invoked: 1`, and starts `wrangler pages dev` there. A request the
 * project's `_routes.json` excludes never reaches the middleware, so it carries
 * no mark. The repository itself is not modified.
 *
 *   node scripts/function-routes.mjs [port]     (default port 8877)
 *   node scripts/function-routes.mjs [port] --without-routes-json
 *     the control: the same check with `_routes.json` removed from the copy,
 *     where static paths are expected to show up as Function invocations.
 * Exit status 1 when a static path invoked a Function or a route did not.
 */
import { spawn } from 'node:child_process';
import { cp, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.argv[2] || 8877);
const base = `http://127.0.0.1:${port}`;
const control = process.argv.includes('--without-routes-json');

// Every existing static page and file, and a sample from each static directory.
const STATIC = [
  '/', '/index', '/index.html', '/account', '/account.html', '/view', '/view.html', '/recover', '/recover.html',
  '/404.html', '/404', '/assets/base.css', '/assets/home.js', '/assets/fonts/jetbrains-mono-nl-nerd-regular.woff2',
  '/fixtures/sample-snapshot.json', '/tools/anything', '/favicon.svg', '/favicon.ico', '/apple-touch-icon.png',
  '/og.png', '/robots.txt', '/sitemap.xml', '/install.sh', '/llms.txt',
];
// Routes that must keep invoking their Function.
const ROUTES = [
  '/api/me', '/api/nope', '/api/openapi.json', '/api/read/get_overview', '/api/mcp', '/oauth/authorize', '/oauth/token', '/oauth/agents', '/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/api/mcp', '/.well-known/oauth-authorization-server', '/api/snapshots/' + '0'.repeat(32), '/s/' + '0'.repeat(32), '/s/' + '0'.repeat(32) + '.md',
  '/auth/logout', '/veigapunk', '/veigapunk/', '/veigapunk.md', '/veigapunk/latest', '/veigapunk/lkg.md', '/veigapunk/2026-11-10',
];
// Paths nothing serves. They invoke a Function now (the username routes are
// top-level) and fall through with next() to the same 404 as before; listed so
// the Functions request cost stays visible.
const UNMATCHED = [
  '/nope', '/nope/', '/nope/latest', '/wp-login.php', '/.well-known/security.txt', '/favicon-32x32.png', '/Account', '/VIEW', '/s',
];

const scratch = await mkdtemp(join(tmpdir(), 'xsnapshot-routes-'));
let child;
try {
  for (const part of ['public', 'functions', 'wrangler.toml']) await cp(join(root, part), join(scratch, part), { recursive: true });
  await symlink(join(root, 'node_modules'), join(scratch, 'node_modules'));
  await writeFile(join(scratch, 'functions', '_middleware.js'), `export async function onRequest(context) {
  const response = await context.next();
  const marked = new Response(response.body, response);
  marked.headers.set('x-function-invoked', '1');
  return marked;
}
`);
  if (control) await rm(join(scratch, 'public', '_routes.json'));
  await mkdir(join(scratch, 'logs'), { recursive: true });
  child = spawn(process.execPath, [join(root, 'node_modules', 'wrangler', 'bin', 'wrangler.js'), 'pages', 'dev', '--ip', '127.0.0.1', '--port', String(port),
    '--persist-to', join(scratch, 'state'), '--show-interactive-dev-session=false'], {
    cwd: scratch, detached: true, stdio: 'ignore',
    env: { ...process.env, WRANGLER_SEND_METRICS: 'false', WRANGLER_LOG_PATH: join(scratch, 'logs') },
  });
  const deadline = Date.now() + 60_000;
  for (;;) {
    try { await fetch(`${base}/robots.txt`, { signal: AbortSignal.timeout(2000) }); break; } catch { /* not yet */ }
    if (Date.now() > deadline) throw new Error('wrangler pages dev did not start');
    await new Promise(done => setTimeout(done, 250));
  }

  let failures = 0;
  const rows = [];
  for (const [kind, paths] of [['static', STATIC], ['route', ROUTES], ['unmatched', UNMATCHED]]) {
    for (const path of paths) {
      const response = await fetch(base + path, { redirect: 'manual', headers: { accept: 'text/html' } });
      await response.arrayBuffer();
      const invoked = response.headers.get('x-function-invoked') === '1';
      const ok = kind === 'static' ? !invoked : invoked;
      if (!ok) failures += 1;
      rows.push(`${ok ? 'ok  ' : 'FAIL'} ${kind.padEnd(9)} ${String(response.status).padEnd(4)} ${invoked ? 'Function' : 'static  '} ${path}`);
    }
  }
  console.log(rows.join('\n'));
  console.log(`\n${rows.length - failures} of ${rows.length} as expected; ${STATIC.length} static paths (no Function), ${ROUTES.length} routes and ${UNMATCHED.length} unmatched paths (a Function each).`);
  process.exitCode = failures ? 1 : 0;
} finally {
  if (child?.pid) { try { process.kill(-child.pid, 'SIGTERM'); } catch { /* gone */ } }
  await new Promise(done => setTimeout(done, 500));
  await rm(scratch, { recursive: true, force: true });
}
