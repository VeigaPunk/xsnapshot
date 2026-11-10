import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { createPublication, publicationHeaders } from '../public/assets/publication.js';

// A published snapshot is the only thing these scenarios need; the fixture is
// synthetic and the receipt carries the delete token used for cleanup.
async function publish(request) {
  const receipt = await createPublication();
  const json = await readFile('public/fixtures/sample-snapshot.json', 'utf8');
  const response = await request.post('/api/snapshots', { headers: publicationHeaders(receipt), data: json });
  expect(response.status()).toBe(201);
  return receipt;
}

async function remove(request, receipt) {
  await request.delete(receipt.delete_path, { headers: { authorization: 'Bearer ' + receipt.delete_token } });
}

test.describe('shared link without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('the no-script block carries the brief sheet and its plain-text links', async ({ page, request }) => {
    const receipt = await publish(request);
    try {
      const response = await page.goto(receipt.path);
      expect(response.status()).toBe(200);
      expect(response.headers()['content-type']).toContain('text/html');
      const access = page.locator('.snapshot-access');
      await expect(access).toBeVisible();
      await access.locator('summary').click();
      const sheet = access.locator('pre.snapshot-sheet');
      await expect(sheet).toBeVisible();
      await expect(sheet).toHaveText(/^# xsnapshot of/);
      await expect(access.locator(`a[href="${receipt.path}.md"]`)).toBeVisible();
      await expect(access.locator(`a[href="${receipt.delete_path}"]`)).toBeVisible();
    } finally {
      await remove(request, receipt);
    }
  });
});

test.describe('shared link with JavaScript', () => {
  test('the interactive record renders and the sheet block stays closed', async ({ page, request }) => {
    const receipt = await publish(request);
    try {
      await page.goto(receipt.path);
      await expect(page.locator('#specs')).toContainText('Example Eight-Core Processor');
      await expect(page.locator('#xsnapshot-app')).toHaveAttribute('data-expires', /^\d{4}-\d{2}-\d{2}T/);
      await expect(page.locator('.snapshot-access')).toHaveJSProperty('open', false);
    } finally {
      await remove(request, receipt);
    }
  });

  test('the .md link is served as markdown', async ({ request }) => {
    const receipt = await publish(request);
    try {
      const response = await request.get(`${receipt.path}.md`);
      expect(response.status()).toBe(200);
      expect(response.headers()['content-type']).toBe('text/markdown; charset=utf-8');
      expect((await response.text()).startsWith('# xsnapshot of')).toBe(true);
    } finally {
      await remove(request, receipt);
    }
  });
});
