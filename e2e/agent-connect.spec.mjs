import { test, expect } from '@playwright/test';
import { createHash, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { startAccountLocalRuntime } from '../test-support/account-local-runtime.mjs';

/** Stands in for the app: the loopback address it is sent back to. */
async function startApp() {
  const returns = [];
  const server = createServer((request, response) => {
    if (request.url.startsWith('/callback')) returns.push(new URL(request.url, 'http://127.0.0.1').searchParams);
    response.setHeader('content-type', 'text/html');
    response.end('<title>Back in the app</title>');
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return { redirect: `http://127.0.0.1:${server.address().port}/callback`, returns, close: () => new Promise(resolve => server.close(resolve)) };
}

test('an assistant signs in with the account, reads and marks its snapshots, and is disconnected', async ({ page }, testInfo) => {
  const runtime = await startAccountLocalRuntime(), app = await startApp(), { base } = runtime;
  const json = async (path, init) => (await fetch(base + path, init)).json();
  const post = (path, fields) => json(path, { method: 'POST', body: new URLSearchParams(fields) });
  try {
    const mcp = (token, method, params) => fetch(`${base}/api/mcp`, {
      method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    });
    const refused = await mcp(null, 'tools/list');
    expect(refused.status).toBe(401);
    const resource = await (await fetch(/resource_metadata="([^"]+)"/.exec(refused.headers.get('www-authenticate'))[1])).json();
    const server = await json('/.well-known/oauth-authorization-server');
    expect(resource).toMatchObject({ resource: `${base}/api/mcp`, authorization_servers: [server.issuer] });

    const client = (await json('/oauth/register', { method: 'POST', body: JSON.stringify({ client_name: 'Example Assistant', redirect_uris: [app.redirect] }) })).client_id;
    const verifier = randomBytes(32).toString('base64url');
    const authorize = `${server.authorization_endpoint}?${new URLSearchParams({
      response_type: 'code', client_id: client, redirect_uri: app.redirect, state: 'state-1', resource: resource.resource,
      code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256',
    })}`;

    // Not signed in: the account page, the provider, and back to the question.
    await page.goto(authorize);
    await expect(page).toHaveURL(`${base}/account?connect=1`);
    await expect(page.getByText('Sign in to connect your assistant')).toBeVisible();
    await page.locator('a[href^="/auth/kimi"]').click();
    await expect(page.getByRole('heading', { name: 'Connect Example Assistant to your xsnapshot?' })).toBeVisible();
    await expect(page.getByText('Fake Kimi User')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    if (process.env.XSNAPSHOT_SHOTS) await page.screenshot({ path: `${process.env.XSNAPSHOT_SHOTS}/connect-${testInfo.project.name}.png`, fullPage: true });

    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect.poll(() => app.returns.length).toBe(1);
    expect(app.returns[0].get('error')).toBe('access_denied');

    // Signed in: straight to the question.
    await page.goto(authorize);
    await page.getByRole('button', { name: 'Connect', exact: true }).click();
    await expect.poll(() => app.returns.length).toBe(2);
    expect(app.returns[1].get('state')).toBe('state-1');
    const tokens = await post('/oauth/token', { grant_type: 'authorization_code', client_id: client, code: app.returns[1].get('code'), redirect_uri: app.redirect, code_verifier: verifier });
    expect(tokens.scope).toBe('snapshots:read snapshots:edit');

    const published = await page.request.post(`${base}/api/snapshots`, { data: await readFile('public/fixtures/sample-snapshot.json', 'utf8'), headers: { 'content-type': 'application/json' } });
    expect(published.status()).toBe(201);
    const call = async (name, args = {}) => (await (await mcp(tokens.access_token, 'tools/call', { name, arguments: args })).json()).result.content[0].text;
    expect(await call('get_overview')).toContain('Example Eight-Core Processor');
    expect(await call('mark_snapshot', { mark: 'last_known_good', snapshot: 'latest' })).toContain('is now:');
    expect((await (await page.request.get(`${base}/api/me`)).json()).pins.lkg).toBe((await published.json()).id);

    // The person ends it.
    await page.goto(`${base}/account`);
    await page.getByRole('link', { name: 'Connected assistants' }).click();
    await expect(page.getByText('Example Assistant')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    if (process.env.XSNAPSHOT_SHOTS) await page.screenshot({ path: `${process.env.XSNAPSHOT_SHOTS}/agents-${testInfo.project.name}.png`, fullPage: true });
    await page.getByRole('button', { name: 'Disconnect Example Assistant' }).click();
    await expect(page.getByText('Nothing is connected.')).toBeVisible();
    expect((await mcp(tokens.access_token, 'tools/list')).status).toBe(401);
  } finally {
    await app.close();
    await runtime.close();
  }
});
