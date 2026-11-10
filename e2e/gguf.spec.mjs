import { test, expect } from '@playwright/test';
import { makeGGUF } from '../test-support/gguf-fixture.mjs';

test('local GGUF inspection, replacement and report stay local at every viewport',async({page,baseURL},testInfo)=>{
 const errors=[],outside=[],writes=[];
 page.on('pageerror',error=>errors.push(error.message));
 page.on('request',request=>{if(!request.url().startsWith(baseURL))outside.push(request.url());if(request.method()!=='GET')writes.push(request.url());});
 await page.goto('/view.html?demo=1&goal=models');
 const panel=page.locator('.gguf-inspector'),input=page.getByLabel('Local GGUF model file'),download=page.getByRole('button',{name:'Download model inspection'}),clear=page.getByRole('button',{name:'Clear model file'});
 await expect(download).toBeDisabled();await expect(clear).toBeDisabled();
 const buffer=makeGGUF([['general.architecture',8,'qwen3'],['general.name',8,'Synthetic Qwen-shaped metadata <not executable>'],['qwen3.context_length',4,32768],['qwen3.block_count',4,36],['general.file_type',4,15],['split.count',2,2],['split.no',2,0],['tokenizer.chat_template',8,'do-not-export-this-template']]);
 await input.setInputFiles({name:'private-model-name.gguf',mimeType:'application/octet-stream',buffer});
 await expect(panel.locator('.status')).toHaveText('Metadata inspected. The model was not run or verified.');
 await expect(panel.locator('.gguf-result')).toContainText('32,768 tokens');await expect(panel.locator('.gguf-result')).toContainText('Mostly Q4_K_M (code 15)');await expect(panel.locator('.gguf-result')).toContainText('one shard');
 expect(await panel.locator('script,img').count()).toBe(0);
 await page.getByRole('tab',{name:'Gaming',exact:true}).click();await page.getByRole('tab',{name:'Local AI',exact:true}).click();await expect(download).toBeEnabled();
 await panel.scrollIntoViewIfNeeded();
 const bounds=await panel.boundingBox();expect(bounds.width).toBeGreaterThan(240);await testInfo.attach('gguf-bounds',{body:JSON.stringify(bounds),contentType:'application/json'});
 await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));await page.screenshot({path:testInfo.outputPath('gguf-inspection.png'),fullPage:true});
 const event=page.waitForEvent('download');await download.click();const artifact=await event;expect(artifact.suggestedFilename()).toBe('xsnapshot-model-inspection.json');
 const stream=await artifact.createReadStream(),chunks=[];for await(const chunk of stream)chunks.push(chunk);
 const text=Buffer.concat(chunks).toString('utf8'),report=JSON.parse(text);expect(report.architecture).toBe('qwen3');expect(text).not.toContain('private-model-name');expect(text).not.toContain('do-not-export-this-template');expect(report.limits.join(' ')).toContain('not RAM or VRAM');
 await input.setInputFiles({name:'broken.gguf',mimeType:'application/octet-stream',buffer:Buffer.alloc(24)});
 await expect(panel.locator('.status')).toContainText('not a GGUF');await expect(panel.locator('.gguf-result')).toBeEmpty();await expect(download).toBeDisabled();await expect(input).toHaveAttribute('aria-invalid','true');
 await input.setInputFiles({name:'retry.gguf',mimeType:'application/octet-stream',buffer:makeGGUF()});await expect(download).toBeEnabled();await expect(input).not.toHaveAttribute('aria-invalid','true');
 await clear.click();await expect(input).toBeFocused();await expect(panel.locator('.gguf-result .tool-note')).toHaveCount(1);await expect(clear).toBeDisabled();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
 expect(errors).toEqual([]);expect(outside).toEqual([]);expect(writes).toEqual([]);
});
