import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';

test('inventory rows remain readable, named and fully reachable at every viewport',async({page},testInfo)=>{
 const data=JSON.parse(await readFile('public/fixtures/sample-snapshot.json','utf8'));
 // Synthetic data extends the normal sample response. Nothing is published.
 data.commands=Array.from({length:325},(_,i)=>({command:'example-tool --check component-'+String(i).padStart(3,'0'),returncode:i%2,stdout_bytes:120,stderr_bytes:0,started_at:'2026-11-05T12:00:01Z'}));
 const first=data.config_index[0],old=first.path;first.path='etc/example-configuration/'+('long-segment-'.repeat(8))+'settings.conf';
 const artifact=data.artifacts.find(item=>item.path===old);if(artifact)artifact.path=first.path;
 await page.route('**/fixtures/sample-snapshot.json',route=>route.fulfill({json:data}));
 const errors=[],outside=[],writes=[];
 page.on('pageerror',error=>errors.push(error.message));
 page.on('request',request=>{if(!request.url().startsWith('http://127.0.0.1:8788'))outside.push(request.url());if(request.method()!=='GET')writes.push(request.url());});
 await page.goto('/view.html?demo=1');
 const configs=page.getByRole('table',{name:'Captured config index',exact:true}),commands=page.getByRole('table',{name:'Recorded command invocations',exact:true});
 await expect(configs).toBeVisible();await expect(commands).toBeVisible();
 await expect(configs.getByRole('columnheader',{name:'SHA-256',exact:true})).toHaveCount(1);
 await expect(configs.getByRole('cell',{name:first.snapshot_sha256,exact:true})).toHaveCount(1);
 await expect(configs.getByRole('rowheader',{name:first.path,exact:true})).toHaveCount(1);
 const ax=await configs.ariaSnapshot();expect(ax).toContain('table "Captured config index"');expect(ax).toContain('columnheader "SHA-256"');expect(ax).toContain(first.path);
 const stacked=page.viewportSize().width<=600;
 await expect(configs.locator('tbody tr').first()).toHaveCSS('display',stacked?'block':'table-row');
 await expect(configs.locator('.inventory-cell-label').first()).toHaveCSS('display',stacked?'block':'none');
 if(stacked){
  const cell=await configs.locator('tbody tr').first().locator('th').boundingBox();expect(cell.width).toBeGreaterThan(180);
  const label=await configs.locator('.inventory-cell-label').first().boundingBox(),value=await configs.locator('.inventory-cell-value').first().boundingBox();expect(value.y).toBeGreaterThanOrEqual(label.y+label.height);
 }
 const filter=page.getByLabel('Search config index',{exact:true});await filter.fill(first.snapshot_sha256.slice(-20));await expect(configs.locator('.inventory-row')).toHaveCount(1);await expect(filter).toBeFocused();
 await filter.fill('no-config-matches');await expect(page.locator('#configs .inventory-count').last()).toContainText('No matching rows');await expect(configs).toContainText('No matching rows.');
 await filter.fill('');await expect(configs.locator('.inventory-row')).toHaveCount(data.config_index.length);
 await expect(commands.locator('.inventory-row')).toHaveCount(50);
 const pages=page.getByRole('navigation',{name:'Recorded command invocations pages'});
 await pages.getByRole('button',{name:'Last page',exact:true}).focus();await page.keyboard.press('Enter');
 await expect(commands.locator('.inventory-row').first()).toBeFocused();await expect(commands).toContainText('component-324');await expect(commands.locator('.inventory-row')).toHaveCount(25);
 await expect(pages.getByRole('button',{name:'Next page',exact:true})).toBeDisabled();
 const commandFilter=page.getByLabel('Search recorded commands',{exact:true});await commandFilter.fill('component-324');await expect(commands.locator('.inventory-row')).toHaveCount(1);await expect(commandFilter).toBeFocused();await expect(pages).toBeHidden();
 await commandFilter.fill('');await expect(commands.locator('.inventory-row')).toHaveCount(50);await expect(pages).toBeVisible();
 await pages.getByRole('button',{name:'Next page',exact:true}).click();await expect(commands).toContainText('component-050');await expect(commands.locator('.inventory-row').first()).toBeFocused();
 // Keep visual fixtures short while proving all 325 entries remain reachable.
 await commandFilter.fill('component-324');
 await page.getByLabel('Search artifact index',{exact:true}).fill('REPORT.md');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
 const ids=await page.locator('[id]').evaluateAll(nodes=>nodes.map(n=>n.id));expect(new Set(ids).size).toBe(ids.length);
 await page.evaluate(()=>scrollTo({top:0,behavior:'instant'}));
 await page.screenshot({path:testInfo.outputPath('inventory.png'),fullPage:true});
 const bounds=await page.locator('#configs').boundingBox();await testInfo.attach('inventory-bounds',{body:JSON.stringify({configs:bounds,commands:await page.locator('#commands').boundingBox(),scrollY:await page.evaluate(()=>scrollY)}),contentType:'application/json'});
 await page.emulateMedia({forcedColors:'active',reducedMotion:'reduce'});await expect(configs.getByRole('rowheader',{name:first.path,exact:true})).toHaveCount(1);
 expect(errors).toEqual([]);expect(outside).toEqual([]);expect(writes).toEqual([]);
});
