// Run only after the disposable POS test schema and showroom batch migration.
// The database must be named showroom_race_test. No hosted connection is accepted.
const {Client,Pool}=require('pg');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const opts={host:'127.0.0.1',port:Number(process.env.PGPORT),database:'showroom_race_test',ssl:false};
async function run(){
 const c=new Client(opts);
 await c.connect();
 try{
  assert.equal((await c.query('select current_database() db')).rows[0].db,opts.database);
  const fixture=fs.readFileSync(__dirname+'/showroom-preorder-batch-sql-test.sql','utf8');
  const prefix=fixture.split(' c:=public.pos_showroom_owner_verify_allocation')[0];
  assert.ok(prefix.includes("2,'CI ONLY'"));
  await c.query(prefix.replace("2,'CI ONLY'","1,'CI ONLY'")+' end $test$;commit;');
 }finally{await c.end()}
 const pool=new Pool(opts);
 try{
  const lines=JSON.stringify([{variant_id:'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa',qty:1}]);
  const results=await Promise.allSettled(Array.from({length:10},(_,i)=>pool.query(
   "select pos_internal.showroom_reserve_batch($1,gen_random_uuid(),$2,'pickup')",
   [i%2?'online':'pos',lines])));
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
  for(const r of results)if(r.status==='rejected')assert.match(r.reason.message,/Incoming allocation exceeded/);
  console.log('One reservation, nine rejected across online and POS');
 }finally{await pool.end()}
}
run().catch(e=>{console.error(e.message);process.exitCode=1});
