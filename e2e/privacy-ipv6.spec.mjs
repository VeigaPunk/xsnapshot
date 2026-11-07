import { test, expect } from '@playwright/test';
import { readFile, mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { createPublication, publicationHeaders } from '../public/assets/publication.js';
const hash = value => createHash('sha256').update(value).digest('hex');

async function chooseFolder(page, folder) {
  // Exercise the real chooser activation, including reset-before-open. Calling
  // setInputFiles twice without a click is not a user's same-folder reselect.
  const choosing = page.waitForEvent('filechooser');
  await page.locator('label.file').filter({ has: page.locator('[data-folder]') }).click();
  await (await choosing).setFiles(folder);
}


async function writeCapture(folder, note) {
  const data = JSON.parse(await readFile('public/fixtures/sample-snapshot.json', 'utf8'));
  const bodies = new Map([['REPORT.md', '# Synthetic privacy test\nNo real machine data.'], ['etc/example.conf', 'local-only artifact']]);
  data.artifacts = [...bodies].map(([path, text]) => ({ path, bytes: Buffer.byteLength(text), sha256: hash(text) }));
  data.config_index = [{ ...data.artifacts[1], source: '/etc/example.conf', snapshot_sha256: data.artifacts[1].sha256, redactions: 0 }];
  data.privacy.config_files_captured = 1; data.notes = [note];
  const json = JSON.stringify(data, null, 2) + '\n';
  bodies.set('data/snapshot.json', json);
  bodies.set('ARTIFACTS.sha256', [...bodies].map(([path, text]) => hash(text) + '  ' + path).join('\n') + '\n');
  for (const [path, text] of bodies) { await mkdir(join(folder, path, '..'), { recursive: true }); await writeFile(join(folder, path), text); }
  return json;
}

test('IPv6 is blocked locally and by the API; a corrected reimport needs fresh review', async ({ page, request }, testInfo) => {
  const folder = await mkdtemp(join(tmpdir(), 'xsnapshot-ipv6-'));
  let published, posts = 0;
  page.on('request', req => { if (req.method() === 'POST') posts++; });
  try {
    const json = await writeCapture(folder, 'Endpoint: https://[2001:db8:abcd::7]:8443/');
    await page.goto('/'); await chooseFolder(page, folder);
    const publish = page.getByRole('button', { name: 'Publish unlisted link', exact: true });
    await expect(page.locator('.publish > h2')).toHaveText('Preview only');
    await expect(page.locator('#scan')).toContainText('IPv6 address');
    await expect(page.locator('.publish')).toContainText('There is no override.');
    await page.locator('.publish > label input').check(); await expect(publish).toBeDisabled(); expect(posts).toBe(0);
    const prepared = await createPublication();
    const rejected = await request.post('/api/snapshots', { headers: publicationHeaders(prepared), data: json });
    expect(rejected.status()).toBe(400); expect(await rejected.json()).toMatchObject({ error: 'privacy_blocked' });
    expect((await request.head(prepared.delete_path)).status()).toBe(404);
    // Synthetic fixture correction models a new source capture; the website
    // must not silently rewrite the chosen JSON or carry old review consent.
    const corrected = await writeCapture(folder, 'Endpoint: <ipv6>');
    await chooseFolder(page, folder);
    await expect(page.locator('.publish > h2')).toHaveText('Ready for your review');
    await expect(page.locator('.publish > label input')).not.toBeChecked(); await expect(publish).toBeDisabled();
    await page.locator('.publish > label input').check(); await publish.click();
    await expect(page.locator('.result-card')).toBeVisible(); expect(posts).toBe(1);
    const path = await page.locator('.result-card a').getAttribute('href');
    const token = await page.locator('.result-card p.command-line code').textContent();
    published = { id: path.split('/').pop(), token };
    expect(await (await request.get('/api/snapshots/' + published.id)).text()).toBe(corrected);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  } finally {
    if (published) await request.delete('/api/snapshots/' + published.id, { headers: { authorization: 'Bearer ' + published.token } });
    await rm(folder, { recursive: true, force: true });
  }
});
