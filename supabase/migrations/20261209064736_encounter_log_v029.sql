-- Optional non-cascading link: older historical entries stay unchanged even if
-- a DM later withdraws or removes the linked campaign record.
alter table public.campaign_combat_log add column context_id uuid;
create index combat_log_campaign_context_time_idx
  on public.campaign_combat_log(campaign_id,context_id,created_at desc,id);

grant insert (context_id) on public.campaign_combat_log to authenticated;

-- The original INSERT policy still enforces campaign membership and author.
-- Restrictive policy adds a second condition, so it cannot widen access.
create policy combat_log_context_guard on public.campaign_combat_log
  as restrictive for insert to authenticated
  with check (
    context_id is null or exists (
      select 1 from public.campaign_records r
      where r.id=campaign_combat_log.context_id
        and r.campaign_id=campaign_combat_log.campaign_id
        and r.revealed
        and (r.kind='session' or (r.kind='encounter' and r.payload->>'format'='initiative-v026'))
    )
  );
