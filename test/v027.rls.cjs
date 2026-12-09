const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {PGlite}=require('@electric-sql/pglite');
const A='11111111-1111-4111-8111-111111111111',B='22222222-2222-4222-8222-222222222222',U='33333333-3333-4333-8333-333333333333',C='44444444-4444-4444-8444-444444444444',D='55555555-5555-4555-8555-555555555555';
(async()=>{
 const db=new PGlite();
 try{
 await db.exec(`create role anon;create role authenticated;create schema auth;
 create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
 grant usage on schema auth to authenticated;
 create table auth.users(id uuid primary key);
 insert into auth.users values ('${A}'),('${B}'),('${U}');
 create table public.campaigns(id uuid primary key,dm_id uuid not null);
 create table public.campaign_members(campaign_id uuid,user_id uuid,primary key(campaign_id,user_id));
 insert into public.campaigns values ('${C}','${A}'),('${D}','${U}');
 insert into public.campaign_members values ('${C}','${B}');
 alter table public.campaigns enable row level security;alter table public.campaign_members enable row level security;
 grant select on public.campaigns,public.campaign_members to authenticated;
 create policy membership_self on public.campaign_members for select to authenticated using (user_id=(select auth.uid()));
 create schema campaign_private;grant usage on schema campaign_private to authenticated;
 create function campaign_private.owns(id uuid) returns boolean language sql security definer set search_path='' as $$select exists(select 1 from public.campaigns c where c.id=$1 and c.dm_id=auth.uid())$$;
 create policy dm_roster_read on public.campaign_members for select to authenticated using (campaign_private.owns(campaign_id));
 create policy campaign_read on public.campaigns for select to authenticated using
 (dm_id=(select auth.uid()) or exists(select 1 from public.campaign_members m where m.campaign_id=campaigns.id and m.user_id=(select auth.uid())));`);
 const dir=path.join(__dirname,'../supabase/migrations');
 const f=fs.existsSync(dir)&&fs.readdirSync(dir).find(x=>x.endsWith('_combat_log_v027.sql'));
 await db.exec(fs.readFileSync(f?path.join(dir,f):path.join(__dirname,'../supabase/staging/combat_log_v027.sql'),'utf8'));
 const login=async id=>{await db.exec('set role authenticated');await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id]);};
 const add=(id,description)=>db.query("insert into public.campaign_combat_log (campaign_id,kind,description) values ($1,'note',$2) returning author_id",[id,description]);
 await db.exec('set role anon');await assert.rejects(db.query('select * from public.campaign_combat_log'),/permission denied/);await db.exec('reset role');
 await login(A);assert.equal((await add(C,'DM note')).rows[0].author_id,A);
 await login(B);assert.equal((await add(C,'Player note')).rows[0].author_id,B);
 assert.equal((await db.query('select * from public.campaign_combat_log')).rows.length,2);
 await assert.rejects(db.query("insert into public.campaign_combat_log (campaign_id,author_id,kind,description) values ($1,$2,'note','spoof')",[C,A]),/permission denied/);
 await assert.rejects(db.query("update public.campaign_combat_log set description='changed'"),/permission denied/);
 await assert.rejects(db.query('delete from public.campaign_combat_log'),/permission denied/);
 await login(U);assert.equal((await db.query('select * from public.campaign_combat_log')).rows.length,0);
 await assert.rejects(add(C,'outsider'),/row-level security/);
 console.log('Postgres: campaign members can append; outsiders, anonymity, spoofed authors, updates, and deletes denied.');
 }finally{await db.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
