const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {PGlite}=require('@electric-sql/pglite');
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const [dm,a,b,other,c,d,published,draft,foreign,encounter]=Array.from({length:10},(_,i)=>id(i+1));
(async()=>{
 const db=new PGlite();
 try{
 await db.exec(`create role anon;create role authenticated;create schema auth;
 create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
 grant usage on schema auth to authenticated;
 create table auth.users(id uuid primary key);
 insert into auth.users values ('${dm}'),('${a}'),('${b}'),('${other}');
 create table campaigns(id uuid primary key,dm_id uuid references auth.users);
 create table campaign_members(campaign_id uuid,user_id uuid);
 create table campaign_records(id uuid primary key,campaign_id uuid references campaigns,revealed boolean not null,payload jsonb not null,kind text not null default 'mission');
 grant select on campaigns,campaign_members to authenticated;
 grant select,insert,update,delete on campaign_records to authenticated;
 alter table campaign_records enable row level security;
 create policy dm_manage on campaign_records to authenticated using
 (exists(select 1 from campaigns c where c.id=campaign_id and c.dm_id=(select auth.uid())));
 create policy member_revealed on campaign_records for select to authenticated using
 (revealed and exists(select 1 from campaign_members m where m.campaign_id=campaign_records.campaign_id and m.user_id=(select auth.uid())));
 insert into campaigns values ('${c}','${dm}'),('${d}','${other}');
 insert into campaign_members values ('${c}','${a}'),('${c}','${b}');
 insert into campaign_records(id,campaign_id,revealed,payload) values ('${published}','${c}',true,'{}'),('${draft}','${c}',false,'{}'),('${foreign}','${d}',true,'{}'),
 ('${encounter}','${c}',true,'{"format":"initiative-v026"}');`);
 const dir=path.join(__dirname,'../supabase/migrations');
 const m=fs.readdirSync(dir).find(x=>x.endsWith('_campaign_message_management_v029.sql'));
 await db.exec(fs.readFileSync(m?path.join(dir,m):path.join(__dirname,'../supabase/staging/campaign_message_management_v029.sql'),'utf8'));
 const login=async id=>{await db.exec('set role authenticated');await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id]);};
 const pref=(cid,rid)=>db.query('insert into campaign_message_state(campaign_id,record_id,dismissed_at) values($1,$2,now()) returning *',[cid,rid]);
 const read=()=>db.query('select * from campaign_message_state');
 const change=(rid,fragment)=>db.query('update campaign_records set '+fragment+' where id=$1 returning *',[rid]);
 const remove=rid=>db.query('delete from campaign_records where id=$1 returning id',[rid]);
 await db.exec('set role anon');
 await assert.rejects(read(),/permission denied/);
 await login(a);
 assert.equal((await pref(c,published)).rows[0].user_id,a);
 await assert.rejects(pref(c,draft),/row-level security/);
 await assert.rejects(pref(d,foreign),/row-level security/);
 await assert.rejects(pref(d,published),/row-level security/);
 await assert.rejects(db.query('insert into campaign_message_state(user_id,campaign_id,record_id) values ($1,$2,$3)',[b,c,published]),/permission denied/);
 assert.equal((await change(published,'archived_at=now()')).rows.length,0);
 assert.equal((await remove(published)).rows.length,0);
 await login(b);
 assert.equal((await read()).rows.length,0);
 assert.equal((await db.query('update campaign_message_state set dismissed_at=null returning *')).rows.length,0);
 assert.equal((await pref(c,published)).rows[0].user_id,b);
 await login(dm);
 assert.equal((await read()).rows.length,0);
 assert.equal((await change(published,'archived_at=now()')).rows.length,1);
 assert.equal((await remove(encounter)).rows.length,0);
 await assert.rejects(change(encounter,"payload='{}'"),/cannot be converted or moved/);
 await assert.rejects(change(encounter,"kind='atlas'"),/cannot be converted or moved/);
 assert.equal((await change(foreign,'archived_at=now()')).rows.length,0);
 await login(a);
 assert.equal((await read()).rows.length,1);
 assert.equal((await db.query('update campaign_message_state set read_at=now(),dismissed_at=null returning *')).rows[0].dismissed_at,null);
 await login(dm);
 assert.equal((await change(published,'revealed=false')).rows.length,1);
 await login(a);assert.equal((await read()).rows.length,0);
 await login(dm);await change(published,'revealed=true,archived_at=null');
 await login(a);assert.equal((await read()).rows.length,1);
 await login(dm);assert.equal((await remove(published)).rows.length,1);
 await db.exec('reset role');
 assert.equal((await read()).rows.length,0); // only the removed record's preference metadata cascades
 assert.equal((await db.query('select * from campaign_records')).rows.length,3);
 console.log('Communications SQL: private preferences, hidden drafts, cross-campaign denials, DM lifecycle, and protected encounter history passed.');
 }finally{await db.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
