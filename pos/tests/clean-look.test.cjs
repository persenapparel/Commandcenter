'use strict';
// Clean Square-style register look (owner request, Dec 9). Holiday look in December only.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const read=f=>fs.readFileSync(f,'utf8');
test('register loads the clean look last and the build ships it',()=>{
 const html=read('pos/register.html');
 assert.match(html,/<html lang="en" data-pos-look="clean">/);
 assert.match(html,/href="showroom-estimate\.css"><link rel="stylesheet" href="clean-look\.css">/);
 assert.ok(read('pos/build-pages.mjs').includes("'clean-look.css',"));
});
test('the clean look leaves Simple black mode alone and keeps the cart buttons clear',()=>{
 const css=read('pos/clean-look.css');
 const rules=css.replace(/\/\*[\s\S]*?\*\//g,'').split('}').map(r=>r.trim()).filter(Boolean);
 for(const r of rules)assert.ok(r.includes('[data-pos-look="clean"]'),r.slice(0,80));
 assert.match(css,/body\[data-employee-mode="sales"\] \.pos-appearance-control\{display:none!important\}/);
});
test('automatic holiday look runs in December only',()=>{
 const src=read('pos/pos-experience.js');
 const start=src.indexOf('function automaticHoliday');
 const end=src.indexOf('const MODE_KEY');
 const ctx={};vm.runInNewContext(src.slice(start,end)+';this.f=automaticHoliday;',ctx);
 assert.equal(ctx.f(new Date(2026,11,1)).theme,'christmas');
 assert.equal(ctx.f(new Date(2026,11,31)).theme,'christmas');
 assert.equal(ctx.f(new Date(2026,10,20)),null);
 assert.equal(ctx.f(new Date(2027,0,2)),null);
});
