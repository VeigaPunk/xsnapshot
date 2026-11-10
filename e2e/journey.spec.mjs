import { test, expect } from '@playwright/test';
import { readFile, mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';

// The import and publish journey a user walks: reload after publishing, rejected and
// empty selections, and the way from a loaded record to its publish review.
const hash = value => createHash('sha256').update(value).digest('hex');
const SHOTS = process.env.XSNAPSHOT_SHOTS || '';

async function capture() {
  const folder = await mkdtemp(join(tmpdir(), 'xsnapshot-journey-'));
  const data = JSON.parse(await readFile('public/fixtures/sample-snapshot.json', 'utf8'));
  const bodies = new Map([['REPORT.md', '# Synthetic journey test\nNo real machine data.'], ['etc/example.conf', 'synthetic local file body']]);
  data.artifacts = [...bodies].map(([path, text]) => ({ path, bytes: Buffer.byteLength(text), sha256: hash(text) }));
  data.config_index = [{ ...data.artifacts[1], source: '/etc/example.conf', snapshot_sha256: data.artifacts[1].sha256, redactions: 0 }];
  data.privacy.config_files_captured = 1;
  const json = JSON.stringify(data, null, 2) + '\n';
  bodies.set('data/snapshot.json', json);
  bodies.set('ARTIFACTS.sha256', [...bodies].map(([path, text]) => `${hash(text)}  ${path}`).join('\n') + '\n');
  for (const [path, text] of bodies) { await mkdir(join(folder, path, '..'), { recursive: true }); await writeFile(join(folder, path), text); }
  return folder;
}
async function noOverflow(page) { expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true); }
async function inViewport(locator, page) {
  const box = await locator.boundingBox(), size = page.viewportSize();
  expect(box).not.toBeNull();
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + Math.min(box.height, 40)).toBeLessThanOrEqual(size.height);
}

test('a publication is shown again after a reload until it is deleted from this tab', async ({ page, request }, testInfo) => {
  const folder = await capture();
  let id, token;
  try {
    await page.goto('/');
    await expect(page.locator('[data-published-notice]')).toHaveCount(0);
    await page.locator('[data-folder]').setInputFiles(folder);
    await page.locator('.publish > label input').check();
    await page.getByRole('button', { name: 'Publish unlisted link', exact: true }).click();
    await expect(page.locator('.result-card')).toBeVisible();
    await expect(page.locator('.recovery-card')).toHaveAttribute('open', '');
    const path = await page.locator('.result-card a').first().getAttribute('href');
    id = path.split('/').pop();
    token = await page.locator('.result-card p.command-line code').textContent();

    await page.reload();
    const notice = page.locator('[data-published-notice]');
    await expect(notice).toBeVisible();
    // The reload starts at the top, so the notice is on screen, not scrolled past.
    await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
    await inViewport(notice, page);
    await expect(notice.locator(`a[href="${path}"]`)).toBeVisible();
    await expect(notice.locator('a[href="/recover"]')).toBeVisible();
    await expect(notice.getByRole('button', { name: /delete token/i })).toBeVisible();
    await noOverflow(page);
    if (SHOTS && ['desktop', 'mobile'].includes(testInfo.project.name)) {
      const size = testInfo.project.name === 'desktop' ? { width: 1440, height: 900 } : { width: 390, height: 844 };
      const previous = page.viewportSize();
      await page.setViewportSize(size);
      await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
      await page.screenshot({ path: join(SHOTS, `reload-notice-${size.width}x${size.height}.png`), animations: 'disabled' });
      await page.setViewportSize(previous);
    }

    // Delete from this tab on the shared page, then come back: the notice is gone.
    await notice.locator(`a[href="${path}"]`).click();
    await expect(page.locator('.delete input[type="password"]')).toHaveValue(token);
    await page.locator('[data-delete-consent]').check();
    await page.locator('.delete button').click();
    await expect(page.locator('.delete .status')).toHaveClass(/done/);
    await page.goBack();
    await page.reload();
    await expect(page.locator('main')).toBeVisible();
    await expect(page.locator('[data-published-notice]')).toHaveCount(0);
  } finally {
    if (id && token) await request.delete(`/api/snapshots/${id}`, { headers: { authorization: `Bearer ${token}` } });
    await rm(folder, { recursive: true, force: true });
  }
});

test('a rejected import brings its alert into view and leaves focus on the picker', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const picker = page.locator('[data-file]');
  await picker.scrollIntoViewIfNeeded();
  await picker.setInputFiles({ name: 'not-a-snapshot.json', mimeType: 'application/json', buffer: Buffer.from('{"hello":"world"}') });
  const alert = page.locator('[data-stage] [role="alert"]');
  await expect(alert).toBeVisible();
  await expect.poll(async () => { const box = await alert.boundingBox(); return box && box.y >= 0 && box.y + 20 <= 844; }).toBe(true);
  await inViewport(alert, page);
  expect(await page.evaluate(() => document.activeElement?.closest?.('[data-stage]') === null)).toBe(true);
});

test('an empty folder says so, replacing an earlier error', async ({ page }) => {
  await page.goto('/');
  await page.locator('[data-file]').setInputFiles({ name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from('not json') });
  const alerts = page.locator('[data-stage] [role="alert"]');
  await expect(alerts).toHaveCount(1);
  const first = await alerts.textContent();
  // Playwright's directory upload never resolves for an empty folder, so the test sends
  // what the browser sends for one: a change event on the folder picker with no files.
  await page.locator('[data-folder]').evaluate(input => input.dispatchEvent(new Event('change')));
  await expect(alerts).toHaveCount(1);
  await expect(alerts).not.toHaveText(first);
  // The file picker with no files (nothing chosen) changes nothing.
  const second = await alerts.textContent();
  await page.locator('[data-file]').evaluate(input => { input.value = ''; input.dispatchEvent(new Event('change')); });
  await expect(alerts).toHaveText(second);
});

test('after an import, one link in the status line moves focus to the publish review', async ({ page }) => {
  const folder = await capture();
  try {
    await page.goto('/');
    await page.locator('[data-folder]').setInputFiles(folder);
    await expect(page.locator('.render .block > h2').first()).toBeFocused();
    const link = page.locator('[data-drop-status] [data-review-link]');
    await expect(link).toHaveCount(1);
    await link.click();
    await expect(page.locator('#publish-review')).toBeFocused();
    await inViewport(page.locator('#publish-review'), page);
  } finally { await rm(folder, { recursive: true, force: true }); }
});
