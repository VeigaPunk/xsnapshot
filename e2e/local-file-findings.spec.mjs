import { test, expect } from '@playwright/test';
import { readFile, mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
const hash=value=>createHash('sha256').update(value).digest('hex');
const FLAGGED_VALUE='abcdefghijklmnop';
// Synthetic complete folder whose only config body has identifier-shaped text.
async function capture() {
 const folder=await mkdtemp(join(tmpdir(),'xsnapshot-local-findings-'));
 const data=JSON.parse(await readFile('public/fixtures/sample-snapshot.json','utf8'));
 const bodies=new Map([['REPORT.md','# Synthetic test report\nPrivacy: no personal machine was captured.'],['etc/flagged.conf',`password=${FLAGGED_VALUE}\n`]]);
 data.artifacts=[...bodies].map(([path,text])=>({path,bytes:Buffer.byteLength(text),sha256:hash(text)}));
 data.config_index=[{...data.artifacts[1],source:'/etc/flagged.conf',snapshot_sha256:data.artifacts[1].sha256,redactions:0}];data.privacy.config_files_captured=1;
 const json=JSON.stringify(data,null,2)+'\n';bodies.set('data/snapshot.json',json);bodies.set('ARTIFACTS.sha256',[...bodies].map(([path,text])=>`${hash(text)}  ${path}`).join('\n')+'\n');
 for(const [path,text]of bodies){await mkdir(join(folder,path,'..'),{recursive:true});await writeFile(join(folder,path),text);}
 return {folder,json};
}

test('flagged local file → listed, acknowledged, published, opened, deleted',async({page,request,baseURL})=>{
 const origin=new URL(baseURL).origin;
 const {folder,json}=await capture();let id,token;
 try {
  await page.goto('/');await page.locator('[data-folder]').setInputFiles(folder);
  const findings=page.locator('.publish .local-findings');
  await expect(findings).toContainText('Local files with identifier-shaped text');await expect(findings).toContainText('not uploaded');
  const table=findings.getByRole('table',{name:/Local-only files with identifier-shaped text/});
  await expect(table.locator('tbody tr')).toHaveCount(1);await expect(table.locator('tbody th')).toHaveText('etc/flagged.conf');await expect(table).toContainText('secret-shaped assignment (1)');
  expect(await page.content()).not.toContain(FLAGGED_VALUE);expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
  const publish=page.getByRole('button',{name:'Publish unlisted link'});await expect(publish).toBeDisabled();
  await page.getByRole('checkbox',{name:/I reviewed this REPORT\.md/}).check();await expect(publish).toBeDisabled();
  const ack=page.getByRole('checkbox',{name:/I checked the 1 local file reported above/});await expect(ack).toHaveAttribute('data-local-ack','');
  await ack.focus();await page.keyboard.press('Space');await expect(ack).toBeChecked();await expect(publish).toBeEnabled();
  const posted=page.waitForRequest(req=>req.method()==='POST'&&new URL(req.url()).pathname==='/api/snapshots');
  await publish.click();const body=(await posted).postData();expect(body).toBe(json);expect(body).not.toContain(FLAGGED_VALUE);
  await expect(page.locator('.result-card')).toBeVisible();await expect(publish).toBeDisabled();
  const path=await page.locator('.result-card a').getAttribute('href');id=path.split('/').pop();token=await page.locator('.result-card p.command-line code').textContent();
  expect(await page.locator('.result-card a').textContent()).toBe(origin+path);
  const raw=await request.get(`/api/snapshots/${id}`);expect(raw.status()).toBe(200);const rawText=await raw.text();expect(rawText).toBe(json);expect(rawText).not.toContain(FLAGGED_VALUE);
  await page.locator('.result-card a').click();await expect(page).toHaveURL(origin+path);await expect(page.locator('#specs')).toContainText('Example Eight-Core Processor');
  await expect(page.locator('.delete input[type="password"]')).toHaveValue(token);
  await page.locator('[data-delete-consent]').check();await page.locator('.delete button').click();await expect(page.locator('.delete .status')).toContainText('Deleted.');
  expect((await request.get(path)).status()).toBe(404);expect((await request.get(`/api/snapshots/${id}`)).status()).toBe(404);
 } finally {if(id&&token)await request.delete(`/api/snapshots/${id}`,{headers:{authorization:`Bearer ${token}`}});await rm(folder,{recursive:true,force:true});}
});
