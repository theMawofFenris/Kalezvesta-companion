const assert=require('node:assert/strict');
const fs=require('node:fs');const path=require('node:path');
const {PGlite}=require('@electric-sql/pglite');
const a='11111111-1111-4111-8111-111111111111',b='22222222-2222-4222-8222-222222222222';
const p={format:1,character:[],inventory:{}};
(async()=>{
 const db=new PGlite();
 try{
 await db.exec(`create role anon; create role authenticated; create schema auth;
 create table auth.users(id uuid primary key);
 create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
 grant usage on schema auth to anon,authenticated;
 insert into auth.users(id) values ('${a}'),('${b}');`);
 const migrations=path.join(__dirname,'../supabase/migrations');
 const candidates=fs.existsSync(migrations)?fs.readdirSync(migrations):[];
 const f=candidates.find(x=>x.endsWith('_personal_sync_v021.sql'));
 await db.exec(fs.readFileSync(f?path.join(migrations,f):path.join(__dirname,'../supabase/staging/personal_sync_v021.sql'),'utf8'));
 const login=async id=>{await db.exec('set role authenticated');await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id]);};
 const create=(id,n=1)=>db.query('insert into public.personal_sync values ($1,$2,$3) returning revision',[id,n,p]);
 const patch=(id,n)=>db.query('update public.personal_sync set revision=$2+1 where user_id=$1 and revision=$2 returning revision',[id,n]);
 await db.exec('set role anon');
 await assert.rejects(db.query('select * from public.personal_sync'),/permission denied/);
 await db.exec('reset role');await login(a);
 assert.equal((await create(a)).rows[0].revision,1);
 await assert.rejects(create(b),/row-level security/);
 assert.equal((await patch(a,1)).rows[0].revision,2);
 assert.equal((await patch(a,1)).rows.length,0);
 await assert.rejects(db.query('update public.personal_sync set user_id=$1',[b]),/permission denied/);
 await assert.rejects(db.query('delete from public.personal_sync'),/permission denied/);
 await login(b);
 assert.deepEqual((await db.query('select revision from public.personal_sync')).rows,[]);
 assert.equal((await patch(a,2)).rows.length,0);
 await assert.rejects(create(b,5),/row-level security/);
 assert.equal((await create(b)).rows[0].revision,1);
 assert.deepEqual((await db.query('select revision from public.personal_sync')).rows,[{revision:1}]);
 console.log('Postgres: owner-only SELECT/INSERT/UPDATE, CAS rejects stale revision, DELETE/anonymous access denied.');
 }finally{await db.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
