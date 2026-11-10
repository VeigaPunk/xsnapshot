import { chromium } from '@playwright/test';
import { createServer } from 'node:http';
import { readFile, writeFile } from 'node:fs/promises';
import { extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// From the repository root: node scripts/og-generate.mjs
// Uses only checked-in tokens, card markup and self-hosted fonts. A throwaway
// loopback server is necessary because font URLs in tokens.css are root-relative.
const publicRoot = fileURLToPath(new URL('../public/', import.meta.url));
const output = new URL('../public/og.png', import.meta.url);
const iconOutput = new URL('../public/apple-touch-icon.png', import.meta.url);
const faviconOutput = new URL('../public/favicon.ico', import.meta.url);
const types = { '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
const files = new Map([
  ['/og-card.html', fileURLToPath(new URL('./og-card.html', import.meta.url))],
  ['/og-touch-icon.svg', fileURLToPath(new URL('./og-touch-icon.svg', import.meta.url))],
  ['/og-card.css', fileURLToPath(new URL('./og-card.css', import.meta.url))],
]);
const fixture = JSON.parse(await readFile(fileURLToPath(new URL('../public/fixtures/sample-snapshot.json', import.meta.url)), 'utf8'));
const sample = {
  hostname: fixture.host?.hostname,
  date: fixture.snapshot_id,
  packages: fixture.packages?.all_count,
  configs: fixture.config_index?.length,
  redactions: fixture.privacy?.redactions_applied,
};
if (Object.values(sample).some(value => typeof value !== 'string' && !Number.isSafeInteger(value))) throw Error('The social-card fixture lacks its host, date or counts.');
const server = createServer(async (request, response) => {
  try {
    const pathname = decodeURIComponent(new URL(request.url, 'http://127.0.0.1').pathname);
    const path = files.get(pathname) || resolve(publicRoot, `.${pathname}`);
    if (!(files.has(pathname) || path.startsWith(publicRoot))) { response.writeHead(403).end(); return; }
    const bytes = await readFile(path);
    response.writeHead(200, { 'content-type': types[extname(path)] || 'application/octet-stream' }).end(bytes);
  } catch (error) { response.writeHead(404).end(); console.error('Asset server failed:', request.url, error.message); }
});
await new Promise(resolveListen => server.listen(0, '127.0.0.1', resolveListen));
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
  const failures = [];
  page.on('response', response => { if (response.status() >= 400) failures.push(`${response.status()} ${response.url()}`); });
  await page.goto(`${origin}/og-card.html`, { waitUntil: 'networkidle' });
  await page.evaluate(sample => {
    document.querySelector('[data-host-name]').textContent = sample.hostname;
    document.querySelector('[data-sample-date]').textContent = sample.date;
    document.querySelector('[data-package-count]').textContent = String(sample.packages);
    document.querySelector('[data-config-count]').textContent = String(sample.configs);
    document.querySelector('[data-redaction-count]').textContent = String(sample.redactions);
  }, sample);
  await page.evaluate(() => document.fonts.ready);
  const fonts = await page.evaluate(() => ({
    bold: document.fonts.check('700 40px "JetBrains Mono NL"'),
    italic: document.fonts.check('italic 40px "JetBrains Mono NL"'),
    boldFace: [...document.fonts].some(face => face.family === 'JetBrains Mono NL' && face.weight === '700' && face.status === 'loaded'),
    italicFace: [...document.fonts].some(face => face.family === 'JetBrains Mono NL' && face.style === 'italic' && face.status === 'loaded'),
  }));
  if (failures.length || Object.values(fonts).some(loaded => !loaded)) throw Error(`Social-card asset/font failure: ${JSON.stringify({ failures, fonts })}`);
  const size = await page.evaluate(() => ({ width: document.documentElement.scrollWidth, height: document.documentElement.scrollHeight }));
  if (size.width !== 1200 || size.height !== 630) throw Error(`Unexpected card size: ${JSON.stringify(size)}`);
  await page.screenshot({ path: fileURLToPath(output), fullPage: true });
  await page.goto(`${origin}/og-touch-icon.svg`);
  await page.locator('svg').screenshot({ path: fileURLToPath(iconOutput) });
  await page.goto(`${origin}/favicon.svg`);
  await page.setViewportSize({ width: 32, height: 32 });
  const faviconPng = await page.locator('svg').screenshot();
  // ICO can wrap PNG directly; these fields use their directory-entry offsets.
  const directory = { type: 2, count: 4, width: 6, height: 7, planes: 10, bitCount: 12, size: 14, offset: 18 };
  const ico = Buffer.alloc(22);
  ico.writeUInt16LE(0, 0);
  ico.writeUInt16LE(1, directory.type);
  ico.writeUInt16LE(1, directory.count);
  ico[directory.width] = 32;
  ico[directory.height] = 32;
  ico.writeUInt16LE(1, directory.planes);
  ico.writeUInt16LE(32, directory.bitCount);
  ico.writeUInt32LE(faviconPng.length, directory.size);
  ico.writeUInt32LE(ico.length, directory.offset);
  await writeFile(faviconOutput, Buffer.concat([ico, faviconPng]));
  console.log(`Wrote ${fileURLToPath(faviconOutput)} (32x32 PNG-in-ICO) from the primary SVG mark.`);
  console.log(`Wrote ${fileURLToPath(output)} (1200x630) and ${fileURLToPath(iconOutput)} (180x180) with verified JetBrains Mono NL.`);
} finally {
  await browser.close();
  await new Promise(resolveClose => server.close(resolveClose));
}
