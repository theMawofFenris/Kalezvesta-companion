const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {PGlite}=require('@electric-sql/pglite');
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const [dm,player,outsider,campaign,other,pc,otherPC,dmPC,mission,formation,encounter,empty,old,aborted,foreignMission,scratch]=Array.from({length:16},(_,i)=>id(i+1));
(async()=>{
const db=new PGlite();
try{
await db.exec(`create role anon;create role authenticated;create schema auth;create schema campaign_private;
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
  grant usage on schema auth to authenticated;
  create table auth.users(id uuid primary key);
  insert into auth.users values ('${dm}'),('${player}'),('${outsider}');
  create table public.campaigns(id uuid primary key,dm_id uuid not null);
  create table public.campaign_members(campaign_id uuid,user_id uuid,primary key(campaign_id,user_id));
  insert into public.campaigns values ('${campaign}','${dm}'),('${other}','${outsider}');
  insert into public.campaign_members values ('${campaign}','${player}');
  alter table public.campaigns enable row level security;alter table public.campaign_members enable row level security;
  grant select on public.campaigns,public.campaign_members to authenticated;
  create policy membership_self on public.campaign_members for select to authenticated using (user_id=(select auth.uid()));
  create policy campaign_read on public.campaigns for select to authenticated using
    (dm_id=(select auth.uid()) or exists(select 1 from public.campaign_members m where m.campaign_id=campaigns.id and m.user_id=(select auth.uid())));
  create table public.campaign_records(id uuid primary key,campaign_id uuid references public.campaigns(id),kind text not null
    constraint campaign_records_kind_check check (kind in ('mission','atlas','codex','session','encounter','faction','consequence')),
    title text not null,revealed boolean default false,payload jsonb not null,updated_at timestamptz not null default now());
  alter table public.campaign_records enable row level security;
  grant select,insert,update,delete on public.campaign_records to authenticated;
  create policy dm_manage on public.campaign_records for all to authenticated using
    (exists(select 1 from public.campaigns c where c.id=campaign_records.campaign_id and c.dm_id=(select auth.uid())));
  create policy member_revealed on public.campaign_records for select to authenticated using (revealed and exists
    (select 1 from public.campaign_members m where m.campaign_id=campaign_records.campaign_id and m.user_id=(select auth.uid())));
  insert into public.campaign_records values ('${old}','${campaign}','encounter','Historic encounter',true,'{"format":"initiative-v026","opaque":"keep"}',now());
  insert into public.campaign_records values ('${foreignMission}','${other}','mission','Other mission',false,'{}',now());`);
const dir=path.join(__dirname,'../supabase/migrations');
for(const suffix of ['personal_sync_v021','campaign_party_v023','tactical_units_v025','combat_log_v027','tactical_management_v029','campaign_message_management_v029','encounter_log_v029','core_gameplay_v030']){
 const f=fs.readdirSync(dir).find(x=>x.endsWith('_'+suffix+'.sql'));await db.exec(fs.readFileSync(path.join(dir,f),'utf8'));
}
const q=(s,p=[])=>db.query(s,p);
const login=async uid=>{await db.exec('reset role;set role authenticated');await q("select set_config('request.jwt.claim.sub',$1,false)",[uid]);};
const roster=async c=>(await q('select * from public.campaign_reward_roster($1)',[c])).rows;
const own=async(id,c=campaign,enabled=true)=>(await q('select public.set_campaign_character($1,$2,$3) ok',[c,id,enabled])).rows[0].ok;
const add=(id,c,kind,title,payload,revealed=false)=>q('insert into public.campaign_records(id,campaign_id,kind,title,payload,revealed) values($1,$2,$3,$4,$5,$6)',[id,c,kind,title,JSON.stringify(payload),revealed]);
const del=id=>q('delete from public.campaign_records where id=$1 returning id',[id]);
const row=async id=>(await q('select * from public.campaign_records where id=$1',[id])).rows[0];
const edit=(id,p)=>q('update public.campaign_records set payload=$2 where id=$1 returning id',[id,JSON.stringify(p)]);
const archive=id=>q('update public.campaign_records set archived_at=now() where id=$1',[id]);
const personal=async()=>(await q('select revision,payload from public.personal_sync')).rows[0];
const createSync=(uid,chars,inventory={})=>q('insert into public.personal_sync values($1,1,$2)',[uid,JSON.stringify({format:1,character:chars,inventory})]);
const distribute=(m,awards,treasury={gold:0,loot:[]},c=campaign)=>q('select public.distribute_campaign_rewards($1,$2,$3,$4) result',[c,m,JSON.stringify(awards),JSON.stringify(treasury)]).then(r=>r.rows[0].result);
const score=(character,xp=10)=>({id:character,xp,gold:6,milestone:1,loot:[{name:'Ration',qty:2}]});
await login(player);await createSync(player,[{id:pc,name:'Scout',level:2,xp:9},{id:scratch,name:'Private backup',level:1}],
 {['character:'+pc]:{coins:[0,3,0,0,0],items:[{name:'Original',category:'Other',qty:1,equipped:false,notes:''}]}});
assert.equal(await own(pc),true);await assert.rejects(own(pc,other),/membership required/);
assert.deepEqual(await roster(campaign),[]); // ordinary players cannot enumerate others
await login(outsider);await createSync(outsider,[{id:otherPC,name:'Other'}]);assert.equal(await own(otherPC,other),true);
await assert.rejects(distribute(mission,[]),/Only this campaign DM/);
await login(dm);await createSync(dm,[{id:dmPC,name:'Medic'}]);await own(dmPC);
assert.deepEqual(await roster(campaign),[{id:dmPC,name:'Medic'},{id:pc,name:'Scout'}]);assert.deepEqual(await roster(other),[]);
assert.equal((await q('select * from public.personal_sync')).rows.length,1);
await assert.rejects(add(mission,campaign,'mission','Invalid roster',{party:[{id:otherPC,name:'Other'}]}),/campaign roster/);
const party=[{id:pc,name:'Scout'},{id:dmPC,name:'Medic'}];
const base={body:'Reclaim the bridge',status:'Active',party};
await add(mission,campaign,'mission','Bridge',base,true);
await assert.rejects(add(formation,campaign,'formation','Cross campaign',{format:'formation-v030',missionId:foreignMission,units:[]}),/mission in this campaign/);
await add(formation,campaign,'formation','Starting positions',{format:'formation-v030',missionId:mission,units:[{id:id(100),name:'Scout',side:'pc',characterId:pc,x:0,y:1}]},true);
await add(encounter,campaign,'encounter','Bridge encounter',{format:'initiative-v026',missionId:mission,formationId:formation,startedAt:'now',round:3,combatants:[]},true);
await add(empty,campaign,'encounter','Unused encounter',{format:'initiative-v026'},false);
assert.equal((await del(empty)).rows.length,0);
await archive(empty);assert.equal((await del(empty)).rows[0].id,empty);
await archive(formation);await assert.rejects(del(formation),/gameplay history/);
await login(player);
await q("insert into public.campaign_combat_log(campaign_id,context_id,kind,description) values($1,$2,'note','First turn')",[campaign,encounter]);
assert.equal((await edit(mission,{...base,status:'Canceled'})).rows.length,0);
await assert.rejects(add(id(200),campaign,'formation','Unauthorized',{format:'formation-v030',missionId:null,units:[]}),/row-level security/);
await assert.rejects(distribute(mission,[score(pc)]),/Only this campaign DM/);
await q('select * from public.campaign_reward_batches').then(r=>assert.equal(r.rows.length,0));
await login(dm);
await edit(encounter,{format:'initiative-v026',missionId:mission,formationId:formation,endedAt:'now',round:3,combatants:[]});
await assert.rejects(distribute(mission,[score(pc),score(dmPC,-4)]),/whole reward amounts/);
assert.equal((await personal()).revision,1);
await login(player);assert.equal((await personal()).revision,1);assert.equal((await personal()).payload.character[0].xp,9);
await login(dm);const awards=[score(pc),score(dmPC,11)],treasury={gold:30,loot:[{name:'Banner',qty:1}]};
const receipt=await distribute(mission,awards,treasury);assert.equal(receipt.mission_id,mission);
assert.deepEqual(await distribute(mission,awards,treasury),receipt);
await assert.rejects(distribute(mission,[score(pc,99)],treasury),/already been distributed/);
const shared=(await q('select coins,items from public.campaign_party')).rows[0];assert.equal(shared.coins[1],30);assert.equal(shared.items[0].name,'Banner');
assert.equal((await personal()).payload.character[0].xp,11);
await edit(mission,{...base,status:'Completed'});await archive(mission);
await assert.rejects(del(mission),/gameplay history|foreign key/);
await archive(encounter);await assert.rejects(del(encounter),/foreign key/);
assert.equal((await row(old)).payload.opaque,'keep');
await assert.rejects(q('delete from public.campaign_combat_log'),/permission denied/);
await add(aborted,campaign,'mission','Do not reward',{...base,status:'Canceled'});
await assert.rejects(distribute(aborted,awards,treasury),/active or completed/);
await archive(aborted);assert.equal((await del(aborted)).rows[0].id,aborted);
await login(player);
const paid=await personal();
assert.equal(paid.revision,2);assert.equal(paid.payload.character[0].level,3);assert.equal(paid.payload.character[0].xp,19);
assert.equal(paid.payload.inventory['character:'+pc].coins[1],9);assert.deepEqual(paid.payload.inventory['character:'+pc].items.map(i=>[i.name,i.qty]),[['Original',1],['Ration',2]]);
assert.equal(paid.payload.character[1].xp,undefined);assert.ok(paid.payload.rewardReceipts[mission]);
const {rewardReceipts,...stale}=paid.payload;
await assert.rejects(q('update public.personal_sync set revision=3,payload=$1',[JSON.stringify(stale)]),/keep newly issued rewards/);
await q('update public.personal_sync set revision=3,payload=$1',[JSON.stringify(paid.payload)]);
assert.equal(await own(pc,campaign,false),false);
await login(dm);assert.deepEqual(await roster(campaign),[{id:dmPC,name:'Medic'}]);
await login(outsider);assert.equal((await q('select * from public.campaign_reward_batches')).rows.length,0);
await db.exec('reset role;set role anon');await assert.rejects(roster(campaign),/permission denied/);
console.log('PGlite: verified mission/formation integrity, role/campaign separation, append-only logs, payout rollback/idempotency, inventory/treasury and sync receipts.');
}finally{await db.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
