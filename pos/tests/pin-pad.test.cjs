'use strict';
// Phone-style PIN keypad: digits, Clear and delete fill the PIN field and nothing else.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const read=f=>fs.readFileSync(f,'utf8');
function load(){
 const ctx={window:{},document:{readyState:'complete',querySelectorAll:()=>[]},Event:class{constructor(t){this.type=t;}}};
 vm.runInNewContext(read('pos/pin-pad.js'),ctx);
 return ctx.window.PersenPinPad;
}
function field(maxLength=128){
 const events=[];
 return {value:'',maxLength,disabled:false,readOnly:false,events,dispatchEvent:e=>events.push(e.type)};
}
test('digits add to the PIN, delete removes one, Clear empties it',()=>{
 const pad=load(),f=field();
 for(const k of ['6','5','4','3','2','1'])pad.press(f,k);
 assert.equal(f.value,'654321');
 pad.press(f,'back');assert.equal(f.value,'65432');
 pad.press(f,'clear');assert.equal(f.value,'');
 assert.equal(f.events.length,8);
 assert.ok(f.events.every(t=>t==='input'));
});
test('the keypad respects the field length and disabled fields',()=>{
 const pad=load(),f=field(4);
 for(const k of ['1','2','3','4','5'])pad.press(f,k);
 assert.equal(f.value,'1234');
 const off=field();off.disabled=true;pad.press(off,'1');assert.equal(off.value,'');
});
test('every PIN screen loads the keypad and the build ships it',()=>{
 assert.match(read('pos/register.html'),/<script defer src="pin-pad\.js"><\/script>/);
 assert.match(read('pos/staff-test.html'),/<script defer src="pin-pad\.js"><\/script>/);
 assert.match(read('pos/register.html'),/id="epson-owner-value" data-pin-pad /);
 const build=read('pos/build-pages.mjs');
 assert.ok(build.includes("'showroom-inquiry-adapter.js','pin-pad.js']"));
 assert.ok(build.includes("'/pin-pad.js',"));
 // The keypad fills the field only: no network or storage.
 assert.doesNotMatch(read('pos/pin-pad.js'),/fetch\(|localStorage|sessionStorage|XMLHttpRequest|supabase/);
});
