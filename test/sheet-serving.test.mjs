import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { onRequestGet, onRequestHead } from '../functions/s/[id].js';

const fixture = JSON.parse(readFileSync(new URL('../public/fixtures/sample-snapshot.json', import.meta.url), 'utf8'));
const raw = JSON.stringify(fixture);
const id = 'd'.repeat(32);
const origin = 'https://example.test';
const expiresAt = '2027-01-01T00:00:00.000Z';
const shell = readFileSync(new URL('../public/view.html', import.meta.url), 'utf8');
const notFoundPage = readFileSync(new URL('../public/404.html', import.meta.url), 'utf8');

// The page variant loads the real document through ASSETS, as production does.
const assets = { fetch: async input => {
  const path = new URL(input.url).pathname;
  if (path === '/view.html') return new Response(shell, { headers: { 'content-type': 'text/html; charset=utf-8' } });
  if (path === '/404.html') return new Response(notFoundPage, { headers: { 'content-type': 'text/html; charset=utf-8' } });
  return new Response(null, { status: 404 });
} };

const snapshotObject = entry => ({
  customMetadata: entry.customMetadata,
  async arrayBuffer() { return new TextEncoder().encode(entry.text).buffer; },
  async text() { return entry.text; },
});

// Same stub shape as storage-retention.test.mjs: findSnapshot reads owned/<id>.json then snapshots/<id>.json.
function bucketWith(text, { expiresAt: expiry = null } = {}) {
  const objects = new Map();
  if (text !== null) objects.set(`snapshots/${id}.json`, { text, customMetadata: expiry ? { expires_at: expiry } : {} });
  return {
    objects,
    async get(key) { const entry = objects.get(key); return entry ? snapshotObject(entry) : null; },
    async head(key) { const entry = objects.get(key); return entry ? snapshotObject(entry) : null; },
    async delete(key) { objects.delete(key); },
  };
}

const context = (bucket, segment, { accept, method = 'GET' } = {}) => ({
  env: { SNAPSHOTS: bucket, ASSETS: assets },
  params: { id: segment },
  request: new Request(`${origin}/s/${segment}`, { method, headers: accept === undefined ? {} : { accept } }),
});

const get = (bucket, segment, options) => onRequestGet(context(bucket, segment, options));
const head = (bucket, segment, options) => onRequestHead(context(bucket, segment, { ...options, method: 'HEAD' }));
const browserAccept = 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8';

test('the .md URL serves the full sheet as markdown with links built from the request origin', async () => {
  const response = await get(bucketWith(raw), `${id}.md`);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'text/markdown; charset=utf-8');
  const body = await response.text();
  assert.ok(body.startsWith('# xsnapshot of'));
  assert.ok(body.includes(`${origin}/s/${id}.md`));
  assert.ok(body.includes(`${origin}/api/snapshots/${id}`));
});

test('the extensionless URL negotiates the sheet for non-HTML clients and the page for browsers', async () => {
  // A client that names text/markdown at least as strongly as text/html gets the sheet.
  for (const accept of [undefined, '*/*', 'application/json', 'text/markdown, text/html, */*', 'text/markdown, text/html;q=0.9', 'text/html;q=0.8, text/markdown;q=0.9']) {
    const response = await get(bucketWith(raw), id, { accept });
    assert.equal(response.status, 200, `accept ${accept}`);
    assert.equal(response.headers.get('content-type'), 'text/markdown; charset=utf-8', `accept ${accept}`);
    assert.match(response.headers.get('vary') || '', /accept/i, `accept ${accept}`);
    assert.ok((await response.text()).startsWith('# xsnapshot of'), `accept ${accept}`);
  }
  for (const accept of ['text/html', browserAccept, 'text/html, text/markdown;q=0.5', 'text/html, text/markdown;q=0']) {
    const response = await get(bucketWith(raw), id, { accept });
    assert.equal(response.status, 200, `accept ${accept}`);
    assert.equal(response.headers.get('content-type'), 'text/html; charset=utf-8', `accept ${accept}`);
    assert.match(response.headers.get('vary') || '', /accept/i, `accept ${accept}`);
  }
});

test('the page carries the brief sheet in a pre and links both machine-readable routes', async () => {
  const response = await get(bucketWith(raw), id, { accept: 'text/html' });
  const dom = new JSDOM(await response.text());
  const access = dom.window.document.querySelector('.snapshot-access');
  assert.ok(access, 'the no-JavaScript block is present');
  const pre = access.querySelector('pre');
  assert.ok(pre, 'the brief sheet is a pre');
  assert.ok(pre.classList.contains('snapshot-sheet'));
  assert.ok(pre.textContent.startsWith('# xsnapshot of'));
  assert.ok(!pre.textContent.includes('glibc 2.41-1'), 'the brief sheet omits the full package list');
  assert.equal(access.querySelector(`a[href="/s/${id}.md"]`).getAttribute('type'), 'text/markdown');
  assert.equal(access.querySelector(`a[href="/api/snapshots/${id}"]`).getAttribute('rel'), 'alternate');
  assert.equal(access.querySelector('dl'), null, 'the old definition-list summary is gone');
  dom.window.close();

  const sheet = await (await get(bucketWith(raw), `${id}.md`)).text();
  assert.ok(sheet.includes('glibc 2.41-1'), 'the full sheet keeps the package list');
});

test('HEAD answers the same status and headers as GET for both variants', async () => {
  for (const [segment, accept] of [[`${id}.md`, undefined], [id, undefined], [id, 'text/html']]) {
    const getResponse = await get(bucketWith(raw, { expiresAt }), segment, { accept });
    const headResponse = await head(bucketWith(raw, { expiresAt }), segment, { accept });
    const label = `${segment} accept=${accept}`;
    assert.equal(headResponse.status, getResponse.status, label);
    for (const name of ['content-type', 'vary', 'cache-control', 'x-snapshot-expires', 'content-security-policy', 'x-robots-tag', 'x-content-type-options']) {
      assert.equal(headResponse.headers.get(name), getResponse.headers.get(name), `${label} ${name}`);
    }
    assert.equal(headResponse.body, null, label);
    assert.equal(await headResponse.text(), '', label);
  }
});

test('missing, malformed and expired records are plain-text 404s on every variant', async () => {
  const cases = [
    ['deadbeef'.repeat(4), () => bucketWith(null)],
    ['not-an-id', () => bucketWith(null)],
    ['not-an-id.md', () => bucketWith(null)],
    [`${id}.md`, () => bucketWith(raw, { expiresAt: '2020-01-01T00:00:00.000Z' })],
    [id, () => bucketWith(raw, { expiresAt: '2020-01-01T00:00:00.000Z' })],
  ];
  for (const [segment, make] of cases) {
    const response = await get(make(), segment);
    assert.equal(response.status, 404, segment);
    assert.equal(response.headers.get('content-type'), 'text/plain; charset=utf-8', segment);
    assert.equal(await response.text(), 'Snapshot not found.', segment);
    if (!segment.endsWith('.md')) assert.match(response.headers.get('vary') || '', /accept/i, segment);

    const headResponse = await head(make(), segment);
    assert.equal(headResponse.status, 404, `${segment} HEAD`);
    assert.equal(headResponse.headers.get('content-type'), 'text/plain; charset=utf-8', `${segment} HEAD`);
    assert.equal(headResponse.body, null, `${segment} HEAD`);
  }
});

// Bare `${id}md` is not a `.md` sheet path. A mutant endsWith("md") would strip "md",
// resolve the seeded 32-hex id, and return 200 — so this must 404 HTML, not miss by chance.
test('a bare id with a trailing md suffix without a dot is not a sheet path', async () => {
  const segment = `${id}md`;
  const bucket = bucketWith(raw);
  const response = await get(bucket, segment, { accept: 'text/html' });
  assert.equal(response.status, 404);
  assert.equal(response.headers.get('content-type'), 'text/html; charset=utf-8');
  assert.equal(await response.text(), notFoundPage);

  const headResponse = await head(bucketWith(raw), segment, { accept: 'text/html' });
  assert.equal(headResponse.status, 404);
  assert.equal(headResponse.headers.get('content-type'), 'text/html; charset=utf-8');
  assert.equal(headResponse.body, null);
  assert.equal(await headResponse.text(), '');
});

test('every sheet response carries the protective headers and the stored expiry', async () => {
  for (const [segment, accept] of [[`${id}.md`, undefined], [id, undefined], [id, '*/*']]) {
    const response = await get(bucketWith(raw, { expiresAt }), segment, { accept });
    const label = `${segment} accept=${accept}`;
    assert.equal(response.status, 200, label);
    assert.ok(response.headers.get('content-security-policy'), label);
    assert.equal(response.headers.get('cache-control'), 'private, no-store', label);
    assert.equal(response.headers.get('x-robots-tag'), 'noindex, nofollow', label);
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff', label);
    assert.equal(response.headers.get('x-snapshot-expires'), expiresAt, label);
    assert.ok(!response.headers.get('content-type').startsWith('text/html'), label);
  }
});

test('unparseable stored text never becomes a 500', async () => {
  for (const stored of ['not json', '[1,2]', '"x"']) {
    const pageResponse = await get(bucketWith(stored), id, { accept: 'text/html' });
    assert.equal(pageResponse.status, 200, stored);
    assert.equal(pageResponse.headers.get('content-type'), 'text/html; charset=utf-8', stored);

    for (const [segment, accept] of [[`${id}.md`, undefined], [id, undefined]]) {
      const response = await get(bucketWith(stored), segment, { accept });
      assert.equal(response.status, 200, `${stored} ${segment}`);
      assert.equal(response.headers.get('content-type'), 'text/plain; charset=utf-8', `${stored} ${segment}`);
      assert.ok((await response.text()).includes(`/api/snapshots/${id}`), `${stored} ${segment}`);
    }
  }
});

test('captured text stays inert in the page and in the sheet', async () => {
  const payload = '</pre><script>alert(1)</script><img src=x>';
  const hostile = structuredClone(fixture);
  hostile.hardware.cpu.model = payload;

  const plain = new JSDOM(await (await get(bucketWith(raw), id, { accept: 'text/html' })).text());
  const page = new JSDOM(await (await get(bucketWith(JSON.stringify(hostile)), id, { accept: 'text/html' })).text());
  const shellScripts = dom => [...dom.window.document.querySelectorAll('script:not(#xsnapshot-data)')].map(node => node.outerHTML);

  assert.equal(page.window.document.querySelector('img'), null);
  assert.equal(page.window.document.querySelectorAll('script').length, plain.window.document.querySelectorAll('script').length);
  assert.deepEqual(shellScripts(page), shellScripts(plain));
  assert.ok(page.window.document.querySelector('.snapshot-access pre').textContent.includes(payload));
  plain.window.close();
  page.window.close();
});
