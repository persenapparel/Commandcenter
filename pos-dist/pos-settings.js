/* POS owner settings in the browser.
 * Register settings: POS site_content 'pos_settings_v1' (owner-only table; read directly).
 * Quick Quote prices: Command Center -> Pricing (one price list), read through the pos-settings function.
 * Saving anything goes through the pos-settings function and needs the owner PIN
 * (the same PIN that approves estimates and invoices in Command Center).
 * Both are cached on this device so the register keeps working if the connection drops. */
(function(root){
 'use strict';
 const M=root.PersenPOSSettingsModel;
 const CACHE='persen-pos-settings-v1',PRICE_CACHE='persen-pos-pricing-v1';
 const listeners=new Set();
 const read=k=>{try{return JSON.parse(root.localStorage?.getItem(k)||'null')}catch{return null}};
 const write=(k,v)=>{try{root.localStorage?.setItem(k,JSON.stringify(v))}catch{/* private mode: keep in memory only */}};
 let current=M.normalizeSettings(read(CACHE)?.settings);
 let pricingState=(()=>{const c=read(PRICE_CACHE);return c&&c.settings&&typeof c.settings==='object'?{settings:c.settings,source:'device',updatedAt:c.updatedAt||null}:{settings:null,source:'starting',updatedAt:null}})();
 const emit=()=>{for(const f of listeners){try{f(current)}catch{/* one listener must not break the others */}}};
 async function errorText(error,fallback){
  try{const body=await error?.context?.json?.();if(body&&typeof body.error==='string')return body.error}catch{/* not JSON */}
  return fallback;
 }
 async function load(db){
  if(!db)return current;
  try{
   const {data,error}=await db.from('site_content').select('value,updated_at').eq('key',M.SETTINGS_KEY).maybeSingle();
   if(error)throw error;
   let value=null;try{value=data?.value?JSON.parse(data.value):null}catch{value=null}
   current=M.normalizeSettings(value);
   write(CACHE,{settings:current,at:data?.updated_at||null});
  }catch{/* keep the cached copy */}
  emit();
  return current;
 }
 async function loadPricing(db){
  if(!db?.functions?.invoke)return pricingState;
  try{
   const {data,error}=await db.functions.invoke('pos-settings',{body:{action:'pricing'}});
   if(error||!data||data.ok!==true)throw Error('unavailable');
   const settings=data.settings&&typeof data.settings==='object'&&!Array.isArray(data.settings)?data.settings:null;
   pricingState={settings,source:settings?'command-center':'starting',updatedAt:data.updated_at||null};
   write(PRICE_CACHE,{settings,updatedAt:pricingState.updatedAt});
  }catch{/* keep the device copy or the starting prices */}
  return pricingState;
 }
 // changes: {pin, register?, pricing?}. The server checks the PIN; nothing is saved without it.
 async function save(db,changes){
  if(!db?.functions?.invoke)throw Error('Not connected. Try again when the register is online.');
  const pin=String(changes?.pin||'');
  if(!M.PIN.test(pin))throw Error('Enter your owner PIN (4 to 8 numbers).');
  const body={action:'save',pin};
  if(changes.register!==undefined)body.register=M.validateSettings(changes.register);
  if(changes.pricing!==undefined)body.pricing=M.validatePricing(changes.pricing);
  if(body.register===undefined&&body.pricing===undefined)throw Error('Nothing to save.');
  const {data,error}=await db.functions.invoke('pos-settings',{body});
  if(error)throw Error(await errorText(error,'Could not save. Check the connection and try again.'));
  if(!data||data.ok!==true)throw Error(data?.error||'Could not save.');
  if(body.register){current=M.normalizeSettings(data.register||body.register);write(CACHE,{settings:current,at:new Date().toISOString()});emit()}
  if(body.pricing){pricingState={settings:body.pricing,source:'command-center',updatedAt:new Date().toISOString()};write(PRICE_CACHE,{settings:body.pricing,updatedAt:pricingState.updatedAt})}
  return data;
 }
 root.PersenPOSSettings=Object.freeze({
  current:()=>current,
  pricing:()=>pricingState,
  load,loadPricing,save,
  onChange:f=>{if(typeof f==='function')listeners.add(f);return ()=>listeners.delete(f)},
  model:M
 });
})(typeof window!=='undefined'?window:globalThis);
