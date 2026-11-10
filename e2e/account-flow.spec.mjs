import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { startAccountLocalRuntime } from '../test-support/account-local-runtime.mjs';

test('a signed-in user owns, views and deletes a snapshot, then signs out', async ({ page, playwright }) => {
  const runtime = await startAccountLocalRuntime();
  let request;
  try {
    const sample = await readFile('public/fixtures/sample-snapshot.json', 'utf8');
    await page.goto(`${runtime.base}/auth/kimi?return=/`, { waitUntil: 'networkidle' });
    await expect(page).toHaveURL(`${runtime.base}/`);
    request = await playwright.request.newContext({ baseURL: runtime.base, storageState: await page.context().storageState() });
    const me = () => request.get(`${runtime.base}/api/me`);
    const signedIn = await me();
    expect(signedIn.status()).toBe(200);
    const account = await signedIn.json();
    expect(account.signed_in).toBe(true);
    expect(account.provider).toBe('kimi');

    const published = await request.post(`${runtime.base}/api/snapshots`, {
      data: sample, headers: { 'content-type': 'application/json' },
    });
    expect(published.status()).toBe(201);
    const publication = await published.json();
    expect(publication.owner).toBe(true);
    expect(publication.rotated_id).toBeNull();

    const listed = await (await me()).json();
    expect(listed.snapshots.length).toBe(1);
    expect(listed.snapshots[0].id).toBe(publication.id);
    expect(listed.snapshots[0].path).toBe(publication.path);
    expect(listed.snapshots[0].expires_at).toBe(publication.expires_at);

    await page.goto(runtime.base + publication.path);
    await expect(page.locator('#xsnapshot-app')).toBeVisible();
    await expect(page.locator('#specs')).toContainText('Example Eight-Core Processor');

    const deleted = await request.delete(`${runtime.base}${publication.delete_path}`, { headers: { origin: runtime.base } });
    expect(deleted.status()).toBe(200);
    expect((await (await me()).json()).snapshots).toEqual([]);
    expect((await request.get(runtime.base + publication.path)).status()).toBe(404);

    const logout = await request.post(`${runtime.base}/auth/logout`, { headers: { origin: runtime.base } });
    expect(logout.status()).toBe(204);
    expect((await (await me()).json()).signed_in).toBe(false);
  } finally {
    await request?.dispose();
    await runtime.close();
  }
});
