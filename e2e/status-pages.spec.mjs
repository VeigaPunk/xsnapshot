import { test, expect } from '@playwright/test';

// Unknown paths and missing shares serve one designed 404 document.
for (const path of ['/nope', '/s/' + '0'.repeat(32)]) {
  test(`designed 404 at ${path} reflows, reflects nothing and leads back to the site`, async ({ page }) => {
    const errors = [];
    // Chromium logs the 404 document itself at error level. Any other console
    // error, including a CSP refusal, is a defect.
    page.on('console', message => {
      if (message.type() !== 'error') return;
      if (message.location().url === page.url() && message.text().includes('status of 404')) return;
      errors.push(message.text());
    });
    page.on('pageerror', error => errors.push(error.message));
    const response = await page.goto(path);
    expect(response.status()).toBe(404);
    expect(response.headers()['content-security-policy']).toContain("default-src 'none'");
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
    await expect(page.locator('meta[name=robots]')).toHaveAttribute('content', 'noindex, nofollow');
    const body = await page.locator('body').textContent();
    expect(body).toContain('owner can delete it at any time');
    expect(body).not.toContain('nope');
    expect(body).not.toContain('0'.repeat(32));
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.getByRole('link', { name: 'Return to xsnapshot' }).focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/$/);
    expect(errors).toEqual([]);
  });
}
