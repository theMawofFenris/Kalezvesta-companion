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
 const X='11111111-9999-4111-8111-111111111111',Y='22222222-9999-4222-8222-222222222222',
       Z='33333333-9999-4333-8333-333333333333',W='44444444-9999-4444-8444-444444444444',
       S='55555555-9999-4555-8555-555555555555';
 await db.exec(`create table public.campaign_records(id uuid primary key,campaign_id uuid,kind text,revealed boolean,payload jsonb);
 alter table public.campaign_records enable row level security;
 grant select on public.campaign_records to authenticated;
 create policy record_read on public.campaign_records for select to authenticated using
  (campaign_private.owns(campaign_id) or (revealed and exists(select 1 from public.campaigns c where c.id=campaign_records.campaign_id)));
 insert into public.campaign_members values ('${D}','${B}');
 insert into public.campaign_records values ('${X}','${C}','encounter',true,'{"format":"initiative-v026"}'),
 ('${Y}','${C}','session',false,'{}'),('${Z}','${D}','session',true,'{}'),
 ('${W}','${C}','encounter',true,'{}'),('${S}','${C}','session',true,'{}');`);
 const login=async id=>{await db.exec('set role authenticated');await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id]);};
 const add=(id,context)=>db.query("insert into public.campaign_combat_log (campaign_id,context_id,kind,description) values ($1,$2,'note','fixture') returning author_id,context_id",[id,context]);
 await login(A);await db.query("insert into public.campaign_combat_log (campaign_id,kind,description) values ($1,'note','legacy')",[C]);await db.exec('reset role');
 const next=fs.existsSync(dir)&&fs.readdirSync(dir).find(x=>x.endsWith('_encounter_log_v029.sql'));
 await db.exec(fs.readFileSync(next?path.join(dir,next):path.join(__dirname,'../supabase/staging/encounter_log_v029.sql'),'utf8'));
 await login(A);
 assert.deepEqual((await add(C,X)).rows[0],{author_id:A,context_id:X});
 assert.equal((await add(C,S)).rows[0].context_id,S);
 await assert.rejects(add(C,Y),/row-level security/);
 await login(B);
 assert.equal((await add(C,X)).rows[0].author_id,B);
 assert.equal((await add(C,null)).rows[0].context_id,null);
 for(const denied of [Y,Z,W])await assert.rejects(add(C,denied),/row-level security/);
 await assert.rejects(db.query("update public.campaign_combat_log set context_id=null"),/permission denied/);
 await assert.rejects(db.query("delete from public.campaign_combat_log"),/permission denied/);
 await login(U);
 await assert.rejects(add(C,X),/row-level security/);
 await assert.rejects(add(C,null),/row-level security/);
 await db.exec('reset role');
 await db.query('delete from public.campaign_records where id=$1',[X]);
 await login(B);
 assert.equal((await db.query('select context_id from public.campaign_combat_log where context_id=$1',[X])).rows.length,2);
 assert.equal((await db.query("select context_id from public.campaign_combat_log where description='legacy'")).rows[0].context_id,null);
 await assert.rejects(add(C,X),/row-level security/);
 console.log('PGlite: legacy history retained; only same-campaign published links allowed; logs remain append-only.');
 }finally{await db.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
