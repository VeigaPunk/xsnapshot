import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { createInventoryTable, printInventories } from '../public/assets/inventory.js';
function setup(t,rows=Array.from({length:325},(_,i)=>['row-'+String(i).padStart(3,'0'),String(i),'value '+i])) {
 const dom=new JSDOM('<main></main>'),saved=new Map();
 for(const [key,value]of Object.entries({document:dom.window.document,Node:dom.window.Node,fetch:()=>{throw Error('Unexpected network');}})){saved.set(key,Object.getOwnPropertyDescriptor(globalThis,key));Object.defineProperty(globalThis,key,{value,writable:true,configurable:true});}
 t.after(()=>{dom.window.close();for(const [key,descriptor]of saved){if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];}});
 const table=createInventoryTable({headers:['Path','Bytes','Detail'],rows,caption:'Test inventory',filterLabel:'Filter entries'});document.querySelector('main').append(table);
 const input=table.querySelector('input'),button=label=>[...table.querySelectorAll('button')].find(item=>item.textContent===label);
 const search=text=>{input.value=text;input.dispatchEvent(new dom.window.Event('input'));};
 return {dom,table,input,button,search,rows};
}
test('inventory starts with bounded rows, caption and persistent status',t=>{
 const {table}=setup(t);assert.equal(table.querySelectorAll('.inventory-row').length,50);
 assert.equal(table.querySelector('caption').textContent,'Test inventory');
 assert.match(table.querySelector('[role=status]').textContent,/Rows 1–50 of 325. Page 1 of 7/);
 const input=table.querySelector('input');assert.equal(input.labels[0].textContent,'Filter entries');assert.equal(document.getElementById(input.getAttribute('aria-controls')),table.querySelector('table'));
});
test('every mobile cell has an inert label and explicit column and row relationships',t=>{
 const {table}=setup(t,[['<img src=x onerror=alert(1)>','123','long/path']]);
 assert.equal(table.querySelector('img'),null);
 const row=table.querySelector('.inventory-row'),header=row.querySelector('th');
 assert.equal(header.scope,'row');assert.equal(header.getAttribute('role'),'rowheader');
 for(const cell of row.children){
  const ids=cell.getAttribute('headers').split(' ');for(const id of ids)assert.ok(document.getElementById(id));
  if(cell.tagName==='TD')assert.equal(ids[1],header.id);
  assert.equal(cell.querySelector('.inventory-cell-label').getAttribute('aria-hidden'),'true');
 }
 assert.equal(header.querySelector('.inventory-cell-value').textContent,'<img src=x onerror=alert(1)>');
});
test('pagination reaches rows beyond the old 300 limit without retaining earlier pages',t=>{
 const {table,button}=setup(t);button('Last page').click();
 assert.equal(table.querySelectorAll('.inventory-row').length,25);assert.match(table.querySelector('tbody').textContent,/row-324/);
 assert.equal(button('Next page').disabled,true);assert.equal(document.activeElement,table.querySelector('.inventory-row'));
 button('Previous page').click();assert.equal(table.querySelectorAll('.inventory-row').length,50);assert.match(table.querySelector('[role=status]').textContent,/Rows 251–300/);
 button('First page').click();assert.equal(button('First page').disabled,true);assert.match(table.querySelector('tbody').textContent,/row-000/);
});
test('filtering searches all rows and fields, resets pagination and retains input focus',t=>{
 const {table,input,button,search}=setup(t);button('Last page').click();input.focus();search('value 324');
 assert.equal(document.activeElement,input);assert.equal(table.querySelectorAll('.inventory-row').length,1);assert.match(table.querySelector('[role=status]').textContent,/1 matching \(325 total\)/);
 assert.equal(table.querySelector('.inventory-pages').hidden,true);
 search('absent');assert.equal(table.querySelectorAll('.inventory-row').length,0);assert.match(table.textContent,/No matching rows/);
 search('');assert.equal(table.querySelectorAll('.inventory-row').length,50);assert.equal(table.querySelector('.inventory-pages').hidden,false);
});
test('multiple tables have unique IDs and zero input mutation',t=>{
 const {rows}=setup(t),original=JSON.stringify(rows);
 const other=createInventoryTable({headers:['Path','Bytes','Detail'],rows,caption:'Second inventory'});document.querySelector('main').append(other);
 const ids=[...document.querySelectorAll('[id]')].map(n=>n.id);assert.equal(ids.length,new Set(ids).size);assert.equal(JSON.stringify(rows),original);
 assert.equal(other.querySelector('input'),null);assert.equal(other.querySelectorAll('.inventory-row').length,50);
});
test('an empty inventory reports its state without fabricated rows or pagination',t=>{
 const {table}=setup(t,[]);assert.equal(table.querySelectorAll('.inventory-row').length,0);assert.equal(table.querySelector('.inventory-pages').hidden,true);
 assert.match(table.querySelector('[role=status]').textContent,/No matching rows \(0 total\)/);
});

test('print flattening includes every row and restores the query, page and row focus',t=>{
 const {table,input,button,search}=setup(t);
 search('value');button('Next page').click();
 const beforeStatus=table.querySelector('[role=status]').textContent,rows=table.querySelectorAll('.inventory-row');
 rows[7].focus();
 assert.equal(document.activeElement,rows[7]);
 const restore=printInventories(document.querySelector('main'));
 assert.equal(table.querySelectorAll('.inventory-row').length,325,'all rows printed');
 assert.match(table.querySelector('[role=status]').textContent,/325 recorded rows/);
 assert.ok([...table.querySelectorAll('.inventory-row')].every(row=>!row.hasAttribute('tabindex')));
 assert.equal(document.activeElement,document.body,'the flattened focused row is replaced');
 restore();
 assert.equal(table.querySelectorAll('.inventory-row').length,50, 'restore second page row count');
 assert.equal(table.querySelector('[role=status]').textContent,beforeStatus);
 assert.equal(input.value,'value');
 assert.equal(document.activeElement,table.querySelectorAll('.inventory-row')[7],'recreate and focus the same table row');
});
