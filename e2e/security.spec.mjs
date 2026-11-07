import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { CONTENT_SECURITY_POLICY, PERMISSIONS_POLICY } from '../functions/_lib/security.js';

test('security headers protect static and shared pages while native tools remain usable', async ({ page, request }) => {
  const raw = await readFile('public/fixtures/sample-snapshot.json', 'utf8');
  const published = await request.post('/api/snapshots', {headers:{'content-type':'application/json'},data:raw});
  expect(published.status()).toBe(201); const receipt = await published.json();
  try {
    for (const path of ['/', '/recover.html', receipt.path, receipt.delete_path, '/s/'+'0'.repeat(32)]) {
      const response = await request.get(path);
      expect(response.headers()['content-security-policy']).toBe(CONTENT_SECURITY_POLICY);
      expect(response.headers()['permissions-policy']).toBe(PERMISSIONS_POLICY);
      expect(response.headers()['x-frame-options']).toBe('DENY');
      expect(response.headers()['referrer-policy']).toBe('no-referrer');
      expect(response.headers()['x-content-type-options']).toBe('nosniff');
      expect(response.headers()['access-control-allow-origin'], path).toBeUndefined();
    }
    await page.addInitScript(() => {
      window.__cspViolations = [];
      document.addEventListener('securitypolicyviolation', event => window.__cspViolations.push(event.effectiveDirective));
    });
    await page.goto(receipt.path); await expect(page.locator('#specs')).toContainText('Example Eight-Core Processor');
    await page.getByRole('tab',{name:'Local AI'}).click(); await expect(page.locator('.model-row')).toHaveCount(6);
    await page.getByLabel('Memory budget (GiB)').fill('2'); await expect(page.locator('.calculation-result')).toContainText('Over the chosen memory budget');
    expect(await page.evaluate(()=>window.__cspViolations)).toEqual([]);
    let externalAttempts = 0;
    await page.route('https://blocked.example.invalid/**', route => { externalAttempts++; return route.fulfill({status:200,body:'synthetic test only'}); });
    const current = page.url();
    await page.evaluate(async () => {
      const inline = document.createElement('script'); inline.textContent = 'window.__inlineRan = true'; document.body.append(inline);
      const button = document.createElement('button'); button.setAttribute('onclick','window.__handlerRan = true'); document.body.append(button); button.click();
      const script = document.createElement('script'); script.src = 'https://blocked.example.invalid/script.js'; document.body.append(script);
      const image = document.createElement('img'); image.src = 'https://blocked.example.invalid/image.png'; document.body.append(image);
      const base = document.createElement('base'); base.href = 'https://blocked.example.invalid/'; document.head.append(base);
      const form = document.createElement('form'); form.action = 'https://blocked.example.invalid/form'; document.body.append(form); form.requestSubmit();
      try { await fetch('https://blocked.example.invalid/request'); } catch { /* Expected CSP denial, no real data. */ }
    });
    // Violation events are asynchronous and can arrive in different orders.
    // Wait for every required policy signal, not only the fetch denial.
    const directives = ['connect-src','script-src-elem','script-src-attr','img-src','base-uri','form-action'];
    await expect.poll(()=>page.evaluate(expected=>expected.every(d=>window.__cspViolations.includes(d)),directives)).toBe(true);
    const checks = await page.evaluate(()=>({inline:window.__inlineRan,handler:window.__handlerRan,base:document.baseURI,violations:window.__cspViolations}));
    expect(checks.inline).toBeUndefined();expect(checks.handler).toBeUndefined();expect(checks.base).toBe(current);
    for (const directive of ['script-src-elem','script-src-attr','img-src','base-uri','form-action']) expect(checks.violations).toContain(directive);
    expect(externalAttempts).toBe(0);expect(page.url()).toBe(current);

    // The controlled parent has no CSP. This isolates the child's frame-ancestors
    // policy instead of accidentally passing because our own frame-src blocks it.
    const consoleMessages = [];
    page.on('console', msg => consoleMessages.push(msg.text()));
    await page.route('**/synthetic-frame-parent', route => route.fulfill({status:200,contentType:'text/html',body:`<!doctype html><html><body><iframe title="Framing test" src="${receipt.path}"></iframe></body></html>`}));
    await page.goto('/synthetic-frame-parent');
    await expect.poll(()=>consoleMessages.some(message=>message.includes('frame-ancestors'))).toBe(true);
    expect(await page.locator('iframe').evaluate(frame=>frame.contentDocument?.querySelector('#xsnapshot-app')!==null&&frame.contentDocument!==null)).toBe(false);
  } finally { await request.delete(receipt.delete_path, {headers:{authorization:'Bearer '+receipt.delete_token}}); }
});
