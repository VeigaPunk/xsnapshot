import {test,expect} from '@playwright/test';
import {readFile,mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash,randomBytes} from 'node:crypto';
const hash=text=>createHash('sha256').update(text).digest('hex');
async function capture(){
 const folder=await mkdtemp(join(tmpdir(),'xsnapshot-recovery-')),data=JSON.parse(await readFile('public/fixtures/sample-snapshot.json','utf8'));
 const bodies=new Map([['REPORT.md','# Synthetic recovery test\nNo real machine data.'],['etc/example.conf','local-only artifact']]);
 data.artifacts=[...bodies].map(([path,text])=>({path,bytes:Buffer.byteLength(text),sha256:hash(text)}));data.config_index=[{...data.artifacts[1],source:'/etc/example.conf',snapshot_sha256:data.artifacts[1].sha256,redactions:0}];data.privacy.config_files_captured=1;
 const json=JSON.stringify(data,null,2)+'\n';bodies.set('data/snapshot.json',json);bodies.set('ARTIFACTS.sha256',[...bodies].map(([path,text])=>hash(text)+'  '+path).join('\n')+'\n');
 for(const [path,text]of bodies){await mkdir(join(folder,path,'..'),{recursive:true});await writeFile(join(folder,path),text);}return {folder,json};
}
test('lost publish response keeps a private receipt that can recover and delete the real object',async({page,request},testInfo)=>{
 const {folder,json}=await capture();let receipt,posts=0;
 try{
  await page.route('**/api/snapshots',async route=>{
   posts++;const headers=route.request().headers();expect(headers['x-snapshot-id']).toMatch(/^[a-f0-9]{32}$/);expect(headers['x-delete-token']).toMatch(/^[A-Za-z0-9_-]{43}$/);
   const response=await route.fetch();expect(response.status()).toBe(201);receipt=await response.json();expect(receipt.id).toBe(headers['x-snapshot-id']);expect(receipt.delete_token).toBe(headers['x-delete-token']);await route.abort('failed');
  });
  await page.goto('/');await page.locator('[data-folder]').setInputFiles(folder);const publish=page.getByRole('button',{name:'Publish unlisted link',exact:true});await expect(publish).toBeDisabled();
  await page.locator('.publish > label input').check();await publish.click();await expect(page.locator('.publish > .status')).toContainText('outcome is uncertain');await expect(publish).toBeDisabled();await expect(page.locator('.result-card')).toHaveCount(0);expect(posts).toBe(1);
  const card=page.locator('.recovery-card');await expect(card).toBeVisible();await expect(card).toContainText('not confirmation');await expect(card.locator('a').first()).toHaveAttribute('href',receipt.path);
  const pending=page.waitForEvent('download');await page.getByRole('button',{name:'Save private recovery receipt'}).click();const download=await pending;const recovery=JSON.parse(await readFile(await download.path(),'utf8'));expect(recovery.id).toBe(receipt.id);expect(recovery.delete_token).toBe(receipt.delete_token);expect(recovery.schema).toBe('xsnapshot/private-recovery/v1');expect(JSON.stringify(recovery)).not.toContain('hardware');
  await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));await testInfo.attach('recovery-bounds',{body:JSON.stringify(await card.boundingBox()),contentType:'application/json'});await page.screenshot({path:testInfo.outputPath('publication-recovery.png'),fullPage:true,mask:[card.locator('code')]});
  const headers={'content-type':'application/json','x-snapshot-id':receipt.id,'x-delete-token':receipt.delete_token};
  const replay=await request.post('/api/snapshots',{headers,data:json});expect(replay.status()).toBe(200);expect((await replay.json()).replayed).toBe(true);
  const conflict=await request.post('/api/snapshots',{headers,data:json+'\n'});expect(conflict.status()).toBe(409);expect(await (await request.get(receipt.delete_path)).text()).toBe(json);
  await card.locator('a').first().click();await expect(page.locator('.delete input[type="password"]')).toHaveValue(receipt.delete_token);await expect(page.locator('#specs')).toContainText('Example Eight-Core Processor');
  await expect(page.locator('.delete button')).toBeDisabled();await page.locator('[data-delete-consent]').check();await page.locator('.delete button').click();await expect(page.locator('.delete .status')).toContainText('Deleted.');expect((await request.get(receipt.path)).status()).toBe(404);
  const reclaim=await request.post('/api/snapshots',{headers:{...headers,'x-delete-token':randomBytes(32).toString('base64url')},data:json});expect(reclaim.status()).toBe(400);expect((await request.get(receipt.delete_path)).status()).toBe(404);
  expect(posts).toBe(1);expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
 }finally{if(receipt)await request.delete(receipt.delete_path,{headers:{authorization:'Bearer '+receipt.delete_token}});await rm(folder,{recursive:true,force:true});}
});
