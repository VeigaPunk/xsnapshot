import { test, expect } from '@playwright/test';
import { readFile, mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
const hash=value=>createHash('sha256').update(value).digest('hex');
async function capture() {
 const folder=await mkdtemp(join(tmpdir(),'xsnapshot-browser-'));
 const data=JSON.parse(await readFile('public/fixtures/sample-snapshot.json','utf8'));
 const bodies=new Map([['REPORT.md','# Synthetic test report\nPrivacy: no personal machine was captured.'],['etc/example.conf','synthetic local file body']]);
 data.artifacts=[...bodies].map(([path,text])=>({path,bytes:Buffer.byteLength(text),sha256:hash(text)}));
 data.config_index=[{...data.artifacts[1],source:'/etc/example.conf',snapshot_sha256:data.artifacts[1].sha256,redactions:0}];data.privacy.config_files_captured=1;
 const json=JSON.stringify(data,null,2)+'\n';bodies.set('data/snapshot.json',json);bodies.set('ARTIFACTS.sha256',[...bodies].map(([path,text])=>`${hash(text)}  ${path}`).join('\n')+'\n');
 for(const [path,text]of bodies){await mkdir(join(folder,path,'..'),{recursive:true});await writeFile(join(folder,path),text);}
 return {folder,json};
}
async function noOverflow(page) {expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);}

test('landing and native tools render responsively without external requests',async({page,baseURL},testInfo)=>{
 const errors=[],external=[];page.on('pageerror',error=>errors.push(error.message));page.on('request',request=>{if(!request.url().startsWith(baseURL)&&!request.url().startsWith('https://muse-helper.vgpnk1337.workers.dev/'))external.push(request.url());});
 await page.goto('/');await expect(page.locator('h1')).toHaveCount(1);await expect(page.locator('h1 em')).toHaveCount(1);await noOverflow(page);await page.evaluate(()=>scrollTo({top:0,behavior:'instant'}));await page.screenshot({path:testInfo.outputPath('landing.png'),fullPage:true});
 await page.goto('/view?demo=1&goal=models');await expect(page.getByRole('tab',{name:'Local AI'})).toHaveAttribute('aria-selected','true');await expect(page.locator('.calculation-result')).toContainText('Within the chosen assumptions');
 await expect(page.locator('.model-row')).toHaveCount(6);
 await page.getByLabel('Context per conversation').selectOption('32768');await expect(page.locator('.calculation-result')).toContainText('Calculated KV cache4.50 GiB');
 await noOverflow(page);await page.evaluate(()=>scrollTo({top:0,behavior:'instant'}));await page.screenshot({path:testInfo.outputPath('models.png'),fullPage:true});
 await page.getByLabel('Memory budget (GiB)').fill('2');await expect(page.locator('.calculation-result')).toContainText('Over the chosen memory budget');
 await page.getByRole('tab',{name:'Local AI'}).focus();await page.keyboard.press('ArrowRight');await expect(page.getByRole('tab',{name:'Gaming'})).toBeFocused();
 await page.getByLabel('Published game profile').selectOption('cp2077-high');await expect(page.locator('.game-reference')).toContainText('not your FPS');
 await page.getByRole('button',{name:'Try synthetic frame-time sample'}).click();await expect(page.locator('.benchmark-result')).toContainText('Synthetic demonstration');await expect(page.locator('.benchmark-result')).toContainText('60.0');
 await noOverflow(page);await page.screenshot({path:testInfo.outputPath('gaming.png'),fullPage:true});
 await page.getByLabel('Choose frame-time CSV').setInputFiles({name:'frames.csv',mimeType:'text/csv',buffer:Buffer.from('frametime_ms\n'+Array(100).fill(25).join('\n'))});await expect(page.locator('.benchmark-result')).toContainText('Average FPS40.0');
 await page.getByLabel('Choose frame-time CSV').setInputFiles({name:'presentmon.csv',mimeType:'text/csv',buffer:Buffer.from('Application,ProcessID,SwapChainAddress,MsBetweenPresents\n'+Array(100).fill('synthetic,1,0xA,20').join('\n'))});await expect(page.locator('.benchmark-result')).toContainText('Average present rate (Hz)50.0');
 await page.getByLabel('Benchmark context (kept in this tab)').fill('Synthetic run, 1080p, Low, no RT');await expect(page.locator('.benchmark-result')).toContainText('Synthetic run, 1080p');
 const reportPromise=page.waitForEvent('download');await page.getByRole('button',{name:'Download run report'}).click();const report=await reportPromise;expect(report.suggestedFilename()).toBe('xsnapshot-benchmark-report.json');const reportData=JSON.parse(await readFile(await report.path(),'utf8'));expect(reportData.analysis.metric).toBe('application-presents');expect(reportData.analysis.averageFps).toBe(50);expect(JSON.stringify(reportData)).not.toContain('0xA');
 await noOverflow(page);await page.evaluate(()=>scrollTo({top:0,behavior:'instant'}));await page.screenshot({path:testInfo.outputPath('benchmark.png'),fullPage:true});
 await page.getByRole('tab',{name:'Changes',exact:true}).click();
 const earlier=JSON.parse(await readFile('public/fixtures/sample-snapshot.json','utf8'));earlier.captured_at='2026-10-01T00:00:00Z';earlier.hardware.memory.total_bytes=8*2**30;earlier.packages.all=['git 1.0','old-package 2.0'];earlier.config_index=[{path:'etc/old.conf',snapshot_sha256:'a'.repeat(64)}];
 await page.getByLabel('Choose comparison snapshot JSON').setInputFiles({name:'earlier.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(earlier))});
 await expect(page.locator('.comparison-summary')).toContainText('System fields changed1');await expect(page.locator('.comparison-results')).toContainText('old-package');
 await page.getByLabel('Filter recorded changes').fill('old-package');await expect(page.locator('.comparison-results')).toContainText('No longer in index');
 await page.getByLabel('Comparison direction').selectOption('reverse');await expect(page.locator('.comparison-results')).toContainText('New in index');await expect(page.locator('.comparison-summary')).toContainText('later timestamp');
 await page.getByLabel('Filter recorded changes').fill('');await noOverflow(page);await page.evaluate(()=>scrollTo({top:0,behavior:'instant'}));await page.screenshot({path:testInfo.outputPath('comparison.png'),fullPage:true});
 const comparisonPromise=page.waitForEvent('download');await page.getByRole('button',{name:'Download comparison report'}).click();const comparisonFile=await comparisonPromise;const comparison=JSON.parse(await readFile(await comparisonFile.path(),'utf8'));expect(comparison.schema).toBe('xsnapshot/comparison/v1');expect(comparison.beforeDate).toBe('2026-11-05T12:00:00Z');expect(comparison.packages.rows.some(row=>row.name==='old-package'&&row.status==='added')).toBe(true);
 await page.getByRole('button',{name:'Clear comparison'}).click();await expect(page.locator('.comparison-summary')).toContainText('Choose another snapshot');
 await page.getByRole('tab',{name:'Rebuild',exact:true}).click();await expect(page.getByLabel('Rebuild checklist')).toHaveValue(/REBUILD CHECKLIST/);
 const downloadPromise=page.waitForEvent('download');await page.getByRole('button',{name:'Download rebuild checklist'}).click();const download=await downloadPromise;expect(download.suggestedFilename()).toBe('xsnapshot-rebuild-checklist.txt');
 await noOverflow(page);expect(errors).toEqual([]);expect(external).toEqual([]);
});

test('folder review → publish → shared HTML/raw JSON → delete',async({page,request},testInfo)=>{
 const {folder,json}=await capture();let id,token;
 try {
  await page.goto('/');await page.locator('[data-folder]').setInputFiles(folder);expect(await page.locator('[data-folder]').evaluate(input=>input.files.length)).toBe(4);const publish=page.getByRole('button',{name:'Publish unlisted link'});await expect(publish).toBeDisabled();
  await page.getByText('Read REPORT.md · local only',{exact:true}).click();await expect(page.locator('.report-review pre')).toContainText('no personal machine');
  await page.getByRole('checkbox').check();await expect(publish).toBeEnabled();await publish.click();await expect(page.locator('.result-card')).toBeVisible();await expect(publish).toBeDisabled();
  const path=await page.locator('.result-card a').getAttribute('href');id=path.split('/').pop();token=await page.locator('.result-card p.command-line code').textContent();
  const raw=await request.get(`/api/snapshots/${id}`);expect(raw.status()).toBe(200);expect(await raw.text()).toBe(json);expect(await raw.text()).not.toContain('synthetic local file body');const expiry=raw.headers()['x-snapshot-expires'];expect(expiry).toBeTruthy();
  const html=await request.get(path,{headers:{accept:'text/html'}});const shared=await html.text();expect(shared).toContain('Machine-readable snapshot');expect(shared).not.toContain(token);expect(html.headers()['x-snapshot-expires']).toBe(expiry);expect(shared).toContain(`data-expires="${expiry}"`);
  await page.locator('.result-card a').click();await expect(page.locator('#specs')).toContainText('Example Eight-Core Processor');await expect(page.locator('.delete input[type="password"]')).toHaveValue(token);await noOverflow(page);await page.screenshot({path:testInfo.outputPath('shared.png'),fullPage:true});
  await expect(page.locator('#xsnapshot-app')).toHaveAttribute('data-expires', expiry);
  await expect(page.locator('.delete button')).toBeDisabled();await page.locator('[data-delete-consent]').check();await page.locator('.delete button').click();await expect(page.locator('.delete .status')).toContainText('Deleted.');expect((await request.get(path)).status()).toBe(404);expect((await request.get(`/api/snapshots/${id}`)).status()).toBe(404);
  if(testInfo.project.name==='desktop'){const smoke=await promisify(execFile)(process.execPath,['scripts/smoke.mjs']);expect(smoke.stdout).toContain('smoke ok');console.log(smoke.stdout);}
 } finally {if(id&&token)await request.delete(`/api/snapshots/${id}`,{headers:{authorization:`Bearer ${token}`}});await rm(folder,{recursive:true,force:true});}
});

