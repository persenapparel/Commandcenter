'use strict';
// Phone-style PIN keypad. Every PIN field gets a 1-9 / Clear 0 ⌫ dial under it,
// shown when the field is tapped. The iPad's own keyboard stays closed
// (inputmode="none"); a laptop or USB keyboard and badge scanners still type as before.
// The keypad only fills the field; the PIN goes nowhere new.
(function(){
 const SELECTOR='input[type="password"][inputmode="numeric"],input[data-pin-pad]';
 const KEYS=['1','2','3','4','5','6','7','8','9','clear','0','back'];
 const LABEL={clear:'Clear',back:'⌫'};
 const ARIA={clear:'Clear PIN',back:'Delete last digit'};
 let shown=null;
 function setValue(input,value){
  input.value=value;
  input.dispatchEvent(new Event('input',{bubbles:true}));
 }
 function press(input,key){
  if(input.disabled||input.readOnly)return;
  if(key==='clear')return setValue(input,'');
  if(key==='back')return setValue(input,input.value.slice(0,-1));
  const max=input.maxLength>0?input.maxLength:128;
  if(input.value.length<max)setValue(input,input.value+key);
 }
 function show(pad){
  if(shown&&shown!==pad)shown.hidden=true;
  pad.hidden=false;shown=pad;
 }
 function attach(input){
  if(input.dataset.pinPadReady)return;
  input.dataset.pinPadReady='1';
  input.setAttribute('inputmode','none');
  const pad=document.createElement('div');
  pad.className='pin-pad';pad.hidden=true;
  pad.setAttribute('role','group');
  pad.setAttribute('aria-label','PIN keypad');
  for(const key of KEYS){
   const b=document.createElement('button');
   b.type='button';b.className='pin-pad-key'+(LABEL[key]?' pin-pad-'+key:'');
   b.textContent=LABEL[key]||key;b.dataset.key=key;
   b.setAttribute('aria-label',ARIA[key]||key);
   // Keep focus in the PIN field so the keypad stays open between taps.
   b.addEventListener('pointerdown',e=>e.preventDefault());
   b.addEventListener('click',()=>{press(input,key);input.focus({preventScroll:true});});
   pad.appendChild(b);
  }
  const label=input.closest('label');
  (label||input).insertAdjacentElement('afterend',pad);
  input.addEventListener('focus',()=>show(pad));
  input.addEventListener('click',()=>show(pad));
 }
 function scan(root){for(const input of root.querySelectorAll(SELECTOR))attach(input);}
 window.PersenPinPad=Object.freeze({attach,scan,press});
 const start=()=>scan(document);
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start);else start();
})();
