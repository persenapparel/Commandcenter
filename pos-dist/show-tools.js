/* Persen POS show tools (Dec 10): five helpers for selling at shows and pop-ups.
   1. Hold sale: park the current cart and resume it later (kept on this device only).
   2. Scan-to-pay QR: Venmo QR with the amount filled in; Apple Pay QR opens Messages to the number.
   3. Show goal: today's sales, number of sales and best seller, with a goal bar.
   4. End-of-show cash count: count bills and coins, see over / short against the register.
   5. No-internet guard: a clear banner, and Hand to Customer waits until the connection is back.
   Nothing here records a sale, takes a payment or changes the database. Prices and stock are still
   checked by the server at checkout, and Venmo / Apple Pay still need the owner's badge + PIN. */
(function(root,factory){const api=factory(root);if(typeof module==='object'&&module.exports)module.exports=api;if(root)root.PersenPOSShowTools=api;})(typeof window!=='undefined'?window:globalThis,function(root){
'use strict';
const MAX_HELD=10;
const money=c=>'$'+(Number(c||0)/100).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
function dayKey(value){const d=new Date(value);if(!Number.isFinite(d.getTime()))return '';return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')}

/* ---------- pure helpers (unit tested) ---------- */
function venmoLink(handle,cents,note){
 const user=String(handle||'').replace(/^@/,'');
 if(!/^[A-Za-z0-9_-]{1,40}$/.test(user))return '';
 if(!Number.isSafeInteger(cents)||cents<=0)return '';
 return 'https://venmo.com/'+user+'?txn=pay&amount='+(cents/100).toFixed(2)+'&note='+encodeURIComponent(String(note||'Persen Apparel').slice(0,80));
}
function messagesLink(phone){
 const digits=String(phone||'').replace(/\D/g,'');
 const ten=digits.length===11&&digits[0]==='1'?digits.slice(1):digits;
 return /^\d{10}$/.test(ten)?'sms:+1'+ten:'';
}
function cartTotal(items){return (Array.isArray(items)?items:[]).reduce((t,x)=>t+(Number(x?.qty)||0)*(Number(x?.unit_cents)||0),0)}
function cartCount(items){return (Array.isArray(items)?items:[]).reduce((t,x)=>t+(Number(x?.qty)||0),0)}
function cleanHeld(list){
 return (Array.isArray(list)?list:[]).filter(h=>h&&typeof h.id==='string'&&Array.isArray(h.items)&&h.items.length&&Number.isFinite(Date.parse(h.at))).slice(0,MAX_HELD);
}
function readHeld(storage,key){try{return cleanHeld(JSON.parse(storage.getItem(key)||'[]'))}catch{return []}}
function writeHeld(storage,key,list){const clean=cleanHeld(list);if(clean.length)storage.setItem(key,JSON.stringify(clean));else storage.removeItem(key);return clean}
function addHeld(list,items,now,label){
 const held=cleanHeld(list);
 if(held.length>=MAX_HELD)throw Error('You already have '+MAX_HELD+' held sales. Resume or delete one first.');
 if(!Array.isArray(items)||!items.length)throw Error('The cart is empty.');
 const at=new Date(now||Date.now()).toISOString();
 return [{id:'H'+Date.parse(at).toString(36)+Math.random().toString(36).slice(2,6),at,label:String(label||'').slice(0,40),items}].concat(held);
}
function tally(sales,now,goalCents){
 const today=dayKey(now||Date.now());
 const rows=(Array.isArray(sales)?sales:[]).filter(s=>dayKey(s.created_at)===today);
 const items=new Map();let cents=0,units=0;
 for(const s of rows){
  cents+=Number(s.total_cents)||0;
  for(const i of Array.isArray(s.items)?s.items:[]){const q=Number(i.qty)||0;if(q<=0)continue;units+=q;const name=String(i.name||'Item');items.set(name,(items.get(name)||0)+q)}
 }
 const top=[...items.entries()].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0]))[0]||null;
 const goal=Number.isSafeInteger(goalCents)&&goalCents>0?goalCents:0;
 return {day:today,count:rows.length,cents,units,top:top?{name:top[0],qty:top[1]}:null,goal,progress:goal?Math.min(1,cents/goal):0};
}
function parseGoal(text){
 const clean=String(text??'').replace(/[$,\s]/g,'');
 if(clean==='')return 0;
 if(!/^\d{1,6}(\.\d{1,2})?$/.test(clean))return null;
 return Math.round(Number(clean)*100);
}
function countCents(denoms,counts){
 let total=0;
 for(const d of denoms||[]){const n=Number(counts?.[d.value]);if(!Number.isInteger(n)||n<0||n>9999)continue;total+=n*d.value}
 return total;
}
function overShort(counted,expected){
 const diff=counted-expected;
 return {diff,text:diff===0?'Drawer matches the register':diff>0?'Over by '+money(diff):'Short by '+money(-diff),state:diff===0?'match':diff>0?'over':'short'};
}
function qrMatrix(text){
 const QR=root&&root.qrcode;
 if(typeof QR!=='function'||!text)return null;
 const q=QR(0,'M');q.addData(text);q.make();
 const n=q.getModuleCount(),rows=[];
 for(let r=0;r<n;r++){const row=[];for(let c=0;c<n;c++)row.push(q.isDark(r,c));rows.push(row)}
 return rows;
}

/* ---------- screen (browser only) ---------- */
let offline=false,failures=0,api=null;
const state={qrKey:''};
function isOffline(){return offline}
function el(tag,attrs,text){const e=document.createElement(tag);for(const [k,v] of Object.entries(attrs||{})){if(k==='class')e.className=v;else e.setAttribute(k,v)}if(text!=null)e.textContent=text;return e}
const storage=()=>{try{return root.localStorage}catch{return null}};
const heldKey=()=>'persen-pos-held-v1:'+(api?.getRegisterId?.()||'register');
const goalKey='persen-pos-show-goal-v1';
function readGoal(){try{const g=JSON.parse(storage()?.getItem(goalKey)||'null');return g&&g.day===dayKey(Date.now())&&Number.isSafeInteger(g.cents)?g.cents:0}catch{return 0}}
function say(text){if(api?.showNotice)api.showNotice(text)}

function svgFor(text){
 const m=qrMatrix(text);if(!m)return null;
 const ns='http://www.w3.org/2000/svg',n=m.length,pad=2,svg=document.createElementNS(ns,'svg');
 svg.setAttribute('viewBox','0 0 '+(n+pad*2)+' '+(n+pad*2));svg.setAttribute('class','show-qr-svg');svg.setAttribute('role','img');
 const bg=document.createElementNS(ns,'rect');bg.setAttribute('width',n+pad*2);bg.setAttribute('height',n+pad*2);bg.setAttribute('fill','#fff');svg.append(bg);
 let d='';for(let r=0;r<n;r++)for(let c=0;c<n;c++)if(m[r][c])d+='M'+(c+pad)+' '+(r+pad)+'h1v1h-1z';
 const path=document.createElementNS(ns,'path');path.setAttribute('d',d);path.setAttribute('fill','#111');svg.append(path);
 return svg;
}
const PAY={venmo_info:{handle:'@persenapparel',title:'Scan to pay with Venmo',hint:'Opens Venmo with the amount filled in.'},apple_cash_info:{handle:'(631) 644-0633',title:'Scan to send with Apple Pay',hint:'Opens Messages to our number. Tap the Apple Cash button and send the amount.'}};
function renderPayQr(method,cents){
 const handle=document.getElementById('external-pay-to-handle');if(!handle)return;
 let box=document.getElementById('show-pay-qr');
 if(!box){box=el('div',{id:'show-pay-qr',class:'show-pay-qr'});handle.insertAdjacentElement('afterend',box)}
 const cfg=PAY[method],link=method==='venmo_info'?venmoLink(cfg.handle,cents,'Persen Apparel'):method==='apple_cash_info'?messagesLink(cfg.handle):'';
 const key=method+':'+cents;if(state.qrKey===key&&box.childNodes.length)return;state.qrKey=key;
 box.replaceChildren();
 const svg=link?svgFor(link):null;
 if(!svg){box.hidden=true;return}
 svg.setAttribute('aria-label',cfg.title);
 box.hidden=false;box.append(svg,el('strong',null,cfg.title+' · '+money(cents)),el('small',null,cfg.hint));
}

function dialog(id,title){
 let d=document.getElementById(id);
 if(!d){d=el('dialog',{id,class:'show-dialog','aria-labelledby':id+'-title'});document.body.append(d)}
 d.replaceChildren();
 const head=el('div',{class:'show-dialog-head'});head.append(el('h2',{id:id+'-title'},title));
 const close=el('button',{type:'button',class:'show-dialog-close','aria-label':'Close'},'✕');close.onclick=()=>closeDialog(d);head.append(close);
 d.append(head);
 if(typeof d.showModal==='function'&&!d.open)d.showModal();else d.setAttribute('open','');
 return d;
}
function closeDialog(d){if(typeof d.close==='function'&&d.open)d.close();else d.removeAttribute('open')}

function holdSale(){
 const s=storage();if(!s)return say('Hold sale needs browser storage on this device.');
 try{
  const list=readHeld(s,heldKey());
  if(list.length>=MAX_HELD)throw Error('You already have '+MAX_HELD+' held sales. Resume or delete one first.');
  const label=(root.prompt?root.prompt('Name for this held sale (optional), e.g. "Jen, red hoodie"','')??null:'');
  if(label===null)return;
  const items=api.holdCart();
  writeHeld(s,heldKey(),addHeld(list,items,Date.now(),label));
  say('Sale held ('+cartCount(items)+(cartCount(items)===1?' item, ':' items, ')+money(cartTotal(items))+'). Tap Held sales to resume it.');
 }catch(e){say(e.message)}
 refreshHeldButtons();
}
function openHeld(){
 const s=storage(),list=s?readHeld(s,heldKey()):[];
 const d=dialog('show-held-dialog','Held sales');
 if(!list.length){d.append(el('p',{class:'hint'},'No held sales on this register.'));return}
 const ul=el('ul',{class:'show-held-list'});
 for(const h of list){
  const li=el('li');const info=el('div');
  info.append(el('strong',null,(h.label?h.label+' · ':'')+cartCount(h.items)+(cartCount(h.items)===1?' item · ':' items · ')+money(cartTotal(h.items))));
  info.append(el('small',null,'Held at '+new Date(h.at).toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit'})+' · '+h.items.map(i=>i.name+(i.size?' '+i.size:'')).join(', ').slice(0,120)));
  const resume=el('button',{type:'button',class:'primary'},'Resume');
  resume.onclick=()=>{try{const r=api.restoreCart(h.items);writeHeld(s,heldKey(),readHeld(s,heldKey()).filter(x=>x.id!==h.id));closeDialog(d);refreshHeldButtons();
   say('Held sale resumed.'+(r.skipped?' '+r.skipped+' item(s) sold out or changed; check the cart.':''));
   if(document.getElementById('employee-home')&&!document.getElementById('employee-home').hidden)document.getElementById('employee-home-sales')?.click();
  }catch(e){say(e.message);d.querySelector('.show-held-error')?.remove();d.append(el('p',{class:'show-held-error',role:'alert'},e.message))}};
  const del=el('button',{type:'button'},'Delete');
  del.onclick=()=>{if(root.confirm&&!root.confirm('Delete this held sale?'))return;writeHeld(s,heldKey(),readHeld(s,heldKey()).filter(x=>x.id!==h.id));li.remove();refreshHeldButtons();if(!ul.children.length)closeDialog(d)};
  const btns=el('div',{class:'show-held-actions'});btns.append(resume,del);li.append(info,btns);ul.append(li);
 }
 d.append(ul);
}
function refreshHeldButtons(){
 const s=storage(),n=s?readHeld(s,heldKey()).length:0;
 for(const id of ['show-held-open','show-home-held']){const b=document.getElementById(id);if(!b)continue;b.hidden=id==='show-held-open'&&n===0;const label=b.querySelector('strong')||b;label.textContent='Held sales ('+n+')'}
 const hold=document.getElementById('show-hold-sale');if(hold)hold.disabled=!(api?.cartSize?.()>0&&api?.canStartSale?.());
}

function openCashCount(){
 const CASH=root.PersenPOSCash;if(!CASH)return say('Cash tools are still loading.');
 const d=dialog('show-cash-dialog','End-of-show cash count');
 const exp=api.drawerExpected?.()||{configured:false,cents:0};
 d.append(el('p',{class:'hint'},'Count what is in the drawer. This only compares; it does not change the register.'));
 const grid=el('div',{class:'show-cash-grid'}),counts={};
 const result=el('div',{class:'show-cash-result',role:'status'});
 const update=()=>{
  const counted=countCents(CASH.DENOMS,counts);
  result.replaceChildren(el('div',null,'Counted: '+money(counted)));
  if(exp.configured){const o=overShort(counted,exp.cents);result.append(el('div',null,'Register expects: '+money(exp.cents)),el('strong',{class:'show-cash-'+o.state},o.text))}
  else result.append(el('small',null,'Starting cash was never set on this register, so there is nothing to compare against.'));
 };
 for(const den of CASH.DENOMS){
  const label=el('label',null,den.label);const input=el('input',{type:'number',min:'0',max:'9999',step:'1',inputmode:'numeric','aria-label':den.label+' count'});input.value='';
  input.addEventListener('input',()=>{counts[den.value]=input.value===''?0:Number(input.value);update()});
  label.append(input);grid.append(label);
 }
 d.append(grid,result);update();
 const done=el('button',{type:'button',class:'primary'},'Done');done.onclick=()=>closeDialog(d);d.append(done);
}

function setGoal(){
 const current=readGoal();
 const text=root.prompt?root.prompt('Sales goal for today in dollars (leave empty for no goal)',current?String(current/100):''):null;
 if(text===null)return;
 const cents=parseGoal(text);if(cents===null)return say('Enter a dollar amount like 500.');
 try{storage()?.setItem(goalKey,JSON.stringify({day:dayKey(Date.now()),cents}))}catch{}
 refreshTally();
}
function refreshTally(){
 if(!api?.recentSales)return;
 const t=tally(api.recentSales(),Date.now(),readGoal());
 const pill=document.getElementById('show-tally');
 if(pill)pill.textContent='Today '+money(t.cents)+' · '+t.count+' sale'+(t.count===1?'':'s')+(t.goal?' · '+Math.round(t.progress*100)+'% of goal':'');
 const card=document.getElementById('show-goal-card');if(!card)return;
 card.querySelector('[data-show="total"]').textContent=money(t.cents);
 card.querySelector('[data-show="detail"]').textContent=t.count+' sale'+(t.count===1?'':'s')+' · '+t.units+' item'+(t.units===1?'':'s')+(t.top?' · Best seller: '+t.top.name+' ('+t.top.qty+')':'');
 card.querySelector('[data-show="goal"]').textContent=t.goal?money(t.cents)+' of '+money(t.goal)+' goal':'No goal set for today';
 const bar=card.querySelector('.show-goal-fill');bar.style.width=Math.round(t.progress*100)+'%';
 card.classList.toggle('show-goal-met',!!t.goal&&t.cents>=t.goal);
}

function setOffline(next){
 if(next===offline)return;offline=next;
 const b=document.getElementById('show-offline-banner');if(b)b.hidden=!offline;
 document.body.classList.toggle('show-offline',offline);
 try{api?.refreshCheckoutUI?.()}catch{}
 if(!offline)say('Back online.');
}
async function checkConnection(){
 if(root.navigator&&root.navigator.onLine===false){failures=2;return setOffline(true)}
 if(!api?.ready?.()||document.hidden)return;
 let ok=null;try{ok=await Promise.race([api.ping(),new Promise(r=>setTimeout(()=>r(false),8000))])}catch{ok=false}
 if(ok===null)return;
 failures=ok?0:failures+1;setOffline(failures>=2);
}

function mount(){
 api=root.PersenPOSRegister;if(!api||!document.body)return false;
 if(!document.getElementById('show-offline-banner')){
  const b=el('div',{id:'show-offline-banner',class:'show-offline-banner',role:'alert'});b.hidden=true;
  b.append(el('strong',null,'No internet'),el('span',null,' Sales can’t be saved right now. Don’t take payment until this goes away.'));
  document.body.prepend(b);
 }
 const heading=document.querySelector('.cart-heading');
 if(heading&&!document.getElementById('show-hold-sale')){
  const wrap=el('div',{class:'show-cart-tools'});
  const hold=el('button',{type:'button',id:'show-hold-sale'},'Hold sale');hold.onclick=holdSale;
  const open=el('button',{type:'button',id:'show-held-open'},'Held sales (0)');open.onclick=openHeld;
  wrap.append(hold,open);heading.append(wrap);
  const cartList=document.getElementById('cart');
  if(cartList&&typeof MutationObserver==='function')new MutationObserver(()=>refreshHeldButtons()).observe(cartList,{childList:true});
 }
 const toolbar=document.querySelector('.quick-toolbar');
 if(toolbar&&!document.getElementById('show-tally')){const o=el('output',{id:'show-tally',class:'show-tally','aria-live':'off'});toolbar.prepend(o)}
 const menu=document.querySelector('#employee-home-menu .employee-home-actions');
 if(menu&&!document.getElementById('show-tools')){
  const box=el('section',{id:'show-tools',class:'show-tools','aria-label':'Show tools'});
  const card=el('div',{id:'show-goal-card',class:'show-goal-card'});
  card.append(el('span',{class:'eyebrow'},'TODAY AT THIS REGISTER'),el('strong',{'data-show':'total'},'$0.00'),el('small',{'data-show':'detail'},''));
  const track=el('div',{class:'show-goal-track'});track.append(el('span',{class:'show-goal-fill'}));
  const goalRow=el('div',{class:'show-goal-row'});const goalText=el('small',{'data-show':'goal'},'');const goalBtn=el('button',{type:'button',id:'show-set-goal'},'Set goal');goalBtn.onclick=setGoal;goalRow.append(goalText,goalBtn);
  card.append(track,goalRow);
  const btns=el('div',{class:'show-tool-buttons'});
  const held=el('button',{type:'button',id:'show-home-held'});held.append(el('span',{'aria-hidden':'true'},'⏸'),el('strong',null,'Held sales (0)'),el('small',null,'Resume a parked cart'));held.onclick=openHeld;
  const cash=el('button',{type:'button',id:'show-cash-count'});cash.append(el('span',{'aria-hidden':'true'},'💵'),el('strong',null,'Cash count'),el('small',null,'End of show: over / short'));cash.onclick=openCashCount;
  btns.append(held,cash);box.append(card,btns);menu.insertAdjacentElement('afterend',box);
 }
 refreshHeldButtons();refreshTally();
 return !!heading&&!!menu;
}
function start(){
 let tries=0;
 const timer=setInterval(()=>{if(mount()||++tries>120)clearInterval(timer)},1000);
 setInterval(()=>{if(api){mount();refreshTally();refreshHeldButtons()}},5000);
 setInterval(()=>{void checkConnection()},20000);
 root.addEventListener('offline',()=>{failures=2;setOffline(true)});
 root.addEventListener('online',()=>{failures=0;setOffline(false);void checkConnection()});
 document.addEventListener('click',()=>setTimeout(refreshHeldButtons,0),true);
}
if(typeof document!=='undefined'&&root&&root.addEventListener){
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start);else start();
}
return Object.freeze({venmoLink,messagesLink,cartTotal,cartCount,cleanHeld,readHeld,writeHeld,addHeld,tally,parseGoal,countCents,overShort,qrMatrix,isOffline,renderPayQr,MAX_HELD});
});
