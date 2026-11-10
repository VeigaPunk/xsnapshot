import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { acceptsHtml, CONTENT_SECURITY_POLICY, PERMISSIONS_POLICY, securityHeaders } from '../functions/_lib/security.js';
import { storageResponse } from '../functions/_lib/http.js';
import { onRequestGet, onRequestHead } from '../functions/s/[id].js';

const canonical = readFileSync(new URL('../public/404.html', import.meta.url), 'utf8');
const unknownId = 'deadbeef'.repeat(4);
const origin = 'https://example.test';
const browserRequest = id => new Request(`${origin}/s/${id}`, { headers: { accept: 'text/html,application/xhtml+xml' } });
const missingBucket = { get: async () => null, head: async () => null };
const asset404 = { fetch: async input => {
  assert.equal(new URL(input.url).pathname, '/404.html');
  return new Response(canonical, { headers: { 'content-type': 'text/html; charset=utf-8' } });
} };
const redirectingAssets = { paths: [], fetch: async input => {
  const path = new URL(input.url).pathname;
  redirectingAssets.paths.push(path);
  if (path === '/404.html') return new Response(null, { status: 308, headers: { location: '/404' } });
  if (path === '/404') return new Response(canonical, { headers: { 'content-type': 'text/html; charset=utf-8' } });
  throw new Error(`unexpected asset path: ${path}`);
} };
function protectedResponse(response) {
  assert.ok(response.headers.get('cache-control').includes('no-store'));
  assert.equal(response.headers.get('x-robots-tag'), 'noindex, nofollow');
  assert.equal(response.headers.get('content-security-policy'), CONTENT_SECURITY_POLICY);
  assert.equal(response.headers.get('permissions-policy'), PERMISSIONS_POLICY);
  assert.equal(response.headers.get('x-frame-options'), 'DENY');
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(response.headers.get('referrer-policy'), 'no-referrer');
  assert.equal(response.headers.has('access-control-allow-origin'), false);
}

test('unknown, invalid and deleted shares serve exact canonical 404 only for HTML clients', async () => {
  for (const [id, bucket] of [[unknownId, missingBucket], ['not-an-id', missingBucket]]) {
    const response = await onRequestGet({ request: browserRequest(id), params: { id }, env: { SNAPSHOTS: bucket, ASSETS: asset404 } });
    assert.equal(response.status, 404);
    protectedResponse(response);
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
    assert.equal(response.headers.get('content-type'), 'text/html; charset=utf-8');
    assert.equal(await response.text(), canonical);
    const dom = new JSDOM(canonical);
    assert.equal(dom.window.document.querySelectorAll('h1').length, 1);
    assert.equal(dom.window.document.querySelector('meta[name=robots]').content, 'noindex, nofollow');
    assert.equal(dom.window.document.querySelector('script'), null);
    assert.equal(dom.window.document.querySelector('[style]'), null);
    assert.ok(!dom.window.document.body.textContent.includes(id));
    assert.ok(dom.window.document.body.textContent.includes('owner can delete it at any time'));
    dom.window.close();
  }
});

test('designed 404 is retried at the extensionless asset when the html path redirects', async () => {
  redirectingAssets.paths = [];
  const response = await onRequestGet({ request: browserRequest(unknownId), params: { id: unknownId }, env: { SNAPSHOTS: missingBucket, ASSETS: redirectingAssets } });
  assert.equal(response.status, 404);
  assert.equal(response.headers.get('content-type'), 'text/html; charset=utf-8');
  assert.equal(await response.text(), canonical);
  assert.deepEqual(redirectingAssets.paths, ['/404.html', '/404']);
});

test('missing share HEAD matches GET metadata without a document body', async () => {
  const response = await onRequestHead({ request: browserRequest(unknownId), params: { id: unknownId }, env: { SNAPSHOTS: missingBucket, ASSETS: asset404 } });
  assert.equal(response.status, 404);
  protectedResponse(response);
  assert.equal(response.headers.get('content-type'), 'text/html; charset=utf-8');
  assert.equal(await response.text(), '');
});

test('missing share HEAD without ASSETS retains the negotiated plain-text headers', async () => {
  const context = { request: browserRequest(unknownId), params: { id: unknownId }, env: { SNAPSHOTS: missingBucket } };
  const get = await onRequestGet(context);
  const head = await onRequestHead(context);
  assert.equal(head.status, get.status);
  assert.deepEqual([...head.headers].sort(), [...get.headers].sort());
  assert.equal(head.headers.get('content-type'), 'text/plain; charset=utf-8');
  assert.equal(head.body, null);
});

test('non-html clients retain their existing status, content type, cache and body', async () => {
  for (const accept of [undefined, '*/*', 'application/json', 'text/html;q=0']) {
    const request = new Request(`${origin}/s/${unknownId}`, { headers: accept ? { accept } : {} });
    const response = await onRequestGet({ request, params: { id: unknownId }, env: { SNAPSHOTS: missingBucket } });
    assert.equal(response.status, 404);
    protectedResponse(response);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.equal(response.headers.get('content-type'), 'text/plain; charset=utf-8');
    assert.equal(await response.text(), 'Snapshot not found.');
  }
});

test('browser storage failures are designed 503 pages while API consumers retain JSON', async () => {
  const diagnostic = 'private synthetic storage diagnostics';
  const failure = async () => { throw new Error(diagnostic); };
  const make = accept => onRequestGet({ request: new Request(`${origin}/s/${unknownId}`, { headers: { accept } }), params: { id: unknownId }, env: { SNAPSHOTS: { get: failure } } });
  const html = await make('text/html');
  assert.equal(html.status, 503);
  protectedResponse(html);
  assert.equal(html.headers.get('cache-control'), 'private, no-store');
  assert.equal(html.headers.get('retry-after'), '30');
  assert.equal(html.headers.get('content-type'), 'text/html; charset=utf-8');
  const body = await html.text();
  assert.ok(body.toLowerCase().includes('temporarily unavailable'));
  assert.ok(body.includes('not a report that the snapshot is missing or deleted'));
  assert.ok(!body.includes(diagnostic));
  assert.ok(!body.includes(unknownId));
  const json = await make('*/*');
  assert.equal(json.status, 503);
  protectedResponse(json);
  assert.equal(json.headers.get('cache-control'), 'no-store');
  assert.equal(json.headers.get('retry-after'), '30');
  assert.deepEqual(await json.json(), { error: 'storage_unavailable', message: 'Snapshot storage is temporarily unavailable. Please try again.' });
});

test('delete-path storage failure remains JSON for an HTML client', async () => {
  const response = await storageResponse(async () => { throw new Error('synthetic failure'); }, {
    deleting: true,
    request: browserRequest(unknownId),
  });
  assert.equal(response.status, 503);
  assert.equal(response.headers.get('content-type'), 'application/json; charset=utf-8');
  assert.equal(response.headers.get('retry-after'), '30');
  assert.equal((await response.json()).error, 'storage_unavailable');
});

test('browser HEAD strips a temporary failure body but retains Retry-After', async () => {
  const response = await onRequestHead({ request: browserRequest(unknownId), params: { id: unknownId }, env: { SNAPSHOTS: { get: async () => { throw new Error('synthetic failure'); }, head: async () => { throw new Error('synthetic failure'); } } } });
  assert.equal(response.status, 503);
  protectedResponse(response);
  assert.equal(response.headers.get('retry-after'), '30');
  assert.equal(response.headers.get('content-type'), 'text/html; charset=utf-8');
  assert.equal(await response.text(), '');
});

test('HTML negotiation accepts explicit HTML and rejects no or zero HTML', () => {
  for (const accept of ['text/html', 'text/html; q=0.4', 'application/json, text/html;q=.5', 'text/html ;q=0.9', 'text/html\t;q=0.5']) {
    assert.equal(acceptsHtml(new Request(origin, { headers: { accept } })), true);
  }
  for (const accept of ['text/html;q=0', 'text/html; q=0.0', 'text/html;q=0.0000', '*/*', '', 'json']) {
    assert.equal(acceptsHtml(new Request(origin, { headers: { accept } })), false);
  }
});

test('empty cache and robots caller values cannot suppress protective defaults', () => {
  const headers = securityHeaders({ 'cache-control': '', 'x-robots-tag': '' });
  assert.equal(headers.get('cache-control'), 'no-store');
  assert.equal(headers.get('x-robots-tag'), 'noindex, nofollow');
});
