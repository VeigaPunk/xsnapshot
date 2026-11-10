import { test, expect } from '@playwright/test';
import { readFile, mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { startAccountLocalRuntime } from '../test-support/account-local-runtime.mjs';

// Real end to end: the isolated local runtime (Wrangler pages dev + local R2)
// and the fake OAuth provider, which reports the handle `@VeigaPunk`.
const hash = value => createHash('sha256').update(value).digest('hex');

/** A synthetic collector folder whose snapshot.json passes the publish review. */
async function capture(snapshotId, capturedAt) {
  const folder = await mkdtemp(join(tmpdir(), 'xsnapshot-username-'));
  const data = JSON.parse(await readFile('public/fixtures/sample-snapshot.json', 'utf8'));
  data.snapshot_id = snapshotId;
  data.captured_at = capturedAt;
  const bodies = new Map([['REPORT.md', '# Synthetic username test\nNo real machine data.'], ['etc/example.conf', 'synthetic local file body']]);
  data.artifacts = [...bodies].map(([path, text]) => ({ path, bytes: Buffer.byteLength(text), sha256: hash(text) }));
  data.config_index = [{ ...data.artifacts[1], source: '/etc/example.conf', snapshot_sha256: data.artifacts[1].sha256, redactions: 0 }];
  data.privacy.config_files_captured = 1;
  const json = JSON.stringify(data, null, 2) + '\n';
  bodies.set('data/snapshot.json', json);
  bodies.set('ARTIFACTS.sha256', [...bodies].map(([path, text]) => `${hash(text)}  ${path}`).join('\n') + '\n');
  for (const [path, text] of bodies) { await mkdir(join(folder, path, '..'), { recursive: true }); await writeFile(join(folder, path), text); }
  return { folder, json };
}

const before = async (first, second) => first.evaluate((node, other) => Boolean(node.compareDocumentPosition(other) & Node.DOCUMENT_POSITION_FOLLOWING), await second.elementHandle());
const noOverflow = async page => expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);

test('username: first-run prefill, claim, result card, the address forms as page and sheet, pointers, change and remove', async ({ page, playwright }) => {
  test.setTimeout(120_000);
  const runtime = await startAccountLocalRuntime({ user: { sub: 'fake-user-handle', name: '@VeigaPunk' } });
  const first = await capture('2026-11-05', '2026-11-05T12:00:00Z');
  const second = await capture('2026-11-06', '2026-11-06T08:00:00Z');
  const host = new URL(runtime.base).host;
  let anonymous;
  let signed;
  try {
    anonymous = await playwright.request.newContext({ baseURL: runtime.base });
    const status = async (path, accept = 'text/html') => (await anonymous.get(path, { headers: { accept } })).status();

    // Sign-in lands on the account page, which asks for the username first.
    await page.goto(`${runtime.base}/auth/kimi?return=/account`);
    await expect(page).toHaveURL(`${runtime.base}/account`);
    const firstRun = page.locator('[data-account-username="first-run"]');
    await expect(firstRun).toBeVisible();
    expect(await before(firstRun, page.locator('.account-grid'))).toBe(true);
    await expect(firstRun.locator('[data-account-username-input]')).toHaveValue('veigapunk');
    await expect(firstRun.locator('[data-account-username-preview]')).toContainText(`${host}/veigapunk/latest`);

    // Skip keeps it on the page; it is still there after a reload, below the grid.
    await firstRun.locator('[data-account-username-skip]').click();
    await expect(page.locator('[data-account-username="unset"]')).toBeVisible();
    await page.reload();
    const unset = page.locator('[data-account-username="unset"]');
    await expect(unset.locator('[data-account-username-input]')).toHaveValue('veigapunk');
    await expect(page.locator('[data-account-username="first-run"]')).toHaveCount(0);

    // A reserved name is refused in the field; the prefilled name is claimed.
    await unset.locator('[data-account-username-input]').fill('latest');
    await unset.locator('[data-account-username-submit]').click();
    await expect(unset.locator('[data-account-username-input]')).toHaveAttribute('aria-invalid', 'true');
    await unset.locator('[data-account-username-input]').fill('VeigaPunk');
    await unset.locator('[data-account-username-submit]').click();
    const set = page.locator('[data-account-username="set"]');
    await expect(set.locator('[data-account-username-name]')).toHaveText('veigapunk');
    await expect(page.locator('[data-account-notice]')).toBeFocused();
    await noOverflow(page);
    expect(await status('/veigapunk/latest')).toBe(404); // nothing kept yet

    // Publish into the account through the review; the panel and the result card name the address.
    await page.goto(`${runtime.base}/`);
    await page.locator('[data-folder]').setInputFiles(first.folder);
    await expect(page.locator('[data-publish-destination]')).toContainText(`${host}/veigapunk/latest`);
    await page.locator('.publish > label input').check();
    await page.getByRole('button', { name: 'Publish unlisted link', exact: true }).click();
    const address = page.locator('.result-card [data-result-address] a');
    await expect(address).toHaveAttribute('href', '/veigapunk/latest');
    const unlisted = page.locator('.result-card a[href^="/s/"]').first();
    expect(await before(address, unlisted)).toBe(true);
    const firstPath = await unlisted.getAttribute('href');

    // A second, newer snapshot through the API with the same session.
    signed = await playwright.request.newContext({ baseURL: runtime.base, storageState: await page.context().storageState() });
    const published = await signed.post('/api/snapshots', { data: second.json, headers: { 'content-type': 'application/json' } });
    expect(published.status()).toBe(201);
    const secondPath = (await published.json()).path;

    // The three address forms as pages: the share address, the record, the headers.
    for (const [path, served] of [['/veigapunk', secondPath], ['/veigapunk/', secondPath], ['/veigapunk/latest', secondPath], ['/veigapunk/lkg', secondPath], ['/veigapunk/2026-11-05', firstPath], ['/veigapunk/2026-11-06', secondPath]]) {
      const response = await page.goto(runtime.base + path);
      expect(response.status(), path).toBe(200);
      expect(response.headers()['cache-control']).toBe('private, no-store');
      expect(response.headers()['x-robots-tag']).toBe('noindex, nofollow');
      await expect(page.locator('[data-share-address] a').first()).toHaveAttribute('href', path.replace(/\/$/, ''));
      await expect(page.locator('[data-share-address]')).toContainText(served);
      await expect(page.locator('#specs')).toContainText('Example Eight-Core Processor');
      await noOverflow(page);
    }

    // As sheets: `.md`, and curl's Accept on the bare address.
    for (const [path, day] of [['/veigapunk', '2026-11-06'], ['/veigapunk/latest', '2026-11-06'], ['/veigapunk/2026-11-05', '2026-11-05']]) {
      for (const [url, accept] of [[`${path}.md`, 'text/html'], [path, '*/*']]) {
        const response = await anonymous.get(url, { headers: { accept } });
        expect(response.status(), url).toBe(200);
        expect(response.headers()['content-type']).toBe('text/markdown; charset=utf-8');
        const body = await response.text();
        expect(body).toContain(`captured ${day}`);
        expect(body).toContain(`- This sheet: ${runtime.base}${path}.md`);
      }
    }

    // The 404s: unknown name, a date with nothing, an unknown word; designed page for browsers.
    for (const path of ['/nobody-here', '/nobody-here/latest', '/veigapunk/2026-01-01', '/veigapunk/whatever', '/veigapunk/2026-01-01.md']) {
      expect(await status(path), path).toBe(404);
    }
    const missing = await page.goto(`${runtime.base}/nobody-here/latest`);
    expect(missing.status()).toBe(404);
    await expect(page.locator('h1')).toBeVisible();

    // Pointers from the account page: last known good and the root.
    await page.goto(`${runtime.base}/account`);
    const firstId = firstPath.slice(3);
    const firstRow = page.locator(`[data-account-entry="${firstId}"]`);
    await expect(firstRow.locator('[data-account-dated] a')).toHaveAttribute('href', '/veigapunk/2026-11-05');
    await firstRow.locator('[data-account-pin="lkg"]').click();
    await expect(page.locator(`[data-account-entry="${firstId}"] [data-account-pin="lkg"]`)).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('[data-account-address="lkg"]')).toContainText('2026-11-05');
    await page.locator(`[data-account-entry="${firstId}"] [data-account-pin="front"]`).click();
    await expect(page.locator(`[data-account-entry="${firstId}"] [data-account-pin="front"]`)).toHaveAttribute('aria-pressed', 'true');
    await noOverflow(page);
    for (const [path, day] of [['/veigapunk/lkg.md', '2026-11-05'], ['/veigapunk.md', '2026-11-05'], ['/veigapunk/latest.md', '2026-11-06']]) {
      expect(await (await anonymous.get(path)).text(), path).toContain(`captured ${day}`);
    }

    // Change: the old addresses stop, the new ones work.
    await page.locator('[data-account-username-change]').click();
    await page.locator('#account-username-change [data-account-username-input]').fill('veiga-two');
    await page.locator('#account-username-change [data-account-username-submit]').click();
    await expect(page.locator('[data-account-username-name]')).toHaveText('veiga-two');
    for (const path of ['/veigapunk', '/veigapunk/latest', '/veigapunk/lkg', '/veigapunk/2026-11-05']) expect(await status(path), path).toBe(404);
    for (const path of ['/veiga-two', '/veiga-two/latest', '/veiga-two/lkg.md', '/veiga-two/2026-11-05']) expect(await status(path), path).toBe(200);

    // Remove: every address stops; the /s/ links keep working.
    await page.locator('[data-account-username-remove]').click();
    await page.locator('[data-account-username-remove-confirm]').click();
    await expect(page.locator('[data-account-username="unset"], [data-account-username="first-run"]')).toHaveCount(1);
    for (const path of ['/veiga-two', '/veiga-two.md', '/veiga-two/latest', '/veiga-two/lkg', '/veiga-two/2026-11-06']) expect(await status(path), path).toBe(404);
    for (const path of [firstPath, secondPath]) expect(await status(path), path).toBe(200);
  } finally {
    await anonymous?.dispose();
    await signed?.dispose();
    await runtime.close();
    await rm(first.folder, { recursive: true, force: true });
    await rm(second.folder, { recursive: true, force: true });
  }
});
