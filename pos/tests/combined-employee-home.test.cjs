'use strict';
// Offline employee navigation only. No Supabase, guest checkout or payments.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const src=fs.readFileSync('pos/swivel-mode.js','utf8');
const css=fs.readFileSync('pos/pos.css','utf8');
const section=(a,b)=>{const start=src.indexOf(a),end=src.indexOf(b,start);assert.ok(start>=0&&end>start,a);return src.slice(start,end)};
const build=new Function('home','document','status','bridge','api','hideEmployeeHome','message','renderIdleLock','transition','showroomBlocked','showroom','openAdjustment','openExchange','idleLockMs','featureOn','openDrawer',
 section(' function canUseRegister(){',' // An old checkout')+'\n'+section('  function homeAction(','  employeeHome=home;'));
function harness({role='cashier',locked=false,expired=false,phase='cashier',pending=false,hidden=false,transition=false,employee=true,homeFlag='true',allowLock=true,recovery=false,active=false}={}){
 const calls=[],handlers={},nodes={};
 const session={employee:employee?{role,expiresAt:new Date(Date.now()+(expired?-60000:60000)).toISOString()}:null,locked,checkout:{phase,pending}};
 const home={hidden,querySelector(id){return nodes[id]??={hidden:false,textContent:'',addEventListener(type,fn){handlers[id]=fn}}}};
 const status={textContent:''},document={body:{dataset:{employeeHome:homeFlag}}};
 const bridge={state:()=>session,lockForIdle(){calls.push('lock');if(allowLock)session.locked=true;return allowLock}};
 const api={openEmployeeMode:x=>calls.push(x),openEmployeeBadgeSetup:()=>calls.push('badge'),openUnpaidRecoveryDialog:()=>calls.push('recover')};
 build(home,document,status,bridge,api,()=>{home.hidden=true;calls.push('hide')},()=>{},x=>calls.push('overlay:'+x),transition,()=>recovery,{active:()=>active,open:kind=>{calls.push('showroom:'+kind);return false}},kind=>calls.push('adjustment:'+kind),()=>calls.push('exchange'),()=>120000,()=>true,()=>calls.push('drawer'));
 return {calls,handlers,nodes,status,session,click:id=>handlers['#employee-home-'+id]?.()};
}
test('retail and inventory retain existing register entry points',()=>{
 for(const id of ['sales','inventory']){const h=harness();assert.equal(h.click(id),true);assert.deepEqual(h.calls,[id,'hide'])}
});
test('every active tile refuses unverified, expired, locked, busy, hidden, and customer states',()=>{
 for(const args of [{locked:true},{expired:true},{phase:'guest'},{pending:true},{hidden:true},{transition:true},{employee:false},{homeFlag:'false'}]){
  const h=harness(args);
  for(const id of ['sales','inventory','settings','settings-back','lock','settings-lock','badge-setup','recover','returns','exchange']){
   assert.equal(h.click(id),false,JSON.stringify(args)+' '+id);assert.deepEqual(h.calls,[]);
  }
 }
});
test('settings opens and returns home; only verified owner can invoke owner dialogs',()=>{
 let h=harness();assert.equal(h.click('settings'),true);assert.equal(h.nodes['#employee-home-menu'].hidden,true);assert.equal(h.nodes['#employee-home-settings-panel'].hidden,false);
 assert.equal(h.click('settings-back'),true);assert.equal(h.nodes['#employee-home-menu'].hidden,false);assert.equal(h.nodes['#employee-home-settings-panel'].hidden,true);
 assert.equal(h.nodes['#employee-home-pos-settings'].hidden,true);assert.match(h.nodes['#employee-home-lock-text'].textContent,/2 minutes/);
 assert.equal(h.click('badge-setup'),false);assert.equal(h.click('recover'),false);assert.deepEqual(h.calls,[]);
 h=harness({role:'owner'});assert.equal(h.click('settings'),true);assert.equal(h.nodes['#employee-home-pos-settings'].hidden,false);h.click('settings-back');h.calls.length=0;
 h;assert.equal(h.click('badge-setup'),true);assert.equal(h.click('recover'),true);assert.deepEqual(h.calls,['badge','recover']);
});
test('home lock uses secure bridge; refusal never presents a false locked state',()=>{
 let h=harness();assert.equal(h.click('lock'),true);assert.equal(h.session.locked,true);assert.deepEqual(h.calls,['lock','overlay:manual']);assert.equal(h.click('settings'),false);
 h=harness({allowLock:false});assert.equal(h.click('settings-lock'),false);assert.deepEqual(h.calls,['lock']);
});
test('unverified showroom tiles start disabled; handlers delegate only to guarded navigation',()=>{
 const h=harness();
 for(const id of ['estimate','invoice','returns','exchange'])assert.match(src,new RegExp('id="employee-home-'+id+'" type="button" disabled'));
 assert.match(src,/id="employee-home-preorder" type="button"><span aria-hidden="true">📦<\/span><strong>Order · Pickup or Ship<\/strong>/);
 for(const id of ['estimate','invoice']){assert.equal(h.click(id),true);assert.equal(h.calls.at(-1),'showroom:'+id)}
 // Register orders need the orders screen loaded; without it the tile only shows a message.
 const before=h.calls.length;assert.equal(h.click('preorder'),false);assert.equal(h.calls.length,before);assert.match(h.status.textContent,/Orders are unavailable/);
 for(const id of ['returns','exchange'])assert.equal(h.click(id),false);
});
test('local pending recovery or active showroom blocks competing transactions but not locking',()=>{
 for(const opts of [{recovery:true},{active:true}]){
  const h=harness(opts);
  for(const id of ['sales','inventory','estimate','invoice','preorder','badge-setup','recover','returns','exchange'])assert.equal(h.click(id),false);
  assert.deepEqual(h.calls,[]);assert.equal(h.click('showroom-lock'),true);assert.deepEqual(h.calls,['lock','overlay:manual']);
 }
});
test('layout scopes hidden and landscape rules to employee home; existing lock path remains',()=>{
 assert.ok(css.includes('repeat(4,minmax(0,1fr))')&&css.includes('#employee-home [hidden]'));
 assert.ok(src.includes('Date.now()-lastActivity<idleLockMs()')&&src.includes('const IDLE_LOCK_MS=120000')&&src.includes('await bridge.unlockNextSale(badge)')&&src.includes('coverCashier(true)'));
 assert.match(src,/state\(\)\?\.phase!=='cashier'\|\|!canUseRegister\(\)/);
});

test('owner adjustment handlers deny cashiers and locked owner shifts',()=>{
 const cashier=harness();for(const id of ['returns','exchange'])assert.equal(cashier.click(id),false);assert.deepEqual(cashier.calls,[]);
 const owner=harness({role:'owner'});assert.equal(owner.click('returns'),true);assert.equal(owner.click('exchange'),true);assert.deepEqual(owner.calls,['adjustment:return','exchange']);
 const locked=harness({role:'owner',locked:true});for(const id of ['returns','exchange'])assert.equal(locked.click(id),false);assert.deepEqual(locked.calls,[]);
});

test('void a sale and open the drawer are owner-only tiles',()=>{
 for(const id of ['void','drawer'])assert.match(src,new RegExp('id="employee-home-'+id+'" type="button" disabled'));
 let h=harness();assert.equal(h.click('void'),false);assert.equal(h.click('drawer'),false);assert.deepEqual(h.calls,[]);
 h=harness({role:'owner'});assert.equal(h.click('void'),true);assert.equal(h.click('drawer'),true);assert.deepEqual(h.calls,['adjustment:void','drawer']);
 for(const args of [{role:'owner',locked:true},{role:'owner',recovery:true}]){const x=harness(args);assert.equal(x.click('void'),false);assert.equal(x.click('drawer'),false);assert.deepEqual(x.calls,[])}
});
test('void form: whole, unrefunded sales only; sends p_action void with one request id; drawer sends open_drawer',()=>{
 assert.ok(src.includes("const eligible=s=>voiding?!s.returned&&s.available===s.total_cents:"));
 assert.ok(src.includes("p_action:voiding?'void':action"));
 assert.ok(src.includes("bridge.manualAdjustment({p_action:'open_drawer'})"));
});
