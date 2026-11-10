import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';

async function noOverflow(page) {
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
}

// Targeted checks of authored native-tool controls, not a WCAG conformance audit.
async function controlChecks(page) {
 const failures=await page.evaluate(()=>{
  const failures=[];
  const rgba=text=>{const numbers=text.match(/[\d.]+/g)?.map(Number);return numbers?.length>=3?[...numbers.slice(0,3),numbers[3]??1]:null;};
  const background=element=>{
   const layers=[];for(let current=element;current;current=current.parentElement){const color=rgba(getComputedStyle(current).backgroundColor);if(color)layers.push(color);if(color?.[3]===1)break;}
   let result=[255,255,255];for(const [r,g,b,a]of layers.reverse())result=[r,g,b].map((value,i)=>value*a+result[i]*(1-a));return result;
  };
  const luminance=rgb=>rgb.slice(0,3).map(n=>n/255).map(n=>n<=.04045?n/12.92:((n+.055)/1.055)**2.4).reduce((sum,n,i)=>sum+n*[.2126,.7152,.0722][i],0);
  const contrast=(a,b)=>{const x=luminance(a),y=luminance(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);};
  for(const element of document.querySelectorAll('.workbench input,.workbench select,.workbench textarea,.workbench button')){
   const rect=element.getBoundingClientRect();if(!rect.width||!rect.height||element.disabled)continue;
   const style=getComputedStyle(element),bg=background(element),ink=rgba(style.color);
   if(!ink||contrast(ink,bg)<4.5)failures.push(element.id+': control text contrast');
   if(rect.width<24||rect.height<24)failures.push(element.id+': undersized target');
   if(element.matches('input,select,textarea')){
    if(!element.labels?.length&&!element.getAttribute('aria-label')&&!element.getAttribute('aria-labelledby'))failures.push(element.id+': missing label');
    const border=rgba(style.borderTopColor);
    if(!border||contrast(border,bg)<3)failures.push(element.id+': field boundary contrast');
    if(element.hasAttribute('placeholder')){const placeholder=rgba(getComputedStyle(element,'::placeholder').color);if(!placeholder||contrast(placeholder,bg)<4.5)failures.push(element.id+': placeholder contrast');}
   }
  }
  const ids=[...document.querySelectorAll('[id]')].map(x=>x.id);
  if(new Set(ids).size!==ids.length)failures.push('duplicate document IDs');
  return failures;
 });
 expect(failures).toEqual([]);
}

test('keyboard focus, named controls, contrast and high-contrast states remain usable',async({page},testInfo)=>{
 const errors=[];page.on('pageerror',error=>errors.push(error.message));
 await page.emulateMedia({reducedMotion:'reduce'});
 await page.goto('/');await page.keyboard.press('Tab');await expect(page.getByRole('link',{name:'Skip to snapshot import'})).toBeFocused();
 await page.keyboard.press('Enter');await expect(page.locator('#share')).toBeFocused();await noOverflow(page);
 await page.goto('/view.html?demo=1&goal=models');const localAI=page.getByRole('tab',{name:'Local AI'});
 await localAI.focus();await page.keyboard.press('End');await expect(page.getByRole('tab',{name:'Rebuild',exact:true})).toBeFocused();
 await page.keyboard.press('Home');await expect(page.getByRole('tab',{name:'Overview',exact:true})).toBeFocused();await page.keyboard.press('ArrowLeft');await expect(page.getByRole('tab',{name:'Rebuild',exact:true})).toBeFocused();
 await localAI.click();
 const reserve=page.getByLabel('Runtime / system reserve (GiB)');await reserve.fill('');await expect(reserve).toHaveAttribute('aria-invalid','true');await expect(page.locator('.field-error:visible')).toContainText('runtime reserve');await expect(reserve).toBeFocused();
 await reserve.fill('2');await expect(reserve).toHaveAttribute('aria-invalid','false');await expect(page.locator('.field-error:visible')).toHaveCount(0);
 const budget=page.getByLabel('Memory budget (GiB)');await budget.fill('0');await expect(budget).toHaveAttribute('aria-invalid','true');await expect(page.locator('.field-error:visible')).toContainText('above 0');
 await budget.fill('7.812345');await expect(budget).toHaveAttribute('aria-invalid','false');await controlChecks(page);await noOverflow(page);
 for(const label of ['Gaming','Troubleshoot','Changes','Rebuild']){
  await page.getByRole('tab',{name:label,exact:true}).click();await controlChecks(page);await noOverflow(page);
 }
 await page.getByRole('tab',{name:'Changes',exact:true}).click();
 const prior=JSON.parse(await readFile('public/fixtures/sample-snapshot.json','utf8'));prior.packages.all=Array.from({length:120},(_,i)=>'synthetic-'+i+' 1');
 await page.getByLabel('Choose comparison snapshot JSON').setInputFiles({name:'synthetic.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(prior))});
 const more=page.getByRole('button',{name:'Show 50 more changes'});await more.focus();await page.keyboard.press('Enter');
 await expect(page.locator('.comparison-row').nth(50)).toBeFocused();await expect(page.locator('.comparison-count')).toContainText('Showing 100');
 const clear=page.getByRole('button',{name:'Clear comparison'});await clear.focus();await page.keyboard.press('Enter');await expect(page.getByLabel('Choose comparison snapshot JSON')).toBeFocused();
 await page.emulateMedia({forcedColors:'active',reducedMotion:'reduce'});
 await localAI.click();await expect(localAI).toHaveCSS('border-top-width','2px');await expect(localAI).toHaveCSS('forced-color-adjust','none');await expect(page.locator('html')).toHaveCSS('scroll-behavior','auto');
 await reserve.fill('');await expect(reserve).toHaveCSS('border-top-style','dashed');await expect(page.locator('.field-error:visible')).toContainText('runtime reserve');
 await noOverflow(page);await page.evaluate(()=>scrollTo({top:0,behavior:'instant'}));await page.screenshot({path:testInfo.outputPath('high-contrast.png'),fullPage:true});
 expect(errors).toEqual([]);
});

test('paper media omits interactive chrome and exposes the unfolded complete record',async({page})=>{
 const sample=JSON.parse(await readFile('public/fixtures/sample-snapshot.json','utf8'));
 sample.storage.df+='\nsynthetic-long-fold-threshold '+('line '.repeat(30));
 await page.route('**/fixtures/sample-snapshot.json',route=>route.fulfill({json:sample}));
 await page.goto('/view?demo=1');
 await page.locator('#summary .record').waitFor();
 const before=await page.evaluate(()=>({closed:document.querySelectorAll('.fold:not([open])').length,counts:[...document.querySelectorAll('.inventory-count')].map(node=>node.textContent)}));
 expect(before.closed).toBeGreaterThan(0);
 await page.emulateMedia({media:'print'});
 await page.evaluate(()=>dispatchEvent(new Event('beforeprint')));
 expect(before.closed).toBeGreaterThan(0);
 for(const selector of ['.fold-brief pre','.fold pre']){
  const style=await page.locator(selector).first().evaluate(node=>({space:getComputedStyle(node).whiteSpace,wrap:getComputedStyle(node).overflowWrap}));expect(style.space).toBe('break-spaces');expect(style.wrap).toBe('anywhere');
 }
 expect(await page.evaluate(()=>['.topbar','.sidenav','.workbench','.section-jump','.publish','.delete','.inventory-pages'].every(selector=>[...document.querySelectorAll(selector)].every(node=>node.getClientRects().length===0)))).toBe(true);
 expect(await page.locator('body').evaluate(node=>getComputedStyle(node).backgroundColor)).toBe('rgb(255, 255, 255)');
 expect(await page.locator('.fold:not([open])').count()).toBe(0);
 expect(await page.locator('.inventory-row').count()).toBe(11);
 await page.emulateMedia({media:'screen'});
 await page.evaluate(()=>dispatchEvent(new Event('afterprint')));
 expect(await page.locator('.fold:not([open])').count()).toBe(before.closed);
 expect(await page.locator('.inventory-count').allTextContents()).toEqual(before.counts);
});

test('without an imported record, paper media retains the landing content',async({page},testInfo)=>{
 await page.goto('/');
 await expect(page.locator('#why')).toBeVisible();
 await page.emulateMedia({media:'print'});
 for(const selector of ['.hero','#ask','#commit','#why','.boundary','#share','#install'])await expect(page.locator(selector)).toBeVisible();
 await expect(page.locator('main.wrap > section.import-grid')).toHaveCount(0);
 await page.pdf({path:testInfo.outputPath('landing.pdf'),format:'A4'});
 const recordBox=await page.locator('.hero').evaluate(node=>{const hero=getComputedStyle(node),record=node.querySelector('.record');return{columns:hero.gridTemplateColumns,areas:hero.gridTemplateAreas,recordBreak:getComputedStyle(record).breakInside};});
 expect(recordBox.columns).not.toContain(' ');expect(recordBox.recordBreak).toBe('auto');
});

test('landing anchors resolve and the top bar keeps one row',async({page})=>{
 await page.goto('/');
 expect(await page.evaluate(()=>[...document.querySelectorAll('a[href^="#"]')].map(link=>link.getAttribute('href')).filter(href=>!document.getElementById(href.slice(1))))).toEqual([]);
 const eyebrows=await page.evaluate(()=>[...document.querySelectorAll('main.wrap > section')].filter(section=>!section.classList.contains('hero')).map(section=>section.querySelector('.eyebrow')?.textContent.trim()??''));
 expect(eyebrows.length).toBeGreaterThan(0);
 expect(eyebrows.map(text=>text.match(/^(\d{2})\b/)?.[1]??'')).toEqual(eyebrows.map((_,index)=>String(index+1).padStart(2,'0')));
 await expect(page.locator('.topbar a[href="/account"]')).toHaveCount(1);await expect(page.locator('.topbar a[href="/account"]')).toBeAttached();
 const fits=async()=>{
  const bar=await page.locator('.topbar').boundingBox();expect(bar.height).toBeLessThanOrEqual(54);
  const cta=page.locator('.topbar .button');await expect(cta).toBeVisible();
  const box=await cta.boundingBox(),width=page.viewportSize().width;
  expect(box.x).toBeGreaterThanOrEqual(0);expect(box.x+box.width).toBeLessThanOrEqual(width+1);
  await noOverflow(page);
 };
 await fits();
 for(const width of [320,390,768,1440]){await page.setViewportSize({width,height:900});await fits();}
});
