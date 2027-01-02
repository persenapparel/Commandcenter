(function(root){
 'use strict';
 const eanLeft=['0001101','0011001','0010011','0111101','0100011','0110001','0101111','0111011','0110111','0001011'];
 const code128Widths='212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 123122 123221 223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 114131 311141 411131 211412 211214 211232 2331112'.split(' ');
 const quietZone='0'.repeat(10);

 function ean8(code){
  if(!/^\d{8}$/.test(code))return null;
  const digits=Array.from(code,Number);
  if(digits.reduce((sum,digit,index)=>sum+digit*(index%2===0?3:1),0)%10!==0)return null;
  const left=digits.slice(0,4).map(digit=>eanLeft[digit]).join('');
  const right=digits.slice(4).map(digit=>eanLeft[digit].replace(/[01]/g,bit=>bit==='0'?'1':'0')).join('');
  return '101'+left+'01010'+right+'101';
 }

 function barcodeModules(code){
  if(typeof code!=='string'||! /^[ -~]{8,32}$/.test(code))throw Error('Scan an 8- to 32-character staff badge.');
  const ean=ean8(code);
  if(ean)return quietZone+ean+quietZone;
  // Older owner badges may have letters and use Code 128 set B.
  const values=Array.from(code,char=>char.charCodeAt(0)-32);
  const check=values.reduce((sum,value,index)=>sum+value*(index+1),104)%103;
  const symbols=[104,...values,check,106];
  const modules=symbols.map(symbol=>Array.from(code128Widths[symbol],(width,index)=>(index%2===0?'1':'0').repeat(Number(width))).join('')).join('');
  return quietZone+modules+quietZone;
 }

 function print(name,code){
  const modules=barcodeModules(code);
  const pop=root.open('','_blank','popup');
  if(!pop)throw Error('Allow pop-ups to print the badge.');
  pop.opener=null;
  const doc=pop.document;
  doc.title='Soundside Print Co. Staff Badge';
  const style=doc.createElement('style');
  style.textContent='@page{margin:12mm}body{margin:0;color:#000;font:14px system-ui}.card{box-sizing:border-box;width:3.375in;min-height:2.125in;padding:0.15in 0.1in;border:1px solid #111;text-align:center;break-inside:avoid}.brand{font-weight:750}.name{font-size:24px;font-weight:750;margin:8px 0 2px}canvas{display:block;width:100%;height:0.63in;margin:6px auto 0}small{font-size:10px}@media screen{body{padding:20px}}';
  doc.head.append(style);
  const card=doc.createElement('main');
  card.className='card';
  for(const [className,value] of [['brand','SOUNDSIDE PRINT CO.'],['name',name],['role','STAFF BADGE']]){
   const line=doc.createElement('div');
   line.className=className;
   line.textContent=value;
   card.append(line);
  }
  const canvas=doc.createElement('canvas');
  canvas.width=modules.length*4;
  canvas.height=180;
  canvas.setAttribute('aria-label','Staff badge barcode');
  const context=canvas.getContext('2d');
  context.fillStyle='#fff';
  context.fillRect(0,0,canvas.width,canvas.height);
  context.fillStyle='#000';
  for(let index=0;index<modules.length;index++){
   if(modules[index]==='1')context.fillRect(index*4,0,4,canvas.height);
  }
  card.append(canvas);
  doc.body.replaceChildren(card);
  pop.addEventListener('afterprint',()=>pop.close(),{once:true});
  pop.focus();
  pop.print();
 }

 const api=Object.freeze({barcodeModules,print});
 if(typeof module==='object'&&module.exports)module.exports=api;
 else root.PersenPOSStaffBadgePrint=api;
})(typeof window!=='undefined'?window:globalThis);
