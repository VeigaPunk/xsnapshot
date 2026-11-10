import { test, expect } from '@playwright/test';

test('section navigation focuses its destination and preserves native history', async ({ page }) => {
 await page.goto('/view.html?demo=1');
 const heading=page.locator('#storage h2'),bar=page.locator('.topbar'),start=page.url();
 const jump=page.locator('.section-jump');
 if(await jump.isVisible())await jump.locator('summary').click();
 const link=page.locator('.sidenav a[href="#storage"]:visible, .section-jump a[href="#storage"]:visible');
 await link.scrollIntoViewIfNeeded();
 const before=await page.evaluate(()=>scrollY),entries=await page.evaluate(()=>history.length);
 await link.click();
 await expect(heading).toBeFocused();
 expect(await heading.evaluate(node=>node.getBoundingClientRect().top)).toBeGreaterThanOrEqual(await bar.evaluate(node=>node.getBoundingClientRect().bottom));
 expect(await page.evaluate(()=>location.hash)).toBe('#storage');
 await page.goBack();
 await expect(page).toHaveURL(start);
 await expect.poll(()=>page.evaluate(()=>scrollY)).toBeCloseTo(before,0);
 await page.goForward();
 await expect(page).toHaveURL(/#storage$/);
 await expect.poll(()=>heading.evaluate(node=>node.getBoundingClientRect().top)).toBeGreaterThanOrEqual(await bar.evaluate(node=>node.getBoundingClientRect().bottom));
 for(let repeat=0;repeat<2;repeat++){
  await page.evaluate(()=>scrollTo({top:0,behavior:'instant'}));
  if(await jump.isVisible()&&!await jump.evaluate(node=>node.open))await jump.locator('summary').click();
  await link.click();
 }
 expect(await page.evaluate(()=>history.length)).toBe(entries+1);
});

test('at narrow widths specifications stack labels above their values', async ({ page }) => {
 await page.goto('/view.html?demo=1');
 await expect(page.locator('#specs')).toBeVisible();
 if(page.viewportSize().width>480)return;
 const row=page.locator('#specs .specs > div').first();
 await expect(row).toHaveCSS('display','grid');
 const label=await row.locator('dt').boundingBox(),value=await row.locator('dd').boundingBox();
 expect(value.y).toBeGreaterThanOrEqual(label.y+label.height);
});
