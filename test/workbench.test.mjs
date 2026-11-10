import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { createWorkbench } from '../public/assets/workbench.js';
const fixture=JSON.parse(readFileSync(new URL('../public/fixtures/sample-snapshot.json',import.meta.url)));
function setup(t,options={}) {
 const dom=new JSDOM('<main></main>',{url:'https://example.test/view.html?demo=1'}),saved=new Map(),copied=[];
 for(const [key,value] of Object.entries({document:dom.window.document,Node:dom.window.Node,location:dom.window.location,navigator:{clipboard:{writeText:async text=>copied.push(text)}},fetch:()=>{throw Error('Local tools must not fetch');}})){saved.set(key,Object.getOwnPropertyDescriptor(globalThis,key));Object.defineProperty(globalThis,key,{value,configurable:true,writable:true});}
 t.after(()=>{dom.window.close();for(const [key,value]of saved){if(value)Object.defineProperty(globalThis,key,value);else delete globalThis[key];}});
 const card=createWorkbench({data:fixture,mode:'sample',...options});document.querySelector('main').append(card);
 const tab=name=>card.querySelector(`[data-goal=${name}]`),panel=name=>document.getElementById(tab(name).getAttribute('aria-controls'));
 return {dom,card,tab,panel,copied};
}
test('native tabs have unique relationships and keyboard selection with retained form state',t=>{
 const {dom,card,tab,panel}=setup(t,{goal:'models'});assert.equal(tab('models').getAttribute('aria-selected'),'true');assert.equal(panel('gaming').hidden,true);
 const budget=panel('models').querySelector('input[type=number]');budget.value='3';budget.dispatchEvent(new dom.window.Event('input'));
 assert.match(panel('models').textContent,/Over the chosen memory budget/);
 tab('models').dispatchEvent(new dom.window.KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}));assert.equal(document.activeElement,tab('gaming'));assert.equal(panel('gaming').hidden,false);
 tab('models').click();assert.equal(budget.value,'3');assert.equal(panel('gaming').hidden,true);
 const ids=[...card.querySelectorAll('[id]')].map(x=>x.id);assert.equal(ids.length,new Set(ids).size);
});
test('model calculator changes precision and rejects an empty allowance',t=>{
 const {dom,panel}=setup(t,{goal:'models'});const inputs=panel('models').querySelectorAll('select');inputs[1].value='16';inputs[1].dispatchEvent(new dom.window.Event('input'));
 assert.match(panel('models').textContent,/Over the chosen memory budget/);
 const number=panel('models').querySelectorAll('input[type=number]');number[1].value='';number[1].dispatchEvent(new dom.window.Event('input'));assert.equal(number[1].getAttribute('aria-invalid'),'true');assert.match(panel('models').querySelector('.field-error:not([hidden])').textContent,/runtime reserve/);
});
test('gaming keeps publisher target separate from this rig and labels synthetic frames',t=>{
 const {dom,panel}=setup(t,{goal:'gaming'});const game=panel('gaming').querySelector('select');game.value='cp2077-high';game.dispatchEvent(new dom.window.Event('change'));
 assert.match(panel('gaming').textContent,/60 FPS on its reference configuration/);assert.match(panel('gaming').textContent,/not your FPS/);assert.match(panel('gaming').textContent,/FPS for this rig is not estimated/);
 panel('gaming').querySelector('button').click();assert.match(panel('gaming').querySelector('.benchmark-result').textContent,/Synthetic demonstration.*Average FPS60.0.*1% low FPS60.0/s);
});
test('new benchmark action supersedes an older pending file read',async t=>{
 const {dom,panel}=setup(t,{goal:'gaming'});const upload=panel('gaming').querySelector('input[type=file]');let resolve;
 Object.defineProperty(upload,'files',{value:[{size:1000,text:()=>new Promise(r=>resolve=r)}],configurable:true});upload.dispatchEvent(new dom.window.Event('change'));
 panel('gaming').querySelector('button').click();resolve('frametime_ms\n'+Array(100).fill(100).join('\n'));await Promise.resolve();await Promise.resolve();
 assert.match(panel('gaming').querySelector('.benchmark-result').textContent,/Synthetic demonstration/);assert.match(panel('gaming').querySelector('.benchmark-result').textContent,/Average FPS60.0/);
});
test('benchmark upload uses only supplied local frame times and reports malformed input',async t=>{
 const {dom,panel}=setup(t,{goal:'gaming'});const upload=panel('gaming').querySelector('input[type=file]');
 Object.defineProperty(upload,'files',{value:[{size:1000,text:async()=>'frametime_ms\n'+Array(100).fill(25).join('\n')}],configurable:true});upload.dispatchEvent(new dom.window.Event('change'));await Promise.resolve();await Promise.resolve();
 assert.match(panel('gaming').querySelector('.benchmark-result').textContent,/Imported run.*Average FPS40.0/s);
 Object.defineProperty(upload,'files',{value:[{size:100,text:async()=>'broken'}]});upload.dispatchEvent(new dom.window.Event('change'));await Promise.resolve();await Promise.resolve();assert.match(panel('gaming').querySelector('.benchmark-result').textContent,/header frametime_ms/);
});
test('rebuild copy is an inventory checklist, not a prompt or an automatic restore',async t=>{
 const {panel,copied}=setup(t,{goal:'rebuild'});panel('rebuild').querySelector('button').click();await Promise.resolve();
 assert.equal(copied.length,1);assert.match(copied[0],/REBUILD CHECKLIST/);assert.match(copied[0],/not an executable restore script/);assert.match(panel('rebuild').querySelector('.status').textContent,/Checklist copied/);
});
test('captured text is inert and only validated share IDs become raw links',t=>{
 const data=structuredClone(fixture);data.hardware.cpu.model='<img src=x onerror=alert(1)>';
 const {card}=setup(t,{data,mode:'shared',id:'../bad'});assert.equal(card.querySelector('img'),null);assert.match(card.textContent,/<img src=x/);assert.equal(card.querySelector('a[download]'),null);
});

test('model context controls recompute all six references and reject fractional concurrency',t=>{
 const {dom,panel}=setup(t,{goal:'models'}),models=panel('models');
 assert.equal(models.querySelectorAll('.model-row').length,6);
 const context=models.querySelector('select[id$="-context"]');context.value='32768';context.dispatchEvent(new dom.window.Event('input'));
 assert.match(models.querySelector('.calculation-result').textContent,/Calculated KV cache4.50 GiB/);
 const concurrency=models.querySelector('input[id$="-sequences"]');concurrency.value='1.5';concurrency.dispatchEvent(new dom.window.Event('input'));
 assert.match(models.querySelector('.field-error:not([hidden])').textContent,/whole number of concurrent/);assert.equal(models.querySelectorAll('.model-row').length,0);
});
test('PresentMon UI uses present-rate labels, keeps context live and clears stale results on failure',async t=>{
 const {dom,panel}=setup(t,{goal:'gaming'}),game=panel('gaming'),upload=game.querySelector('input[type=file]');
 Object.defineProperty(upload,'files',{value:[{size:3000,text:async()=>'Application,ProcessID,SwapChainAddress,MsBetweenPresents\n'+Array(100).fill('game,1,0xA,20').join('\n')}],configurable:true});
 upload.dispatchEvent(new dom.window.Event('change'));await Promise.resolve();await Promise.resolve();
 assert.match(game.querySelector('.benchmark-result').textContent,/Average present rate \(Hz\)50.0/);
 assert.match(game.querySelector('.benchmark-result').textContent,/not displayed FPS/);
 const label=game.querySelector('input[type=text]');label.value='<img src=x> synthetic context';label.dispatchEvent(new dom.window.Event('input'));
 assert.match(game.querySelector('.benchmark-result').textContent,/<img src=x> synthetic context/);assert.equal(game.querySelector('img'),null);
 Object.defineProperty(upload,'files',{value:[{size:10,text:async()=>'broken'}],configurable:true});
 upload.dispatchEvent(new dom.window.Event('change'));await Promise.resolve();await Promise.resolve();
 label.dispatchEvent(new dom.window.Event('input'));assert.doesNotMatch(game.querySelector('.benchmark-result').textContent,/50.0/);
});

test('comparison is local, shows version differences, supports reverse direction and filtering',async t=>{
 const {dom,panel}=setup(t,{goal:'compare'}),pane=panel('compare'),upload=pane.querySelector('input[type=file]');
 const before=structuredClone(fixture);before.packages.all=['git 1.0','removed 2.0'];before.hardware.memory.total_bytes=8*2**30;
 Object.defineProperty(upload,'files',{value:[{size:3000,text:async()=>JSON.stringify(before)}],configurable:true});
 upload.dispatchEvent(new dom.window.Event('change'));await Promise.resolve();await Promise.resolve();
 assert.match(pane.querySelector('.comparison-summary').textContent,/System fields changed1/);
 const search=pane.querySelector('input[type=search]');search.value='removed';search.dispatchEvent(new dom.window.Event('input'));
 assert.match(pane.querySelector('.comparison-results').textContent,/No longer in index/);
 const direction=pane.querySelector('select[id$="-compare-direction"]');direction.value='reverse';direction.dispatchEvent(new dom.window.Event('change'));
 assert.match(pane.querySelector('.comparison-results').textContent,/New in index/);
 pane.querySelector('button').click();assert.match(pane.querySelector('.comparison-summary').textContent,/Choose another snapshot/);assert.equal(search.disabled,true);
});
test('clearing comparison supersedes an older pending file read',async t=>{
 const {dom,panel}=setup(t,{goal:'compare'}),pane=panel('compare'),upload=pane.querySelector('input[type=file]');let resolve;
 Object.defineProperty(upload,'files',{value:[{size:3000,text:()=>new Promise(r=>resolve=r)}],configurable:true});
 upload.dispatchEvent(new dom.window.Event('change'));pane.querySelector('button').click();
 resolve(JSON.stringify(fixture));await Promise.resolve();await Promise.resolve();
 assert.match(pane.querySelector('.comparison-summary').textContent,/Choose another snapshot/);assert.equal(pane.querySelectorAll('.comparison-row').length,0);
});
test('comparison caps rendered rows, pages on demand and clears invalid replacement',async t=>{
 const {dom,panel}=setup(t,{goal:'compare'}),pane=panel('compare'),upload=pane.querySelector('input[type=file]');
 const before=structuredClone(fixture);before.packages.all=Array.from({length:80},(_,i)=>'synthetic-'+i+' 1');
 Object.defineProperty(upload,'files',{value:[{size:6000,text:async()=>JSON.stringify(before)}],configurable:true});
 upload.dispatchEvent(new dom.window.Event('change'));await Promise.resolve();await Promise.resolve();assert.equal(pane.querySelectorAll('.comparison-row').length,50);
 pane.querySelector('.comparison-results button').click();assert.ok(pane.querySelectorAll('.comparison-row').length>50);
 Object.defineProperty(upload,'files',{value:[{size:10,text:async()=>'broken'}],configurable:true});
 upload.dispatchEvent(new dom.window.Event('change'));await Promise.resolve();await Promise.resolve();
 assert.ok(pane.querySelector('.comparison-summary').textContent.trim().length>0);assert.doesNotMatch(pane.querySelector('.comparison-summary').textContent,/invalid_json|schema_mismatch|invalid_snapshot/);assert.equal(pane.querySelectorAll('.comparison-row').length,0);
});

test('model invalid fields have specific accessible errors and recover without stealing focus',t=>{
 const {dom,panel}=setup(t,{goal:'models'}),models=panel('models'),budget=models.querySelector('input[id$="-budget"]');
 budget.focus();budget.value='0';budget.dispatchEvent(new dom.window.Event('input'));
 assert.equal(document.activeElement,budget);assert.equal(budget.getAttribute('aria-invalid'),'true');
 const error=document.getElementById(budget.getAttribute('aria-describedby'));assert.equal(error.hidden,false);assert.match(error.textContent,/above 0/);
 budget.value='';budget.dispatchEvent(new dom.window.Event('input'));assert.equal(budget.getAttribute('aria-invalid'),'false');assert.equal(budget.hasAttribute('aria-describedby'),false);assert.equal(error.hidden,true);
 assert.match(models.querySelector('.calculation-result').textContent,/Memory budget needed/);
 budget.value='7.812345';budget.dispatchEvent(new dom.window.Event('input'));assert.equal(budget.getAttribute('aria-invalid'),'false');assert.equal(budget.step,'any');
});
test('comparison pagination moves focus to new content and clear returns to file control',async t=>{
 const {dom,panel}=setup(t,{goal:'compare'}),pane=panel('compare'),upload=pane.querySelector('input[type=file]'),before=structuredClone(fixture);before.packages.all=Array.from({length:120},(_,i)=>'synthetic-'+i+' 1');
 Object.defineProperty(upload,'files',{value:[{size:7000,text:async()=>JSON.stringify(before)}],configurable:true});upload.dispatchEvent(new dom.window.Event('change'));await Promise.resolve();await Promise.resolve();
 const more=pane.querySelector('.comparison-results button');more.focus();more.click();
 assert.equal(document.activeElement,pane.querySelectorAll('.comparison-row')[50]);assert.match(pane.querySelector('.comparison-count').textContent,/Showing 100/);
 const clear=pane.querySelector('button');clear.focus();clear.click();assert.equal(document.activeElement,upload);assert.equal(pane.querySelector('.comparison-count').textContent,'');
});

async function supplyRun(dom,pane,text) {
 const upload=pane.querySelector('input[type=file]');
 Object.defineProperty(upload,'files',{value:[{size:text.length,text:async()=>text}],configurable:true});
 upload.dispatchEvent(new dom.window.Event('change'));await Promise.resolve();await Promise.resolve();
}
function benchmarkControls(pane) {
 const button=text=>[...pane.querySelectorAll('button')].find(el=>el.textContent===text);
 return {keep:button('Use current run as baseline'),clear:button('Clear benchmark runs'),download:button('Download benchmark comparison'),label:pane.querySelector('input[type=text]'),match:pane.querySelector('input[type=checkbox]'),result:pane.querySelector('.benchmark-comparison')};
}
const measuredCSV=ms=>'frametime_ms\n'+Array(100).fill(ms).join('\n');
test('baseline comparison requires named measured runs and resets confirmation on edits',async t=>{
 const {dom,panel}=setup(t,{goal:'gaming'}),pane=panel('gaming'),c=benchmarkControls(pane);
 pane.querySelector('button').click();c.label.value='example';c.label.dispatchEvent(new dom.window.Event('input'));assert.equal(c.keep.disabled,true);
 await supplyRun(dom,pane,measuredCSV(25));c.keep.click();assert.equal(c.label.value,'');assert.equal(document.activeElement,pane.querySelector('input[type=file]'));
 await supplyRun(dom,pane,measuredCSV(20));assert.match(c.result.textContent,/Enter the game/);assert.equal(c.match.disabled,true);
 c.label.value='same route after change';c.label.dispatchEvent(new dom.window.Event('input'));assert.equal(c.match.disabled,false);assert.equal(c.download.disabled,true);
 c.match.checked=true;c.match.dispatchEvent(new dom.window.Event('change'));assert.match(c.result.textContent,/Observed differences/);assert.match(c.result.textContent,/\+10.0 \(\+25.0%\)/);assert.equal(c.download.disabled,false);
 c.label.value+=' changed context';c.label.dispatchEvent(new dom.window.Event('input'));assert.equal(c.match.checked,false);assert.equal(c.download.disabled,true);
});
test('baseline persists after an invalid next file and rejects a different metric',async t=>{
 const {dom,panel}=setup(t,{goal:'gaming'}),pane=panel('gaming'),c=benchmarkControls(pane);
 c.label.value='baseline';await supplyRun(dom,pane,measuredCSV(25));c.keep.click();
 await supplyRun(dom,pane,'broken');assert.match(pane.textContent,/Baseline: baseline/);assert.equal(c.download.disabled,true);
 await supplyRun(dom,pane,'Application,ProcessID,SwapChainAddress,MsBetweenPresents\n'+Array(100).fill('game,1,0xA,20').join('\n'));
 c.label.value='second run';c.label.dispatchEvent(new dom.window.Event('input'));assert.match(c.result.textContent,/Different measurements/);assert.equal(c.match.disabled,true);
 c.clear.click();assert.match(pane.textContent,/No baseline kept/);assert.equal(c.label.value,'');
});
test('clear cancels a pending benchmark import even after context changes',async t=>{
 const {dom,panel}=setup(t,{goal:'gaming'}),pane=panel('gaming'),c=benchmarkControls(pane),upload=pane.querySelector('input[type=file]');let resolve;
 Object.defineProperty(upload,'files',{value:[{size:1000,text:()=>new Promise(r=>resolve=r)}],configurable:true});upload.dispatchEvent(new dom.window.Event('change'));
 c.label.value='new context';c.label.dispatchEvent(new dom.window.Event('input'));assert.equal(c.clear.disabled,false);c.clear.click();
 resolve(measuredCSV(25));await Promise.resolve();await Promise.resolve();assert.equal(pane.querySelector('.benchmark-result').textContent,'');assert.equal(c.keep.disabled,true);assert.equal(document.activeElement,upload);
});
test('benchmark comparison confirmation does not survive replacement or a synthetic sample',async t=>{
 const {dom,panel}=setup(t,{goal:'gaming'}),pane=panel('gaming'),c=benchmarkControls(pane);
 c.label.value='baseline';await supplyRun(dom,pane,measuredCSV(25));c.keep.click();
 c.label.value='second';await supplyRun(dom,pane,measuredCSV(20));c.match.checked=true;c.match.dispatchEvent(new dom.window.Event('change'));assert.equal(c.download.disabled,false);
 await supplyRun(dom,pane,measuredCSV(22));assert.equal(c.match.checked,false);assert.equal(c.download.disabled,true);
 pane.querySelector('button').click();assert.match(c.result.textContent,/Synthetic demonstration data/);assert.equal(c.match.disabled,true);
});
