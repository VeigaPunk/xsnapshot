import {test,expect} from '@playwright/test';
import {benchmarkFixture} from '../test-support/model-benchmark-fixture.mjs';

test('measured model speed distinguishes workloads and never uploads benchmark files',async({page,baseURL},testInfo)=>{
 const errors=[],outside=[],writes=[];
 page.on('pageerror',error=>errors.push(error.message));page.on('request',request=>{if(!request.url().startsWith(baseURL))outside.push(request.url());if(request.method()!=='GET')writes.push(request.url());});
 await page.goto('/view.html?demo=1&goal=models');
 const section=page.locator('.model-benchmark-inspector'),input=page.getByLabel('llama-bench JSON file'),phase=page.getByLabel('Benchmark test type'),run=page.getByLabel('Recorded model test'),result=section.locator('.model-benchmark-result'),download=page.getByRole('button',{name:'Download model benchmark report'}),clear=page.getByRole('button',{name:'Clear model benchmark'});
 await expect(download).toBeDisabled();const data=benchmarkFixture();data[1].model_type='Synthetic model <not executable>';
 await input.setInputFiles({name:'private-model-benchmark.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(data))});
 await expect(section.locator('.status')).toContainText('Imported 3 recorded tests');await expect(run.locator('option')).toHaveCount(3);await expect(result).toContainText('Prompt processing');
 await phase.selectOption('generation');await expect(run.locator('option')).toHaveCount(1);await expect(result).toContainText('Text generation');await expect(result).toContainText('75 tokens/s');await expect(result).toContainText('35.36');await expect(result).toContainText('Synthetic model <not executable>');expect(await result.locator('img,script').count()).toBe(0);
 await page.getByRole('tab',{name:'Gaming',exact:true}).click();await page.getByRole('tab',{name:'Local AI',exact:true}).click();await expect(phase).toHaveValue('generation');
 await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));const bounds=await section.boundingBox();await testInfo.attach('model-benchmark-bounds',{body:JSON.stringify(bounds),contentType:'application/json'});await page.screenshot({path:testInfo.outputPath('model-benchmark.png'),fullPage:true});
 const promise=page.waitForEvent('download');await download.click();const artifact=await promise;expect(artifact.suggestedFilename()).toBe('xsnapshot-model-benchmark.json');const stream=await artifact.createReadStream(),chunks=[];for await(const chunk of stream)chunks.push(chunk);const text=Buffer.concat(chunks).toString('utf8'),report=JSON.parse(text);expect(report.results).toHaveLength(3);expect(report.results[1].averageTokensPerSecond).toBe(75);expect(text).not.toContain('/private');expect(text).not.toContain('private-model-benchmark');expect(text).not.toContain('samples_ns');
 await phase.selectOption('combined');await expect(result).toContainText('not a standalone generation speed');
 await input.setInputFiles({name:'broken.json',mimeType:'application/json',buffer:Buffer.from('[{"n_gen":100,"n_gen":200}]')});await expect(input).toHaveAttribute('aria-invalid','true');await expect(result).toBeEmpty();await expect(download).toBeDisabled();
 await input.setInputFiles({name:'single-phase.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify([data[0]]))});await expect(download).toBeEnabled();await phase.selectOption('generation');await expect(run).toBeDisabled();await expect(result).toContainText('No recorded tests');await phase.selectOption('all');await expect(run).toBeEnabled();
 await clear.click();await expect(input).toBeFocused();await expect(result.locator('.tool-note')).toHaveCount(1);await expect(clear).toBeDisabled();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);expect(errors).toEqual([]);expect(outside).toEqual([]);expect(writes).toEqual([]);
});
