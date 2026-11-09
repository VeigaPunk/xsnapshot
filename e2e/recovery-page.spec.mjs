import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { createPublication, publicationHeaders, recoveryText } from '../public/assets/publication.js';

for (const lostDeleteResponse of [false, true]) test(`private receipt reopens in a fresh page and ${lostDeleteResponse ? 'keeps uncertain deletion recoverable' : 'deletes only after explicit consent'}`, async ({ page, request }, testInfo) => {
  const receipt = await createPublication();
  const json = await readFile('public/fixtures/sample-snapshot.json', 'utf8');
  const uploaded = await request.post('/api/snapshots', { headers: publicationHeaders(receipt), data: json });
  expect(uploaded.status()).toBe(201);
  let calls = [];
  try {
    await page.goto('/recover.html');
    const origin = new URL(page.url()).origin;
    const file = (site = origin) => ({ name: 'private-recovery.json', mimeType: 'application/json', buffer: Buffer.from(recoveryText(receipt, site)) });
    page.on('request', req => { if (new URL(req.url()).pathname.startsWith('/api/')) calls.push({method:req.method(),url:req.url(),headers:req.headers()}); });
    const picker = page.locator('[data-recovery-file]');
    await picker.setInputFiles(file('https://other.example.test'));
    await expect(page.locator('[data-recovery-status]')).toContainText('different site');
    expect(calls.length).toBe(0); await expect(page.locator('.recovery-loaded')).toHaveCount(0);
    await picker.setInputFiles(file());
    await expect(page.locator('.recovery-loaded')).toBeVisible();
    expect(calls.length).toBe(0);
    expect(await page.evaluate(() => sessionStorage.length)).toBe(0);
    expect(await page.locator('body').innerHTML()).not.toContain(receipt.delete_token);
    const remove = page.getByRole('button', { name: 'Delete published snapshot' });
    const consent = page.locator('[data-recovery-consent]');
    await expect(remove).toBeDisabled();
    await expect(consent).toHaveCSS('outline-width', '1px');
    await expect(consent).toHaveCSS('outline-color', 'rgba(255, 255, 255, 0.55)');
    await consent.focus(); await page.keyboard.press('Space'); await expect(consent).toBeChecked();
    await expect(consent).toHaveCSS('outline-width', '2px');
    await page.keyboard.press('Space'); await expect(consent).not.toBeChecked(); await expect(remove).toBeDisabled();
    await page.getByRole('button', { name: 'Check availability' }).click();
    await expect(page.locator('[data-recovery-check-status]')).toContainText('Available now');
    expect(calls.length).toBe(1); expect(calls[0].method).toBe('HEAD'); expect(calls[0].headers.authorization).toBeUndefined(); expect(JSON.stringify(calls)).not.toContain(receipt.delete_token);
    const head = await request.head(receipt.delete_path); expect(head.status()).toBe(200); expect((await head.body()).length).toBe(0); expect(head.headers()['cache-control']).toContain('no-store');
    if (!lostDeleteResponse) {
      await page.goto('/'); await page.goBack(); await expect(page.locator('.recovery-loaded')).toHaveCount(0);
      await picker.setInputFiles(file()); await expect(page.locator('.recovery-loaded')).toBeVisible();
      expect(calls.length).toBe(1);
      await page.evaluate(() => window.scrollTo({top:0,behavior:'instant'}));
      await page.screenshot({path:testInfo.outputPath('recovery-page.png'),fullPage:true});
    } else {
      let intercepted = false;
      await page.route('**/api/snapshots/' + receipt.id, async route => {
        if (route.request().method() !== 'DELETE' || intercepted) return route.continue();
        intercepted = true; const response = await route.fetch(); expect(response.status()).toBe(200); await route.abort('failed');
      });
    }
    await page.locator('[data-recovery-consent]').check(); await remove.click();
    const status = page.locator('[data-recovery-delete-status]');
    if (lostDeleteResponse) {
      await expect(status).toContainText('could not be confirmed'); await expect(remove).toBeDisabled();
      await page.locator('[data-recovery-consent]').check(); await remove.click(); await expect(status).toContainText('Not found now');
      await expect(status).toContainText('delayed request'); await expect(page.locator('.recovery-loaded')).toBeVisible();
    } else await expect(status).toContainText('Deleted.');
    expect((await request.head(receipt.delete_path)).status()).toBe(404);
    expect(calls.filter(call=>call.method==='DELETE').length).toBe(lostDeleteResponse?2:1);
    expect(calls.every(call=>new URL(call.url).origin===origin)).toBe(true);
    expect(calls.some(call=>call.method==='POST')).toBe(false);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    await page.getByRole('button', { name: 'Clear receipt', exact: true }).click(); await expect(page.locator('.recovery-loaded')).toHaveCount(0);
  } finally { await request.delete(receipt.delete_path, {headers:{authorization:'Bearer '+receipt.delete_token}}); }
});
