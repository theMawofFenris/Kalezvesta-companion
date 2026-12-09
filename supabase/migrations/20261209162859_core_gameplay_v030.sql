-- Core gameplay. Existing tactical rows, personal snapshots and log rows are not rewritten.
alter table public.campaign_records drop constraint campaign_records_kind_check;
alter table public.campaign_records add constraint campaign_records_kind_check
  check (kind in ('mission','atlas','codex','session','encounter','faction','consequence','formation'));
drop policy structured_encounters_not_deleted on public.campaign_records;
create policy workflow_archived_only_delete on public.campaign_records
  as restrictive for delete to authenticated using (
    (kind not in ('mission','formation') and coalesce(payload->>'format','') <> 'initiative-v026') or archived_at is not null
  );
-- New linked history cannot become orphaned. NOT VALID leaves any previously unlinked history untouched.
create index combat_log_context_reference_v030 on public.campaign_combat_log(context_id) where context_id is not null;
alter table public.campaign_combat_log add constraint combat_log_context_reference_v030
  foreign key (context_id) references public.campaign_records(id) on delete restrict not valid;

create table public.campaign_reward_roster_optin (
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  character_id uuid not null,
  user_id uuid not null references auth.users(id),
  primary key(campaign_id,character_id)
);
create index campaign_reward_roster_owner_v030 on public.campaign_reward_roster_optin(user_id,campaign_id);
alter table public.campaign_reward_roster_optin enable row level security;
revoke all on public.campaign_reward_roster_optin from public,anon,authenticated;
grant select on public.campaign_reward_roster_optin to authenticated;
create policy read_own_campaign_optins on public.campaign_reward_roster_optin for select to authenticated
  using (user_id=(select auth.uid()) and exists(select 1 from public.campaigns c where c.id=campaign_id));

create table public.campaign_reward_batches (
  mission_id uuid primary key references public.campaign_records(id) on delete restrict,
  campaign_id uuid not null references public.campaigns(id) on delete restrict,
  awards jsonb not null, treasury jsonb not null,
  created_by uuid not null references auth.users(id), created_at timestamptz not null default now()
);
create index campaign_reward_batches_campaign_v030 on public.campaign_reward_batches(campaign_id);
alter table public.campaign_reward_batches enable row level security;
revoke all on public.campaign_reward_batches from public,anon,authenticated;
grant select on public.campaign_reward_batches to authenticated;
create policy dm_read_campaign_rewards on public.campaign_reward_batches for select to authenticated
  using (exists(select 1 from public.campaigns c where c.id=campaign_id and c.dm_id=(select auth.uid())));

create function campaign_private.set_campaign_character_v030(p_campaign uuid,p_character uuid,p_enabled boolean)
returns boolean language plpgsql security definer set search_path='' as $$
declare uid uuid := auth.uid();
begin
  if uid is null or not exists(select 1 from public.campaigns c where c.id=p_campaign and
    (c.dm_id=uid or exists(select 1 from public.campaign_members m where m.campaign_id=c.id and m.user_id=uid))) then
    raise exception 'Campaign membership required' using errcode='42501';
  end if;
  if not p_enabled then
    delete from public.campaign_reward_roster_optin where campaign_id=p_campaign and character_id=p_character and user_id=uid;
    return false;
  end if;
  if not exists(select 1 from public.personal_sync s cross join lateral jsonb_array_elements(s.payload->'character') ch
    where s.user_id=uid and ch->>'id'=p_character::text and coalesce(ch->>'archivedAt','')=''
      and length(btrim(ch->>'name')) between 1 and 150) then
    raise exception 'Sync a named, active character before adding it to a campaign' using errcode='23514';
  end if;
  insert into public.campaign_reward_roster_optin values(p_campaign,p_character,uid)
    on conflict (campaign_id,character_id) do nothing;
  if not exists(select 1 from public.campaign_reward_roster_optin where campaign_id=p_campaign and character_id=p_character and user_id=uid)
    then raise exception 'This character ID is already registered in this campaign' using errcode='23505'; end if;
  return true;
end $$;

create function campaign_private.campaign_reward_roster_v030(p_campaign uuid)
returns table(id uuid,name text) language sql stable security definer set search_path='' as $$
  select distinct o.character_id, ch->>'name'
  from public.campaign_reward_roster_optin o join public.campaigns c on c.id=o.campaign_id
  join public.personal_sync s on s.user_id=o.user_id
  cross join lateral jsonb_array_elements(s.payload->'character') ch
  where c.id=p_campaign and c.dm_id=auth.uid()
    and (o.user_id=c.dm_id or exists(select 1 from public.campaign_members m where m.campaign_id=c.id and m.user_id=o.user_id))
    and ch->>'id'=o.character_id::text and coalesce(ch->>'archivedAt','')=''
    and length(btrim(ch->>'name')) between 1 and 150
  order by 2,1
$$;

create function campaign_private.reward_number_v030(value jsonb, maximum integer)
returns integer language plpgsql immutable set search_path='' as $$
begin
  if jsonb_typeof(value) is distinct from 'number' or value::text !~ '^[0-9]{1,10}$'
    or value::numeric>maximum then raise exception 'Use whole reward amounts within the allowed range' using errcode='23514'; end if;
  return value::integer;
end $$;

create function campaign_private.reward_loot_v030(loots jsonb, is_shared boolean, mission_title text)
returns jsonb language plpgsql set search_path='' as $$
declare item jsonb; n integer; result jsonb:='[]';
begin
  if jsonb_typeof(loots) is distinct from 'array' or jsonb_array_length(loots)>20 then
    raise exception 'Provide up to 20 loot entries per destination' using errcode='23514'; end if;
  for item in select value from jsonb_array_elements(loots) loop
    n:=campaign_private.reward_number_v030(item->'qty',100000);
    if n=0 or jsonb_typeof(item->'name') is distinct from 'string' or length(btrim(item->>'name')) not between 1 and 100 then
      raise exception 'Loot requires a name and a positive quantity' using errcode='23514'; end if;
    result:=result||jsonb_build_array(jsonb_build_object('name',btrim(item->>'name'),'qty',n,'notes','Mission reward: '||left(mission_title,150))
      ||case when is_shared then jsonb_build_object('id',gen_random_uuid()) else '{"category":"Other","equipped":false}'::jsonb end);
  end loop;
  return result;
end $$;

create function campaign_private.guard_reward_sync_v030()
returns trigger language plpgsql set search_path='' as $$
begin
  if current_user in ('anon','authenticated') and
    ((case when TG_OP='INSERT' then null else OLD.payload->'rewardReceipts' end) is distinct from NEW.payload->'rewardReceipts'
     or (TG_OP='UPDATE' and OLD.payload ? 'rewardReceipts' and NEW.revision<>OLD.revision+1)) then
    raise exception 'Reload this account to keep newly issued rewards' using errcode='23514';
  end if;
  return NEW;
end $$;
create trigger keep_reward_receipts_v030 before insert or update on public.personal_sync
  for each row execute function campaign_private.guard_reward_sync_v030();

create function campaign_private.distribute_campaign_rewards_v030(p_campaign uuid,p_mission uuid,p_awards jsonb,p_treasury jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); mission public.campaign_records%rowtype; receipt public.campaign_reward_batches%rowtype;
  award jsonb; roster_id uuid; target_user uuid; snap public.personal_sync%rowtype; c jsonb; i integer; key text;
  xp integer; gp integer; levelups integer; treasury_gp integer; old_num integer; additions jsonb;
  inv jsonb; party_additions jsonb; party_row public.campaign_party%rowtype; any_value boolean:=false; seen uuid[]:='{}';
begin
  if uid is null or not exists(select 1 from public.campaigns where id=p_campaign and dm_id=uid)
    then raise exception 'Only this campaign DM can distribute rewards' using errcode='42501'; end if;
  select * into mission from public.campaign_records where id=p_mission and campaign_id=p_campaign and kind='mission' for update;
  if not found then raise exception 'Mission is not in this campaign' using errcode='23503'; end if;
  select * into receipt from public.campaign_reward_batches where mission_id=p_mission;
  if found then
    if receipt.awards=p_awards and receipt.treasury=p_treasury then
      return jsonb_build_object('mission_id',receipt.mission_id,'created_at',receipt.created_at);
    end if;
    raise exception 'Rewards have already been distributed for this mission' using errcode='23505';
  end if;
  if mission.archived_at is not null or lower(coalesce(mission.payload->>'status','active')) not in ('active','completed')
    then raise exception 'Only active or completed missions can issue rewards' using errcode='23514'; end if;
  if jsonb_typeof(p_awards) is distinct from 'array' or jsonb_array_length(p_awards)>20
    or jsonb_typeof(p_treasury) is distinct from 'object' or octet_length(p_awards::text||p_treasury::text)>65536
    then raise exception 'Invalid reward batch' using errcode='23514'; end if;
  treasury_gp:=campaign_private.reward_number_v030(p_treasury->'gold',100000000);
  party_additions:=campaign_private.reward_loot_v030(p_treasury->'loot',true,mission.title);
  any_value:=treasury_gp>0 or jsonb_array_length(party_additions)>0;
  -- Lock private account snapshots in the same order across different campaign payouts.
  perform 1 from public.personal_sync s where s.user_id in (
    select o.user_id from public.campaign_reward_roster_optin o join jsonb_array_elements(p_awards) a
    on o.character_id::text=a->>'id' where o.campaign_id=p_campaign
  ) order by s.user_id for update;
  for award in select value from jsonb_array_elements(p_awards) loop
    roster_id:=(award->>'id')::uuid;
    if roster_id is null or roster_id=any(seen) or not exists(
      select 1 from jsonb_array_elements(case when jsonb_typeof(mission.payload->'party')='array' then mission.payload->'party' else '[]' end) a
      where a->>'id'=roster_id::text) then raise exception 'Reward recipients must be distinct characters assigned to this mission' using errcode='23514'; end if;
    seen:=array_append(seen,roster_id);
    select o.user_id into target_user from public.campaign_reward_roster_optin o
      where o.campaign_id=p_campaign and o.character_id=roster_id and
      (o.user_id=uid or exists(select 1 from public.campaign_members m where m.campaign_id=p_campaign and m.user_id=o.user_id))
      for key share of o;
    if not found then raise exception 'A recipient is no longer enrolled in this campaign' using errcode='42501'; end if;
    if target_user<>uid then
      perform 1 from public.campaign_members m where m.campaign_id=p_campaign and m.user_id=target_user for key share;
      if not found then raise exception 'A recipient left this campaign' using errcode='42501'; end if;
    end if;
    select * into snap from public.personal_sync where user_id=target_user for update;
    if not found then raise exception 'A recipient has no synced character' using errcode='23514'; end if;
    select (ordinality-1)::integer,value into i,c from jsonb_array_elements(snap.payload->'character') with ordinality
      where value->>'id'=roster_id::text and coalesce(value->>'archivedAt','')='';
    if not found then raise exception 'A recipient no longer has an active synced character' using errcode='23514'; end if;
    xp:=campaign_private.reward_number_v030(award->'xp',100000000);
    gp:=campaign_private.reward_number_v030(award->'gold',100000000);
    levelups:=campaign_private.reward_number_v030(award->'milestone',1);
    additions:=campaign_private.reward_loot_v030(award->'loot',false,mission.title);
    if xp=0 and gp=0 and levelups=0 and jsonb_array_length(additions)=0 then continue; end if;
    any_value:=true;
    if xp>0 then
      old_num:=campaign_private.reward_number_v030(coalesce(c->'xp','0'),1000000000);
      c:=jsonb_set(c,'{xp}',to_jsonb(old_num+xp));
    end if;
    if levelups>0 then
      old_num:=campaign_private.reward_number_v030(coalesce(c->'level','1'),999);
      if old_num>=999 then raise exception 'Character level is already at the supported maximum' using errcode='23514'; end if;
      c:=jsonb_set(c,'{level}',to_jsonb(old_num+levelups));
    end if;
    snap.payload:=jsonb_set(snap.payload,array['character',i::text],c);
    if gp>0 or jsonb_array_length(additions)>0 then
      key:='character:'||roster_id::text;
      inv:=coalesce(snap.payload->'inventory'->key,'{"coins":[0,0,0,0,0],"items":[]}');
      if jsonb_typeof(inv->'coins') is distinct from 'array' or jsonb_array_length(inv->'coins')<>5
        or jsonb_typeof(inv->'items') is distinct from 'array' then
        raise exception 'A recipient inventory needs recovery before payout' using errcode='23514'; end if;
      if gp>0 then
        old_num:=campaign_private.reward_number_v030(inv->'coins'->1,1000000000);
        inv:=jsonb_set(inv,'{coins,1}',to_jsonb(old_num+gp));
      end if;
      inv:=jsonb_set(inv,'{items}',(inv->'items')||additions);
      snap.payload:=jsonb_set(snap.payload,array['inventory',key],inv);
    end if;
    snap.payload:=jsonb_set(snap.payload,'{rewardReceipts}',coalesce(snap.payload->'rewardReceipts','{}')
      ||jsonb_build_object(p_mission::text,true));
    update public.personal_sync set revision=snap.revision+1,payload=snap.payload where user_id=target_user;
  end loop;
  if not any_value then raise exception 'No rewards to distribute' using errcode='23514'; end if;
  if treasury_gp>0 or jsonb_array_length(party_additions)>0 then
    insert into public.campaign_party(campaign_id,revision) values(p_campaign,1) on conflict do nothing;
    select * into party_row from public.campaign_party where campaign_id=p_campaign for update;
    party_row.coins[2]:=party_row.coins[2]+treasury_gp;
    update public.campaign_party set revision=party_row.revision+1,coins=party_row.coins,items=party_row.items||party_additions
      where campaign_id=p_campaign;
  end if;
  insert into public.campaign_reward_batches(mission_id,campaign_id,awards,treasury,created_by)
    values(p_mission,p_campaign,p_awards,p_treasury,uid) returning * into receipt;
  return jsonb_build_object('mission_id',receipt.mission_id,'created_at',receipt.created_at);
end $$;

-- Keep elevated implementations in the existing non-API schema. Public RPCs run as invokers.
create function public.set_campaign_character(p_campaign uuid,p_character uuid,p_enabled boolean)
returns boolean language sql security invoker set search_path='' as $$
  select campaign_private.set_campaign_character_v030(p_campaign,p_character,p_enabled)
$$;
create function public.campaign_reward_roster(p_campaign uuid)
returns table(id uuid,name text) language sql stable security invoker set search_path='' as $$
  select * from campaign_private.campaign_reward_roster_v030(p_campaign)
$$;
create function public.distribute_campaign_rewards(p_campaign uuid,p_mission uuid,p_awards jsonb,p_treasury jsonb)
returns jsonb language sql security invoker set search_path='' as $$
  select campaign_private.distribute_campaign_rewards_v030(p_campaign,p_mission,p_awards,p_treasury)
$$;
revoke all on function campaign_private.set_campaign_character_v030(uuid,uuid,boolean),campaign_private.campaign_reward_roster_v030(uuid),
  campaign_private.reward_number_v030(jsonb,integer),campaign_private.reward_loot_v030(jsonb,boolean,text),
  campaign_private.guard_reward_sync_v030(),campaign_private.distribute_campaign_rewards_v030(uuid,uuid,jsonb,jsonb),
  public.set_campaign_character(uuid,uuid,boolean),public.campaign_reward_roster(uuid),
  public.distribute_campaign_rewards(uuid,uuid,jsonb,jsonb) from public,anon,authenticated;
grant usage on schema campaign_private to authenticated;
grant execute on function campaign_private.set_campaign_character_v030(uuid,uuid,boolean),campaign_private.campaign_reward_roster_v030(uuid),
  campaign_private.distribute_campaign_rewards_v030(uuid,uuid,jsonb,jsonb),public.set_campaign_character(uuid,uuid,boolean),
  public.campaign_reward_roster(uuid),public.distribute_campaign_rewards(uuid,uuid,jsonb,jsonb) to authenticated;

-- Linked gameplay records cannot silently change identity or leave dangling associations.
create index campaign_record_mission_link_v030 on public.campaign_records(campaign_id,(payload->>'missionId'))
  where payload ? 'missionId';
create index campaign_record_formation_link_v030 on public.campaign_records(campaign_id,(payload->>'formationId'))
  where payload ? 'formationId';

create function campaign_private.guard_gameplay_record_v030()
returns trigger language plpgsql set search_path='' as $$
declare mission text; formation text; link public.campaign_records%rowtype; party jsonb; member jsonb; seen uuid[]:='{}'; cid uuid;
  units jsonb; spot text; spots text[]:='{}'; pc_ids uuid[]:='{}'; placed_id uuid;
begin
  if TG_OP='DELETE' then
    if (OLD.kind='mission' and exists(select 1 from public.campaign_records r where r.campaign_id=OLD.campaign_id and r.payload ? 'missionId'
       and r.payload->>'missionId'=OLD.id::text and r.id<>OLD.id))
       or (OLD.kind='formation' and exists(select 1 from public.campaign_records r where r.campaign_id=OLD.campaign_id and r.payload ? 'formationId'
       and r.payload->>'formationId'=OLD.id::text and r.id<>OLD.id)) then
      raise exception 'This record is linked to gameplay history. Keep it archived.' using errcode='23503';
    end if;
    return OLD;
  end if;
  if TG_OP='UPDATE' and OLD.kind in ('mission','formation') and
    (OLD.kind<>NEW.kind or OLD.campaign_id<>NEW.campaign_id or OLD.id<>NEW.id) then
    raise exception 'Mission and formation identity cannot be changed' using errcode='23514';
  end if;
  if NEW.kind='mission' and NEW.payload ? 'party'
    and (TG_OP='INSERT' or NEW.payload->'party' is distinct from OLD.payload->'party') then
    party:=NEW.payload->'party';
    if jsonb_typeof(party) is distinct from 'array' or jsonb_array_length(party)>20 then
      raise exception 'Choose up to 20 active characters for a mission' using errcode='23514'; end if;
    for member in select value from jsonb_array_elements(party) loop
      cid:=(member->>'id')::uuid;
      if cid is null or cid=any(seen) or jsonb_typeof(member->'name') is distinct from 'string'
         or not exists(select 1 from campaign_private.campaign_reward_roster_v030(NEW.campaign_id) r where r.id=cid and r.name=member->>'name')
      then raise exception 'Choose distinct, active characters from this campaign roster' using errcode='23514'; end if;
      seen:=array_append(seen,cid);
    end loop;
  end if;
  if NEW.kind='formation' then
    units:=NEW.payload->'units';
    if (NEW.payload->>'format') is distinct from 'formation-v030'
       or jsonb_typeof(units) is distinct from 'array' or jsonb_array_length(units)>20
       or length(btrim(NEW.title)) not between 1 and 100 then
      raise exception 'Invalid formation or formation name' using errcode='23514'; end if;
    seen:='{}';
    for member in select value from jsonb_array_elements(units) loop
      cid:=(member->>'id')::uuid;
      placed_id:=(member->>'characterId')::uuid;
      spot:=(member->>'x')||','||(member->>'y');
      if cid is null or cid=any(seen) or jsonb_typeof(member->'name') is distinct from 'string'
        or length(btrim(member->>'name')) not between 1 and 100
        or coalesce(member->>'side','') not in ('pc','ally','enemy')
        or jsonb_typeof(member->'x') is distinct from 'number' or (member->>'x') !~ '^[0-4]$'
        or jsonb_typeof(member->'y') is distinct from 'number' or (member->>'y') !~ '^[0-3]$'
        or spot=any(spots)
        or (placed_id is not null and (member->>'side'<>'pc' or placed_id=any(pc_ids))) then
        raise exception 'Units require unique IDs, party characters and in-bounds starting cells' using errcode='23514';
      end if;
      seen:=array_append(seen,cid);spots:=array_append(spots,spot);
      if placed_id is not null then pc_ids:=array_append(pc_ids,placed_id);end if;
    end loop;
  end if;
  if NEW.kind='formation' or (NEW.kind='encounter' and NEW.payload->>'format'='initiative-v026') then
    mission:=((NEW.payload->>'missionId')::uuid)::text;
    formation:=((NEW.payload->>'formationId')::uuid)::text;
    if mission is not null then NEW.payload:=jsonb_set(NEW.payload,'{missionId}',to_jsonb(mission));end if;
    if formation is not null then NEW.payload:=jsonb_set(NEW.payload,'{formationId}',to_jsonb(formation));end if;
    if mission is not null and (TG_OP='INSERT' or mission is distinct from (OLD.payload->>'missionId')) then
      select * into link from public.campaign_records r where r.id=mission::uuid and r.kind='mission'
        and r.campaign_id=NEW.campaign_id and r.archived_at is null for key share;
      if not found then raise exception 'Select an active mission in this campaign' using errcode='23503'; end if;
    end if;
    if NEW.kind='encounter' and formation is not null and (TG_OP='INSERT' or formation is distinct from (OLD.payload->>'formationId')
       or mission is distinct from (OLD.payload->>'missionId')) then
      select * into link from public.campaign_records r where r.id=formation::uuid and r.kind='formation'
        and r.campaign_id=NEW.campaign_id and r.archived_at is null for key share;
      if not found or ((link.payload->>'missionId') is not null and (link.payload->>'missionId') is distinct from mission) then
        raise exception 'Select an available formation for this mission and campaign' using errcode='23503';
      end if;
    end if;
  end if;
  return NEW;
end $$;
-- Invoker trigger needs a granted private roster function (it checks the caller is DM).
revoke all on function campaign_private.guard_gameplay_record_v030() from public,anon,authenticated;
create trigger guard_gameplay_record_v030 before insert or update or delete on public.campaign_records
  for each row execute function campaign_private.guard_gameplay_record_v030();
