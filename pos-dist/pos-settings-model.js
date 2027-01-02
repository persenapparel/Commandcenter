/* POS owner settings: one set of rules for the register, the Settings page and the pos-settings
 * Edge Function (a copy lives in supabase/functions/_shared; the build fails if they differ).
 * Pure functions only. No credentials, no storage, no network. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module&&module.exports)module.exports=api;else root.PersenPOSSettingsModel=api;})(typeof globalThis!=='undefined'?globalThis:this,function(){
 'use strict';
 const SETTINGS_KEY='pos_settings_v1';
 const DEFAULTS=Object.freeze({
  version:1,
  // One-tap "+$" buttons under Custom quick-add (owner sales).
  quickAmounts:Object.freeze([5,10,15,20,25,45]),
  // Discount buttons on the cart, in percent.
  discounts:Object.freeze([5,10,15]),
  // The register locks itself after this many minutes without a tap.
  autoLockMinutes:2,
  quickQuote:Object.freeze({
   enabled:true,
   // The owner can always put a Quick Quote price on a sale (the server only allows custom lines on owner shifts).
   // Quantities shown on the price ladder.
   quantities:Object.freeze([1,6,12,24,48,100])
  }),
  // Switches for the Employee Home tiles. The server still checks its own rules.
  features:Object.freeze({estimates:true,invoices:true,preorders:true})
 });
 const isObj=x=>!!x&&typeof x==='object'&&!Array.isArray(x);
 const bool=(v,d)=>typeof v==='boolean'?v:d;
 function numbers(list,fallback,{min,max,int=false,limit}){
  const src=Array.isArray(list)?list:fallback;
  const out=[];
  for(const raw of src){
   const n=typeof raw==='string'?Number(raw.replace(/[$,%\s]/g,'')):Number(raw);
   if(!Number.isFinite(n)||n<min||n>max)continue;
   const v=int?Math.round(n):Math.round(n*100)/100;
   if(v<min||out.includes(v))continue;
   out.push(v);
  }
  out.sort((a,b)=>a-b);
  // An empty list is allowed (for example no quick amounts at all).
  return out.slice(0,limit);
 }
 function normalizeSettings(input){
  const o=isObj(input)?input:{};
  const q=isObj(o.quickQuote)?o.quickQuote:{},f=isObj(o.features)?o.features:{};
  const lock=Math.round(Number(o.autoLockMinutes));
  return {
   version:1,
   quickAmounts:numbers(o.quickAmounts,DEFAULTS.quickAmounts,{min:0.5,max:10000,limit:8}),
   discounts:numbers(o.discounts,DEFAULTS.discounts,{min:1,max:100,limit:6}),
   autoLockMinutes:Number.isFinite(lock)&&lock>=1&&lock<=15?lock:DEFAULTS.autoLockMinutes,
   quickQuote:{
    enabled:bool(q.enabled,DEFAULTS.quickQuote.enabled),
    quantities:(x=>x.length?x:[...DEFAULTS.quickQuote.quantities])(numbers(q.quantities,DEFAULTS.quickQuote.quantities,{min:1,max:10000,int:true,limit:10}))
   },
   features:{
    estimates:bool(f.estimates,DEFAULTS.features.estimates),
    invoices:bool(f.invoices,DEFAULTS.features.invoices),
    preorders:bool(f.preorders,DEFAULTS.features.preorders)
   }
  };
 }
 // Server-side check before saving: must be a plain object of a sane size. Returns the normalized copy.
 function validateSettings(input){
  if(!isObj(input))throw Error('Settings must be an object');
  if(JSON.stringify(input).length>8000)throw Error('Settings are too large');
  return normalizeSettings(input);
 }
 // Prices (Command Center -> Pricing) are checked for shape and size only; the pricing engine fills in the rest.
 function validatePricing(input){
  if(!isObj(input))throw Error('Prices must be an object');
  const text=JSON.stringify(input);
  if(text.length>100000)throw Error('Prices are too large');
  for(const [k,max] of [['garments',80],['placements',80],['tiers',30]]){
   if(input[k]!==undefined&&(!Array.isArray(input[k])||input[k].length>max))throw Error('Invalid '+k);
  }
  for(const g of input.garments||[]){
   if(!isObj(g)||typeof g.name!=='string'||!g.name.trim()||g.name.length>80)throw Error('Each garment needs a name');
   for(const k of ['cost','cost2x','cost3x','india'])if(g[k]!==undefined&&(!Number.isFinite(Number(g[k]))||Number(g[k])<0||Number(g[k])>1000))throw Error('Garment costs must be between 0 and 1000');
  }
  return JSON.parse(text);
 }
 const PIN=/^[0-9]{4,8}$/;
 return Object.freeze({SETTINGS_KEY,DEFAULTS,normalizeSettings,validateSettings,validatePricing,PIN});
});
