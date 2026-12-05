const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');
test('third cashier draft keeps old slots and scoped owner authentication',()=>{
const html=read('register.html'),js=read('register.js'),sql=read('sql/showroom_third_cashier_enrollment_20261204_REVIEW_ONLY.sql');
for(const n of [1,2,3])assert.ok(html.includes('<option value="'+n+'">Employee '+n+'</option>'));
assert.ok(js.includes('p_register_id:register.id'));
assert.ok(sql.includes('check (slot in (1,2,3))'));
assert.ok(sql.includes('extensions.crypt(v_owner_pin,pin_hash)'));
assert.ok(sql.includes('p_register_id for update;'));
assert.ok(sql.includes('REVOKE ALL ON FUNCTION public.pos_owner_enroll_badge(integer,text,text,text,text,text)'));
assert.ok(!/create or replace function public\.pos_owner_set_badge_register_access/i.test(sql));
});

test('employee enrollment copy reflects all three supported slots',()=>{
const html=read('register.html');
assert.ok(html.includes('Set up employee badges'));
assert.ok(html.includes('each employee (up to three slots)'));
assert.ok(!html.includes('Set up two employee badges'));
assert.ok(!html.includes('each of your two employees'));
});
