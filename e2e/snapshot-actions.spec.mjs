import { test, expect } from '@playwright/test';
import { readFile, mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { createPublication, publicationHeaders } from '../public/assets/publication.js';
const hash = text => createHash('sha256').update(text).digest('hex');
const password = '.delete input[type="password"]';

async function capture() {
  const folder = await mkdtemp(join(tmpdir(), 'xsnapshot-actions-'));
  const data = JSON.parse(await readFile('public/fixtures/sample-snapshot.json', 'utf8'));
  const bodies = new Map([['REPORT.md', '# Synthetic action test\nNo real machine data.'], ['etc/example.conf', 'local-only artifact']]);
  data.artifacts = [...bodies].map(([path, text]) => ({ path, bytes: Buffer.byteLength(text), sha256: hash(text) }));
  data.config_index = [{ ...data.artifacts[1], source: '/etc/example.conf', snapshot_sha256: data.artifacts[1].sha256, redactions: 0 }];
  data.privacy.config_files_captured = 1;
  const json = JSON.stringify(data, null, 2) + '\n';
  bodies.set('data/snapshot.json', json);
  bodies.set('ARTIFACTS.sha256', [...bodies].map(([path, text]) => hash(text) + '  ' + path).join('\n') + '\n');
  for (const [path, text] of bodies) { await mkdir(join(folder, path, '..'), { recursive: true }); await writeFile(join(folder, path), text); }
  return { folder, json };
}

test('publication refuses redirects without forwarding snapshot bytes or its recovery token', async ({ page, context }) => {
  const { folder, json } = await capture();
  let posts = 0, forwarded = 0;
  await context.addCookies([{ name: 'unrelated-test-cookie', value: 'synthetic', url: 'http://127.0.0.1:8788' }]);
  await page.route('**/__unexpected_action_target', async route => { forwarded++; await route.fulfill({ status: 200, body: '{}' }); });
  await page.route('**/api/snapshots', async route => {
    posts++;
    const request = route.request(), headers = await request.allHeaders();
    expect(request.postData()).toBe(json);
    expect(headers.cookie).toBeUndefined(); expect(headers.referer).toBeUndefined();
    expect(headers['x-delete-token']).toMatch(/^[A-Za-z0-9_-]{43}$/);
    await route.fulfill({ status: 307, headers: { location: '/__unexpected_action_target' }, body: '' });
  });
  try {
    await page.goto('/'); await page.locator('[data-folder]').setInputFiles(folder);
    await page.locator('.publish > label input').check();
    await page.getByRole('button', { name: 'Publish unlisted link', exact: true }).click();
    await expect(page.locator('.publish > .status')).toContainText('outcome is uncertain');
    await expect(page.locator('.recovery-card')).toBeVisible();
    await expect(page.locator('.result-card')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Publish unlisted link', exact: true })).toBeDisabled();
    expect(posts).toBe(1); expect(forwarded).toBe(0);
  } finally { await rm(folder, { recursive: true, force: true }); }
});

test('shared deletion preserves recovery through misleading, redirected, lost and delayed outcomes', async ({ page, request, context }, testInfo) => {
  const receipt = await createPublication();
  const json = await readFile('public/fixtures/sample-snapshot.json', 'utf8');
  const publish = () => request.post('/api/snapshots', { headers: publicationHeaders(receipt), data: json });
  expect((await publish()).status()).toBe(201);
  await context.addCookies([{ name: 'unrelated-test-cookie', value: 'synthetic', url: 'http://127.0.0.1:8788' }]);
  await page.addInitScript(({ id, delete_token }) => sessionStorage.setItem('xsnapshot:delete:' + id, delete_token), receipt);
  let attempts = 0, forwarded = 0, browserPosts = 0;
  page.on('request', req => { if (req.method() === 'POST') browserPosts++; });
  await page.route('**/__unexpected_action_target', async route => { forwarded++; await route.fulfill({ status: 200, body: '{}' }); });
  await page.route('**' + receipt.delete_path, async route => {
    if (route.request().method() !== 'DELETE') return route.continue();
    attempts++;
    const headers = await route.request().allHeaders();
    expect(headers.authorization).toBe('Bearer ' + receipt.delete_token);
    expect(headers.cookie).toBeUndefined(); expect(headers.referer).toBeUndefined();
    if (attempts === 1) return route.fulfill({ status: 200, json: { deleted: true, id: 'a'.repeat(32) } });
    if (attempts === 2) return route.fulfill({ status: 307, headers: { location: '/__unexpected_action_target' }, body: '' });
    if (attempts === 3) return route.fulfill({ status: 404, json: { error: 'not_found' } });
    if (attempts === 4) { expect((await route.fetch()).status()).toBe(200); return route.abort('failed'); }
    return route.continue();
  });
  try {
    await page.goto(receipt.path);
    const button = page.getByRole('button', { name: 'Delete snapshot', exact: true });
    const consent = page.locator('[data-delete-consent]'), status = page.locator('.delete .status');
    await expect(page.locator(password)).toHaveValue(receipt.delete_token);
    await expect(button).toBeDisabled();
    await consent.focus(); await page.keyboard.press('Space'); await expect(button).toBeEnabled();
    await page.keyboard.press('Space'); await expect(button).toBeDisabled();
    expect(attempts).toBe(0);
    for (const message of ['could not be confirmed', 'could not be confirmed', 'Not found now.', 'could not be confirmed', 'Not found now.']) {
      await consent.check(); await button.click(); await expect(consent).toBeEnabled();
      await expect(status).toContainText(message); await expect(consent).not.toBeChecked(); await expect(button).toBeDisabled();
      await expect(page.locator(password)).toHaveValue(receipt.delete_token);
      expect(await page.evaluate(id => sessionStorage.getItem('xsnapshot:delete:' + id), receipt.id)).toBe(receipt.delete_token);
    }
    expect(attempts).toBe(5); expect(forwarded).toBe(0);
    expect((await request.head(receipt.delete_path)).status()).toBe(404);
    // Test harness models an already-sent publication finishing later. The UI
    // must never issue this replay; retained recovery must still remove it.
    expect((await publish()).status()).toBe(201);
    await consent.check(); await button.click(); await expect(status).toContainText('Deleted.');
    await expect(page.locator(password)).toHaveValue(''); await expect(button).toBeDisabled(); await expect(consent).toBeDisabled();
    expect(await page.evaluate(id => sessionStorage.getItem('xsnapshot:delete:' + id), receipt.id)).toBeNull();
    expect((await request.head(receipt.delete_path)).status()).toBe(404);
    expect(browserPosts).toBe(0); expect(attempts).toBe(6);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    await page.locator('.delete').screenshot({ path: testInfo.outputPath('shared-deletion.png') });
  } finally { await request.delete(receipt.delete_path, { headers: { authorization: 'Bearer ' + receipt.delete_token } }); }
});
