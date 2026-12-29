import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { createPublication, publicationHeaders } from '../public/assets/publication.js';

const cases = [
  { name: 'unavailable', title: 'Docker inventory unavailable', docker: {
    capture_status: 'unavailable', transport: 'local-unix-socket-only', daemon_identity_verified: false,
    info: {}, containers: [], images: [], volumes: [], networks: [],
    section_status: { info: 'not_attempted', containers: 'not_attempted', images: 'not_attempted', volumes: 'not_attempted', networks: 'not_attempted' },
  } },
  { name: 'partial', title: 'Partial Docker inventory', docker: {
    capture_status: 'partial', transport: 'local-unix-socket-only', daemon_identity_verified: false,
    info: { ServerVersion: 'synthetic' }, containers: ['synthetic | example | exited'], images: [], volumes: [], networks: [],
    section_status: { info: 'captured', containers: 'captured', images: 'timeout', volumes: 'command_failed', networks: 'captured' },
  } },
  { name: 'legacy', title: 'Docker capture status not recorded', docker: {
    info: { ServerVersion: 'synthetic-legacy' }, containers: ['synthetic legacy entry'], images: [], volumes: [], networks: [],
  } },
];

for (const fixture of cases) test(`Docker ${fixture.name} state survives local preview and exact-byte publication`, async ({ page, request, baseURL }, testInfo) => {
  const data = JSON.parse(await readFile('public/fixtures/sample-snapshot.json', 'utf8'));
  data.docker = fixture.docker;
  const json = JSON.stringify(data, null, 2) + '\n', prepared = await createPublication();
  const errors = [], external = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('request', req => { if (!req.url().startsWith(baseURL) && !req.url().startsWith('https://muse-helper.vgpnk1337.workers.dev/')) external.push(req.url()); });
  const check = async () => {
    const block = page.locator('#containers');
    await expect(block.locator('.docker-status')).toContainText(fixture.title);
    await expect(block).toContainText('not independently verified');
    if (fixture.name === 'partial') {
      await expect(block).toContainText('Query timed out'); await expect(block).toContainText('Query failed');
      await expect(block.locator('[data-docker-section=containers]')).toContainText('synthetic | example | exited');
      await expect(block.locator('[data-docker-section=networks]')).toContainText('No entries returned by this query.');
      await expect(block.locator('[data-docker-section=images]')).not.toContainText('No entries returned');
    } else {
      await expect(block).not.toContainText('No entries returned');
      if (fixture.name === 'legacy') await expect(block).toContainText('does not record a local-only Docker transport');
      else await expect(block).toContainText('Not queried');
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  };
  try {
    await page.goto('/');
    await page.locator('[data-file]').setInputFiles({ name: 'snapshot.json', mimeType: 'application/json', buffer: Buffer.from(json) });
    await expect(page.locator('.publish > h2')).toHaveText('Preview only'); await check();
    // The test harness explicitly publishes only its synthetic JSON. The UI
    // must remain unable to publish a single-file, unsealed preview.
    await expect(page.getByRole('button', { name: 'Publish unlisted link', exact: true })).toBeDisabled();
    const response = await request.post('/api/snapshots', { headers: publicationHeaders(prepared), data: json });
    expect(response.status()).toBe(201);
    expect(await (await request.get(prepared.delete_path)).text()).toBe(json);
    await page.goto(prepared.path); await check();
    await page.locator('#containers').scrollIntoViewIfNeeded();
    await page.screenshot({ path: testInfo.outputPath(`docker-${fixture.name}.png`), fullPage: true });
    expect(errors).toEqual([]); expect(external).toEqual([]);
  } finally {
    await request.delete(prepared.delete_path, { headers: { authorization: 'Bearer ' + prepared.delete_token } });
  }
});
