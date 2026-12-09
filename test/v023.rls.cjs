const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {PGlite}=require('@electric-sql/pglite');
const A='11111111-1111-4111-8111-111111111111',B='22222222-2222-4222-8222-222222222222',U='33333333-3333-4333-8333-333333333333',C='44444444-4444-4444-8444-444444444444',D='55555555-5555-4555-8555-555555555555';
(async()=>{
 const db=new PGlite();
 try{
 await db.exec(`create role anon;create role authenticated;create schema auth;
 create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
 grant usage on schema auth to authenticated;
 create table public.campaigns(id uuid primary key,dm_id uuid not null);
 create table public.campaign_members(campaign_id uuid,user_id uuid,primary key(campaign_id,user_id));
 insert into public.campaigns values ('${C}','${A}'),('${D}','${U}');
 insert into public.campaign_members values ('${C}','${B}');
 alter table public.campaigns enable row level security;alter table public.campaign_members enable row level security;
 grant select on public.campaigns,public.campaign_members to authenticated;
 create policy membership_self on public.campaign_members for select to authenticated using (user_id=(select auth.uid()));
 create policy campaign_read on public.campaigns for select to authenticated using
 (dm_id=(select auth.uid()) or exists(select 1 from public.campaign_members m where m.campaign_id=campaigns.id and m.user_id=(select auth.uid())));`);
 const dir=path.join(__dirname,'../supabase/migrations');
 const f=fs.existsSync(dir)&&fs.readdirSync(dir).find(x=>x.endsWith('_campaign_party_v023.sql'));
 await db.exec(fs.readFileSync(f?path.join(dir,f):path.join(__dirname,'../supabase/staging/campaign_party_v023.sql'),'utf8'));
 const login=async id=>{await db.exec('set role authenticated');await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id]);};
 const add=(id,coins)=>db.query('insert into public.campaign_party (campaign_id,revision,coins) values ($1,1,$2) returning revision',[id,coins]);
 const update=(id,rev,coins)=>db.query('update public.campaign_party set revision=$2+1,coins=$3 where campaign_id=$1 and revision=$2 returning revision',[id,rev,coins]);
 await db.exec('set role anon');await assert.rejects(db.query('select * from public.campaign_party'),/permission denied/);await db.exec('reset role');
 await login(A);assert.equal((await add(C,[0,10,0,0,0])).rows[0].revision,1);
 await assert.rejects(add(D,[0,10,0,0,0]),/row-level security/);
 await login(B);assert.equal((await db.query('select coins from public.campaign_party')).rows[0].coins[1],10);
 assert.equal((await update(C,1,[0,12,0,0,0])).rows[0].revision,2);
 assert.equal((await update(C,1,[0,80,0,0,0])).rows.length,0);
 await assert.rejects(update(C,2,[0,-1,0,0,0]),/check constraint/);
 await assert.rejects(db.query('delete from public.campaign_party'),/permission denied/);
 await login(U);assert.equal((await db.query('select * from public.campaign_party')).rows.length,0);
 assert.equal((await update(C,2,[0,20,0,0,0])).rows.length,0);
 await add(D,[0,6,0,0,0]);assert.equal((await db.query('select * from public.campaign_party')).rows.length,1);
 console.log('Postgres: shared owner/member access; outsiders and guests isolated; stale writes and negative coins rejected.');
 }finally{await db.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
