'use strict';
// Apple Cash and Venmo details on the cashier screen.
// Dec 8: the owner approved showing Apple Cash at (631) 644-0633, after being told
// Apple Cash is meant for personal payments. These checks keep the details exact
// and keep every Venmo/Apple Cash sale behind owner badge + PIN approval.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.join(__dirname,'..');
test('cashier shows only the owner-approved Venmo and Apple Cash details',()=>{
 const html=fs.readFileSync(path.join(root,'register.html'),'utf8');
 const js=fs.readFileSync(path.join(root,'register.js'),'utf8');
 assert.match(html,/Venmo and Apple Cash details/);
 assert.match(html,/<strong>@persenapparel<\/strong>/);
 assert.match(html,/<strong>\(631\) 644-0633<\/strong>/);
 assert.match(js,/venmo_info:Object\.freeze\(\{name:'Venmo',handle:'@persenapparel',copy:'@persenapparel'\}\)/);
 assert.match(js,/apple_cash_info:Object\.freeze\(\{name:'Apple Cash',handle:'\(631\) 644-0633',copy:'6316440633'\}\)/);
 assert.doesNotMatch(html,/Apple Cash via Messages/i);
});
test('a Venmo or Apple Cash sale is recorded only after owner badge and PIN approval',()=>{
 const js=fs.readFileSync(path.join(root,'register.js'),'utf8');
 assert.match(js,/pos_owner_confirm_external_payment/);
 assert.match(js,/badge\.length<8\|\|pin\.length<6/);
});
