-- Archive publication records without changing who can read an already-published record.
alter table public.campaign_records add column archived_at timestamptz;

-- A player's read and dismissal state is private. Global deletion only removes
-- the deleted message's personal visibility preferences, never other records.
create table public.campaign_message_state (
  user_id uuid not null default auth.uid() references auth.users(id),
  campaign_id uuid not null references public.campaigns(id),
  record_id uuid not null references public.campaign_records(id) on delete cascade,
  read_at timestamptz,
  dismissed_at timestamptz,
  primary key (user_id, record_id)
);
create index campaign_message_state_owner_campaign on public.campaign_message_state(user_id, campaign_id);
create index campaign_message_state_record on public.campaign_message_state(record_id);
alter table public.campaign_message_state enable row level security;
revoke all on public.campaign_message_state from public, anon, authenticated;
grant select on public.campaign_message_state to authenticated;
grant insert(campaign_id, record_id, read_at, dismissed_at) on public.campaign_message_state to authenticated;
grant update(read_at, dismissed_at) on public.campaign_message_state to authenticated;

-- The correlated record read uses the existing campaign_records RLS, so the owner
-- cannot read or set preferences for hidden drafts or other campaigns.
create policy campaign_message_state_read on public.campaign_message_state
 for select to authenticated using (
   user_id=(select auth.uid()) and exists (
     select 1 from public.campaign_records r
     where r.id=campaign_message_state.record_id and r.campaign_id=campaign_message_state.campaign_id
   )
 );
create policy campaign_message_state_insert on public.campaign_message_state
 for insert to authenticated with check (
   user_id=(select auth.uid()) and exists (
     select 1 from public.campaign_records r
     where r.id=campaign_message_state.record_id and r.campaign_id=campaign_message_state.campaign_id
   )
 );
create policy campaign_message_state_update on public.campaign_message_state
 for update to authenticated using (
   user_id=(select auth.uid()) and exists (
     select 1 from public.campaign_records r
     where r.id=campaign_message_state.record_id and r.campaign_id=campaign_message_state.campaign_id
   )
 ) with check (
   user_id=(select auth.uid()) and exists (
     select 1 from public.campaign_records r
     where r.id=campaign_message_state.record_id and r.campaign_id=campaign_message_state.campaign_id
   )
 );

-- Structured initiative encounters are ended/archived, not hard-deleted.
create policy structured_encounters_not_deleted on public.campaign_records
 as restrictive for delete to authenticated
 using (coalesce(payload->>'format','') <> 'initiative-v026');

-- The initiative format and owning campaign of an existing structured encounter
-- cannot be changed to bypass its archive-only lifecycle or move its log scope.
create function public.preserve_structured_encounter_v029()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.payload->>'format' = 'initiative-v026' and
    ((new.payload->>'format') is distinct from 'initiative-v026'
      or new.campaign_id is distinct from old.campaign_id
      or new.kind is distinct from old.kind) then
    raise exception 'A structured encounter cannot be converted or moved to another campaign.' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function public.preserve_structured_encounter_v029() from public, anon, authenticated;
create trigger preserve_structured_encounter_v029
before update of payload, campaign_id, kind on public.campaign_records
for each row execute function public.preserve_structured_encounter_v029();
