/** Test-only local runtime for the account flow.
 *
 * Starts one fake OAuth provider (loopback, ephemeral port) and one isolated
 * Wrangler `pages dev` server on a fixed loopback port, with the fake KIMI_*
 * credentials and a test-only SESSION_SECRET bound to the worker.
 *
 * Every credential here is an obvious fake string. Nothing from the
 * environment is logged: captured child output is redacted before it is used
 * in an error message.
 */
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startFakeOAuth } from './fake-oauth.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** The port this slice owns. Other slices use their own ports. */
export const ACCOUNT_RUNTIME_PORT = 8865;

/** Scratch directory for this slice; local R2 state lives under it. */
export const ACCOUNT_SCRATCH_DIR = '/tmp/xsnapshot-accounts/owner';

/** Fake only. At least 32 characters so the session signer accepts it. */
export const FAKE_SESSION_SECRET = 'fake-account-session-secret-0123456789abcdef';

/** The synthetic identity the fake provider reports. */
export const FAKE_PROVIDER_USER = { sub: 'fake-user-1', name: 'Fake Kimi User' };

const READY_TIMEOUT_MS = 60_000;
const OUTPUT_LIMIT = 64 * 1024;

function keep(buffer, chunk) {
  if (buffer.length >= OUTPUT_LIMIT) return buffer;
  buffer += chunk;
  return buffer.length > OUTPUT_LIMIT ? buffer.slice(-OUTPUT_LIMIT) : buffer;
}

/** Never let a fake secret reach a log line or an error message. */
function redact(text, secrets) {
  let output = text;
  for (const secret of secrets) {
    if (secret) output = output.split(secret).join('[redacted]');
  }
  return output;
}

/** Starts the fake provider and the isolated local runtime. `user` is the
 * synthetic identity the fake provider reports (its `name` becomes the label). */
export async function startAccountLocalRuntime({
  port = ACCOUNT_RUNTIME_PORT,
  providerPort = 0,
  scratchDir = ACCOUNT_SCRATCH_DIR,
  user = FAKE_PROVIDER_USER,
} = {}) {
  await mkdir(scratchDir, { recursive: true });
  const persistTo = await mkdtemp(join(scratchDir, 'e2e-r2-'));
  await mkdir(join(persistTo, 'logs'), { recursive: true });

  const provider = await startFakeOAuth({ port: providerPort, user });

  const bindings = {
    SESSION_SECRET: FAKE_SESSION_SECRET,
    KIMI_CLIENT_ID: provider.env.KIMI_CLIENT_ID,
    KIMI_CLIENT_SECRET: provider.env.KIMI_CLIENT_SECRET,
    KIMI_AUTHORIZE_URL: provider.env.KIMI_AUTHORIZE_URL,
    KIMI_TOKEN_URL: provider.env.KIMI_TOKEN_URL,
    KIMI_USERINFO_URL: provider.env.KIMI_USERINFO_URL,
  };
  const secrets = [FAKE_SESSION_SECRET, bindings.KIMI_CLIENT_SECRET];

  const args = [
    join(root, 'node_modules', 'wrangler', 'bin', 'wrangler.js'),
    'pages', 'dev',
    '--ip', '127.0.0.1',
    '--port', String(port),
    '--persist-to', persistTo,
    '--show-interactive-dev-session=false',
  ];
  for (const [key, value] of Object.entries(bindings)) args.push('--binding', `${key}=${value}`);

  const base = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, args, {
    cwd: root,
    detached: true,
    env: {
      ...process.env,
      ...bindings,
      WRANGLER_SEND_METRICS: 'false',
      WRANGLER_LOG_PATH: join(persistTo, 'logs'),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let stdout = '';
  let stderr = '';
  let exit = null;
  child.stdout.on('data', chunk => { stdout = keep(stdout, chunk.toString()); });
  child.stderr.on('data', chunk => { stderr = keep(stderr, chunk.toString()); });
  child.on('exit', (code, signal) => { exit = { code, signal }; });

  let closed = false;
  async function close() {
    if (closed) return;
    closed = true;
    // The child leads its own process group; the group kill also reaches the
    // worker Wrangler spawns, so nothing is left behind.
    try { process.kill(-child.pid, 'SIGTERM'); } catch { /* already gone */ }
    const gone = await Promise.race([
      new Promise(resolve => child.once('exit', () => resolve(true))),
      new Promise(resolve => setTimeout(() => resolve(false), 10_000)),
    ]);
    if (!gone) {
      try { process.kill(-child.pid, 'SIGKILL'); } catch { /* already gone */ }
    }
    await provider.close();
    await rm(persistTo, { recursive: true, force: true });
  }

  try {
    await waitForServer(base, () => exit, () => redact(`${stdout}\n${stderr}`, secrets));
  } catch (error) {
    await close();
    throw error;
  }

  return {
    base,
    provider: { origin: provider.origin, user },
    persistTo,
    close,
  };
}

async function waitForServer(base, exited, output) {
  const deadline = Date.now() + READY_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const state = exited();
    if (state) {
      throw new Error(
        `Local runtime exited before it was ready (code ${state.code}, signal ${state.signal}).\n${output().trim().slice(-4000)}`,
      );
    }
    try {
      const response = await fetch(`${base}/`, { signal: AbortSignal.timeout(2_000) });
      if (response.status > 0) {
        await response.body?.cancel();
        return;
      }
    } catch {
      // Not listening yet.
    }
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  throw new Error(`Local runtime did not become ready within ${READY_TIMEOUT_MS} ms.\n${output().trim().slice(-4000)}`);
}
