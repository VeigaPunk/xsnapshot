/** Accessible local inventory rendering. No network, storage, or HTML interpretation. */
const PAGE_SIZE=50;
const tablePrint = new WeakMap();
/** Expand a record's inventories for paper and restore its interactive view. */
export function printInventories(root, printing=true) {
 if(!printing)return;
 for(const shell of root.querySelectorAll('.inventory'))tablePrint.get(shell)?.();
 return ()=>{for(const shell of root.querySelectorAll('.inventory'))tablePrint.get(shell)?.(false);};
}
let sequence=0;
export function createInventoryTable({headers,rows,caption,filterLabel}={}) {
 const key='inventory-'+(++sequence);
 const shell=node('div',{class:'inventory'});
 const tbody=node('tbody',{role:'rowgroup'});
 // Short numeric columns are styled narrow (presentation only).
 const NUMERIC_COLUMNS=/^(Bytes|Files|Redactions|Exit|stdout|stderr)$/;
 const table=node('table',{class:'inventory-table',role:'table','aria-describedby':key+'-count'},[
  node('caption',{class:'inventory-caption'},[caption]),
  node('thead',{role:'rowgroup'},[node('tr',{role:'row'},headers.map((header,index)=>node('th',{id:key+'-column-'+index,scope:'col',role:'columnheader',class:NUMERIC_COLUMNS.test(header)?'inventory-num':null},[header])))]),tbody,
 ]);
 const count=node('p',{id:key+'-count',class:'inventory-count',role:'status','aria-live':'polite','aria-atomic':'true'});
 const input=filterLabel?node('input',{id:key+'-filter',type:'search',class:'filter',placeholder:'Search any recorded field','aria-controls':key+'-table'}):null;
 table.id=key+'-table';
 const buttons=[['First page',0],['Previous page',-1],['Next page',1],['Last page',Infinity]].map(([label,step])=>{
  const button=node('button',{type:'button',class:'ghost'},[label]);return {button,step};
 });
 const controls=node('nav',{class:'inventory-pages','aria-label':caption+' pages'},buttons.map(item=>item.button));
 let page=0,matched=rows;
 const draw=()=>{
  const query=input?.value.trim().toLowerCase()||'';
  matched=query?rows.filter(row=>row.some(cell=>String(cell??'').toLowerCase().includes(query))):rows;
  const pages=Math.max(1,Math.ceil(matched.length/PAGE_SIZE));page=Math.min(page,pages-1);
  const start=page*PAGE_SIZE,visible=matched.slice(start,start+PAGE_SIZE);
  tbody.replaceChildren(...visible.map((row,index)=>node('tr',{class:'inventory-row',role:'row',tabindex:'-1'},row.map((cell,column)=>node(column===0?'th':'td',{id:column===0?key+'-row-'+(start+index):null,scope:column===0?'row':null,role:column===0?'rowheader':'cell',headers:key+'-column-'+column+(column===0?'':' '+key+'-row-'+(start+index))},[
   node('span',{class:'inventory-cell-label','aria-hidden':'true'},[headers[column]]),node('span',{class:'inventory-cell-value'},[cell]),
  ])))));
  if(!matched.length)tbody.append(node('tr',{role:'row'},[node('td',{colspan:headers.length,role:'cell',class:'inventory-empty'},['No matching rows. Try a different search.'])]));
  count.textContent=matched.length?'Rows '+(start+1)+'–'+(start+visible.length)+' of '+matched.length+(query?' matching ('+rows.length+' total)':'')+'. Page '+(page+1)+' of '+pages+'.':'No matching rows ('+rows.length+' total).';
  controls.hidden=pages<=1;
  buttons[0].button.disabled=buttons[1].button.disabled=page===0;
  buttons[2].button.disabled=buttons[3].button.disabled=page===pages-1;
 };
 for(const {button,step}of buttons)button.addEventListener('click',()=>{
  if(button.disabled)return;
  page=step===Infinity?Math.ceil(matched.length/PAGE_SIZE)-1:step===0?0:page+step;draw();tbody.querySelector('.inventory-row')?.focus();
 });
 input?.addEventListener('input',()=>{page=0;draw();});
 if(input)shell.append(node('label',{class:'inventory-filter-label',for:input.id},[filterLabel]),input);
 shell.append(count,node('div',{class:'table-wrap inventory-wrap'},[table]),controls);draw();
 tablePrint.set(shell,(printing=true)=>{
  if(printing){
   tablePrint.get(shell).previous={query:input?.value||'',page};
   if(input)input.value='';
   matched=rows;
   count.textContent=rows.length?`${rows.length} recorded ${rows.length===1?'row':'rows'}.`:'No matching rows (0 total).';
   tbody.replaceChildren(...rows.map(row=>node('tr',{class:'inventory-row',role:'row'},row.map((cell,column)=>node(column===0?'th':'td',{role:column===0?'rowheader':'cell'},[node('span',{class:'inventory-cell-label','aria-hidden':'true'},[headers[column]]),node('span',{class:'inventory-cell-value'},[cell])])))));
  }else{
   const previous=tablePrint.get(shell).previous;
   if(previous){if(input)input.value=previous.query;page=previous.page;}
   draw();
  }
 });
 return shell;
}
function node(tag,attributes={},children=[]) {
 const element=document.createElement(tag);
 for(const [key,value]of Object.entries(attributes))if(value!==null&&value!==undefined)element.setAttribute(key,String(value));
 for(const child of children)element.append(child instanceof Node?child:document.createTextNode(String(child??'—')));
 return element;
}
