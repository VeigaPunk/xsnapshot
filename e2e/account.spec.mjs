import { test, expect } from '@playwright/test';
import { readFile, mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { createPublication, publicationHeaders } from '../public/assets/publication.js';

// The ownership API (/api/me, owned publishing, session deletes) is mocked here with
// page.route: these tests cover what the browser sends and shows, not the server.
const hash = value => createHash('sha256').update(value).digest('hex');
const SHOTS = process.env.XSNAPSHOT_SHOTS || '';
const id = n => hash('entry-' + n).slice(0, 32);
const day = offset => new Date(Date.UTC(2026, 10, 10) + offset * 86400000).toISOString();
function entries(count) {
  return Array.from({ length: count }, (_, i) => ({
    id: id(i), path: '/s/' + id(i), published_at: day(-i * 3), expires_at: day(180 - i * 3),
    snapshot_id: day(-i * 3 - 1).slice(0, 10), host: i === count - 1 ? 'oldest-workstation' : `machine-${String(i + 1).padStart(2, '0')}`,
  }));
}
const signedIn = (count, extra = {}) => ({ signed_in: true, provider: 'github', label: '@octo-example', limit: 10, retention_days: 180, providers: ['google', 'github', 'x', 'kimi'], snapshots: entries(count), ...extra });
const signedOut = (providers = ['google', 'github', 'x', 'kimi']) => ({ signed_in: false, providers });

async function mockMe(target, initial) {
  const state = { me: initial, calls: 0 };
  await target.route('**/api/me', route => {
    if (route.request().method() !== 'GET') return route.fallback();
    state.calls++;
    return typeof state.me === 'number' ? route.fulfill({ status: state.me, json: { error: 'unavailable', message: 'synthetic' } }) : route.fulfill({ status: 200, json: state.me, headers: { 'cache-control': 'no-store' } });
  });
  return state;
}
async function noOverflow(page) { expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true); }
/** Full-page capture, or with `target` the viewport scrolled to that element (long shared records). */
async function shot(page, testInfo, name, target = null) {
  await noOverflow(page);
  const project = testInfo.project.name;
  if (!SHOTS || !['desktop', 'mobile'].includes(project)) return;
  const size = project === 'desktop' ? { width: 1440, height: 900 } : { width: 390, height: 844 };
  const previous = page.viewportSize();
  await page.setViewportSize(size);
  // Full-page captures of a scrolled page draw the sticky bar mid-page.
  await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
  if (target) await target.evaluate(node => node.scrollIntoView({ block: 'center', behavior: 'instant' }));
  // Transitions finish first: a control enabled a moment ago is captured in its settled state.
  await page.screenshot({ path: join(SHOTS, `${name}-${size.width}x${size.height}.png`), fullPage: !target, animations: 'disabled' });
  await page.setViewportSize(previous);
}
async function sessionCookie(context, baseURL) {
  await context.addCookies([{ name: 'xs_session', value: 'synthetic-session-for-tests', url: baseURL }]);
}
// Engines differ in what a route can see of a request. Chromium and Firefox show routes the
// Cookie header. WebKit sends the cookie (a loopback server receives it) but never shows it to
// a route: in Playwright 1.56.1 `route.request().allHeaders().cookie` is undefined there for a
// cookie the server did receive. So, in tests only, every fetch the page makes also carries the
// credentials mode the page asked for (`x-test-credentials`, the fetch default being
// `same-origin`), which every engine shows. That mode is what the product decides; carrying the
// cookie under it is the browser's job, which `account-flow.spec.mjs` proves end to end with a
// real session on every engine.
test.beforeEach(async ({ context }) => {
  await context.addInitScript(() => {
    const original = window.fetch;
    window.fetch = function (input, init = {}) {
      const headers = new Headers(init.headers || {});
      headers.set('x-test-credentials', init.credentials || 'same-origin');
      return original.call(this, input, { ...init, headers });
    };
  });
});
/** Whether the session went with a request: the credentials mode on every engine, and the
 * Cookie header itself on the engines that show it to routes (all but WebKit, see above). */
function expectSession(headers, browserName, sent) {
  expect(headers['x-test-credentials']).toBe(sent ? 'same-origin' : 'omit');
  if (browserName === 'webkit') return;
  if (sent) expect(headers.cookie).toContain('xs_session=');
  else expect(headers.cookie).toBeUndefined();
}
async function capture() {
  const folder = await mkdtemp(join(tmpdir(), 'xsnapshot-account-'));
  const data = JSON.parse(await readFile('public/fixtures/sample-snapshot.json', 'utf8'));
  const bodies = new Map([['REPORT.md', '# Synthetic account test\nNo real machine data.'], ['etc/example.conf', 'synthetic local file body']]);
  data.artifacts = [...bodies].map(([path, text]) => ({ path, bytes: Buffer.byteLength(text), sha256: hash(text) }));
  data.config_index = [{ ...data.artifacts[1], source: '/etc/example.conf', snapshot_sha256: data.artifacts[1].sha256, redactions: 0 }];
  data.privacy.config_files_captured = 1;
  const json = JSON.stringify(data, null, 2) + '\n';
  bodies.set('data/snapshot.json', json);
  bodies.set('ARTIFACTS.sha256', [...bodies].map(([path, text]) => `${hash(text)}  ${path}`).join('\n') + '\n');
  for (const [path, text] of bodies) { await mkdir(join(folder, path, '..'), { recursive: true }); await writeFile(join(folder, path), text); }
  return { folder, json };
}
/** Answers the publish request like the contract: echoes the receipt and adds the account fields. */
async function mockPublish(page, { owner, rotated = null }) {
  const seen = [];
  await page.route('**/api/snapshots', async route => {
    const request = route.request(), headers = await request.allHeaders();
    seen.push({ headers, body: request.postData() });
    const sid = headers['x-snapshot-id'];
    // Decided from the credentials mode, which every engine shows (see expectSession).
    const credentialed = headers['x-test-credentials'] === 'same-origin';
    return route.fulfill({ status: 201, json: {
      id: sid, path: '/s/' + sid, delete_token: headers['x-delete-token'], delete_path: '/api/snapshots/' + sid,
      owner: owner && credentialed, rotated_id: owner && credentialed ? rotated : null,
      expires_at: owner && credentialed ? day(180) : day(30),
    } });
  });
  return seen;
}
async function openReview(page, folder) {
  await page.goto('/');
  await page.locator('[data-folder]').setInputFiles(folder);
  await expect(page.locator('[data-publish-destination]')).toBeVisible();
  await page.locator('.publish > label input').check();
}

test.describe('account page', () => {
  test('signed out lists each enabled provider; with none it says sign-in is unavailable', async ({ page }, testInfo) => {
    const me = await mockMe(page, signedOut(['google', 'github', 'x', 'kimi']));
    await page.goto('/account');
    const providers = page.locator('[data-provider]');
    await expect(providers).toHaveCount(4);
    expect(await providers.evaluateAll(links => links.map(a => a.getAttribute('href')))).toEqual(['google', 'github', 'x', 'kimi'].map(p => `/auth/${p}?return=/account`));
    await shot(page, testInfo, 'account-signed-out');
    me.me = signedOut([]);
    await page.reload();
    await expect(page.locator('[data-account-view] .banner')).toBeVisible();
    await expect(page.locator('[data-provider]')).toHaveCount(0);
    await shot(page, testInfo, 'account-no-provider');
  });

  test('page headers keep it out of indexes and caches', async ({ request }) => {
    for (const path of ['/account', '/account.html']) {
      const response = await request.get(path, { maxRedirects: 0 });
      if (response.status() >= 300 && response.status() < 400) continue;
      expect(response.headers()['x-robots-tag'], path).toContain('noindex');
      expect(response.headers()['cache-control'], path).toContain('no-store');
    }
  });

  for (const count of [3, 10]) test(`signed in with ${count} snapshots lists them with places used`, async ({ page }, testInfo) => {
    await mockMe(page, signedIn(count, { label: '<img src=x onerror="window.__ran=1">@octo' }));
    await page.goto('/account');
    await expect(page.locator('li.account-entry')).toHaveCount(count);
    await expect(page.locator('.account-label')).toContainText('<img src=x');
    expect(await page.locator('main img').count()).toBe(0);
    expect(await page.evaluate(() => window.__ran)).toBeUndefined();
    if (count === 10) await expect(page.locator('[data-account-usage]')).toContainText('oldest-workstation');
    await shot(page, testInfo, `account-signed-in-${count}`);
  });

  for (const outcome of ['unavailable', 'failed', 'denied']) test(`?auth=${outcome} shows a notice and leaves the address bar`, async ({ page }, testInfo) => {
    await mockMe(page, signedOut());
    await page.goto(`/account?auth=${outcome}`);
    await expect(page.locator('[data-account-notice]')).not.toBeEmpty();
    await expect.poll(() => new URL(page.url()).search).toBe('');
    await shot(page, testInfo, `account-auth-${outcome}`);
  });

  test('an /api/me failure is reported and can be retried', async ({ page }) => {
    const me = await mockMe(page, 503);
    await page.goto('/account');
    await expect(page.locator('[data-account-alert] [role="alert"]')).toBeVisible();
    me.me = signedIn(1);
    await page.locator('[data-account-retry]').click();
    await expect(page.locator('li.account-entry')).toHaveCount(1);
  });

  test('keyboard reaches every control with a visible ring; focus lands sensibly after each action', async ({ page, context, baseURL, browserName }, testInfo) => {
    await sessionCookie(context, baseURL);
    const me = await mockMe(page, signedIn(3));
    await page.goto('/account');
    await expect(page.locator('li.account-entry')).toHaveCount(3);
    const controls = await page.locator('main a[href], main button:not([hidden])').evaluateAll(nodes => nodes.filter(n => n.offsetParent !== null).length);
    const reached = new Set();
    for (let i = 0; i < 80; i++) {
      await page.keyboard.press('Tab');
      const info = await page.evaluate(() => {
        const el = document.activeElement;
        if (!el || !el.closest('main') || !el.matches('a[href], button')) return null;
        const style = getComputedStyle(el);
        return { key: [...document.querySelectorAll('main a[href], main button')].indexOf(el), ring: style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) >= 2 };
      });
      if (!info) continue;
      expect(info.ring, info.key).toBe(true);
      reached.add(info.key);
    }
    expect(reached.size).toBe(controls);

    // Delete one snapshot: the confirm step, then a credentialed DELETE without a token.
    const target = entries(3)[1];
    let deleteHeaders;
    await page.route(`**/api/snapshots/${target.id}`, async route => {
      deleteHeaders = await route.request().allHeaders();
      return route.fulfill({ status: 200, json: { deleted: true, id: target.id } });
    });
    const row = page.locator(`[data-account-entry="${target.id}"]`);
    await row.locator('[data-account-delete-open]').focus();
    await page.keyboard.press('Enter');
    await expect(row.locator('[data-account-delete-confirm]')).toBeFocused();
    await shot(page, testInfo, 'account-delete-snapshot-confirm');
    await page.keyboard.press('Enter');
    await expect(row).toHaveCount(0);
    await expect(page.locator('#account-list-title')).toBeFocused();
    expectSession(deleteHeaders, browserName, true);
    expect(deleteHeaders.authorization).toBeUndefined();

    // A failed delete keeps the row and moves focus to its status.
    const other = entries(3)[0];
    await page.route(`**/api/snapshots/${other.id}`, route => route.fulfill({ status: 500, json: { error: 'store_failed', message: 'synthetic' } }));
    const otherRow = page.locator(`[data-account-entry="${other.id}"]`);
    await otherRow.locator('[data-account-delete-open]').click();
    await otherRow.locator('[data-account-delete-confirm]').click();
    await expect(otherRow.locator('.account-confirm .status')).toBeFocused();
    await expect(otherRow).toHaveCount(1);

    // Delete account: confirmation names what is removed; then sign-out lands on the notice.
    await page.locator('[data-account-erase-open]').click();
    await expect(page.locator('[data-account-erase-confirm]')).toBeVisible();
    await shot(page, testInfo, 'account-delete-account-confirm');
    await page.keyboard.press('Escape');
    await expect(page.locator('[data-account-erase-open]')).toBeFocused();

    let logoutHeaders;
    await page.route('**/auth/logout', async route => { logoutHeaders = await route.request().allHeaders(); return route.fulfill({ status: 204 }); });
    me.me = signedOut();
    await page.locator('[data-account-signout]').click();
    await expect(page.locator('[data-account-notice]')).toBeFocused();
    await expect(page.locator('[data-provider]')).toHaveCount(4);
    expectSession(logoutHeaders, browserName, true);
  });

  test('deleting the account sends DELETE /api/me with the session after the confirmation', async ({ page, context, baseURL, browserName }) => {
    await sessionCookie(context, baseURL);
    await mockMe(page, signedIn(2));
    const calls = [];
    await page.route('**/api/me', async route => {
      if (route.request().method() !== 'DELETE') return route.fallback();
      calls.push(await route.request().allHeaders());
      return route.fulfill({ status: 200, json: { deleted: true, snapshots: 2 } });
    });
    await page.goto('/account');
    await page.locator('[data-account-erase-open]').click();
    expect(calls).toHaveLength(0);
    await page.locator('[data-account-erase-confirm]').click();
    await expect(page.locator('[data-account-notice]')).toBeFocused();
    expect(calls).toHaveLength(1);
    expectSession(calls[0], browserName, true);
  });
});

test.describe('publishing with an account', () => {
  test('an anonymous publication sends no cookie and shows its expiry', async ({ page, context, baseURL, browserName }, testInfo) => {
    const { folder } = await capture();
    try {
      await sessionCookie(context, baseURL);
      await mockMe(page, signedOut());
      const seen = await mockPublish(page, { owner: false });
      await openReview(page, folder);
      await expect(page.locator('[data-account-signin]')).toHaveAttribute('target', '_blank');
      await shot(page, testInfo, 'publish-signed-out', page.locator('[data-publish-destination]'));
      await page.getByRole('button', { name: 'Publish unlisted link', exact: true }).click();
      await expect(page.locator('.result-card [data-result-expires]')).toContainText(day(30).slice(0, 10));
      await expect(page.locator('.result-card [data-result-account]')).toHaveCount(0);
      expect(seen).toHaveLength(1);
      expectSession(seen[0].headers, browserName, false);
      await shot(page, testInfo, 'result-anonymous', page.locator('.result-card'));
    } finally { await rm(folder, { recursive: true, force: true }); }
  });

  test('a signed-in user can still publish without the account: no cookie travels', async ({ page, context, baseURL, browserName }) => {
    const { folder } = await capture();
    try {
      await sessionCookie(context, baseURL);
      await mockMe(page, signedIn(2));
      const seen = await mockPublish(page, { owner: true });
      await openReview(page, folder);
      await page.locator('[data-destination="anonymous"]').check();
      await page.getByRole('button', { name: 'Publish unlisted link', exact: true }).click();
      await expect(page.locator('.result-card')).toBeVisible();
      expectSession(seen[0].headers, browserName, false);
      await expect(page.locator('.result-card [data-result-account]')).toHaveCount(0);
    } finally { await rm(folder, { recursive: true, force: true }); }
  });

  test('a publication kept in the account sends the session and shows expiry, account link and the replaced snapshot', async ({ page, context, baseURL, browserName }, testInfo) => {
    const { folder } = await capture();
    try {
      await sessionCookie(context, baseURL);
      const list = signedIn(10);
      const oldest = list.snapshots.at(-1);
      await mockMe(page, list);
      const seen = await mockPublish(page, { owner: true, rotated: oldest.id });
      await openReview(page, folder);
      await expect(page.locator('[data-destination="account"]')).toBeChecked();
      await expect(page.locator('[data-publish-destination]')).toContainText(oldest.host);
      await shot(page, testInfo, 'publish-signed-in-full', page.locator('[data-publish-destination]'));
      await page.getByRole('button', { name: 'Publish unlisted link', exact: true }).click();
      await expect(page.locator('.result-card [data-result-expires]')).toContainText(day(180).slice(0, 10));
      await expect(page.locator('.result-card [data-result-account] a[href="/account"]')).toBeVisible();
      await expect(page.locator('.result-card [data-result-rotated]')).toContainText(oldest.host);
      expectSession(seen[0].headers, browserName, true);
      await shot(page, testInfo, 'result-kept-in-account', page.locator('.result-card'));
    } finally { await rm(folder, { recursive: true, force: true }); }
  });

  test('signed in with room left: the panel says where it goes', async ({ page }, testInfo) => {
    const { folder } = await capture();
    try {
      await mockMe(page, signedIn(3));
      await openReview(page, folder);
      await expect(page.locator('[data-destination="account"]')).toBeChecked();
      await expect(page.locator('[data-publish-destination]')).not.toContainText('oldest-workstation');
      await expect(page.getByRole('button', { name: 'Publish unlisted link', exact: true })).toBeEnabled();
      await shot(page, testInfo, 'publish-signed-in', page.locator('[data-publish-destination]'));
    } finally { await rm(folder, { recursive: true, force: true }); }
  });

  test('a loaded snapshot survives signing in from a new tab', async ({ page, context, baseURL, browserName }) => {
    const { folder } = await capture();
    try {
      const me = await mockMe(context, signedOut(['github']));
      await openReview(page, folder);
      const record = await page.locator('#specs').textContent();
      // The provider round trip ends on /account. WebKit cannot fulfil a route with a redirect
      // ("Cannot fulfill with redirect status: 302" in Playwright 1.56.1), so every engine gets
      // the same stand-in: a page that refreshes to /account at once.
      await context.route('**/auth/github**', route => route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><meta http-equiv="refresh" content="0; url=/account">' }));
      const popupPromise = page.waitForEvent('popup');
      await page.locator('[data-account-signin]').click();
      const popup = await popupPromise;
      await expect(popup.locator('[data-provider="github"]')).toBeVisible();
      // The provider round trip is mocked: afterwards the site has a session cookie.
      me.me = signedIn(1);
      await sessionCookie(context, baseURL);
      await popup.locator('[data-provider="github"]').click();
      await expect(popup.locator('li.account-entry')).toHaveCount(1);
      await popup.close();
      await page.bringToFront();
      // Headless browsers do not always deliver window focus on bringToFront; the
      // panel listens for focus, so the test delivers the event a returning user causes.
      await page.evaluate(() => window.dispatchEvent(new Event('focus')));
      await expect(page.locator('[data-destination="account"]')).toBeChecked();
      expect(await page.locator('#specs').textContent()).toBe(record);
      await expect(page.locator('.publish > label input')).toBeChecked();
      const seen = await mockPublish(page, { owner: true });
      await page.getByRole('button', { name: 'Publish unlisted link', exact: true }).click();
      await expect(page.locator('.result-card [data-result-account]')).toBeVisible();
      expectSession(seen[0].headers, browserName, true);
    } finally { await rm(folder, { recursive: true, force: true }); }
  });
});

test.describe('shared page with an expiry', () => {
  for (const owner of [true, false]) test(`as ${owner ? 'the owner' : 'a visitor'}`, async ({ page, context, request, baseURL, browserName }, testInfo) => {
    const receipt = await createPublication();
    const json = await readFile('public/fixtures/sample-snapshot.json', 'utf8');
    expect((await request.post('/api/snapshots', { headers: publicationHeaders(receipt), data: json })).status()).toBe(201);
    try {
      await sessionCookie(context, baseURL);
      const expires = day(180);
      await page.route('**' + receipt.path, async route => {
        if (route.request().resourceType() !== 'document') return route.fallback();
        const response = await route.fetch();
        const html = (await response.text()).replace('id="xsnapshot-app"', `id="xsnapshot-app" data-expires="${expires}"`);
        return route.fulfill({ response, body: html });
      });
      await mockMe(page, owner ? signedIn(1, { snapshots: [{ id: receipt.id, path: receipt.path, published_at: day(0), expires_at: expires, snapshot_id: '2026-11-05', host: 'example-host' }] }) : signedOut());
      let deleteHeaders;
      await page.route('**' + receipt.delete_path, async route => {
        if (route.request().method() !== 'DELETE') return route.fallback();
        deleteHeaders = await route.request().allHeaders();
        return route.fulfill({ status: 200, json: { deleted: true, id: receipt.id } });
      });
      await page.goto(receipt.path);
      await expect(page.locator('[data-viewer-mode]')).toContainText(expires.slice(0, 10));
      await expect(page.locator('[data-share-expires]')).toContainText(expires.slice(0, 10));
      if (owner) {
        await expect(page.locator('[data-owner-note]')).toBeVisible();
        await expect(page.locator('.delete input[type="password"]')).toBeHidden();
      } else {
        await expect(page.locator('[data-owner-note]')).toHaveCount(0);
        await expect(page.locator('.delete input[type="password"]')).toBeVisible();
      }
      await shot(page, testInfo, (owner ? 'shared-owner' : 'shared-visitor') + '-top', page.locator('[data-viewer-mode]'));
      await shot(page, testInfo, (owner ? 'shared-owner' : 'shared-visitor') + '-delete', page.locator('.delete'));
      if (owner) {
        await page.locator('[data-delete-consent]').check();
        await page.locator('.delete button').click();
        await expect(page.locator('.delete .status')).toHaveClass(/done/);
        expectSession(deleteHeaders, browserName, true);
        expect(deleteHeaders.authorization).toBeUndefined();
      }
    } finally { await request.delete(receipt.delete_path, { headers: { authorization: 'Bearer ' + receipt.delete_token } }); }
  });
});
