create table public.campaign_combat_log (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns(id),
  author_id uuid not null default auth.uid() references auth.users(id),
  kind text not null check (kind in ('roll','note')),
  description text not null default '' check (char_length(description)<=500),
  roll jsonb,
  created_at timestamptz not null default now(),
  check ((kind='note' and roll is null and char_length(btrim(description))>0) or
    (kind='roll' and roll is not null and jsonb_typeof(roll)='object'
     and roll ?& array['expression','values','total'] and jsonb_typeof(roll->'expression')='string'
     and jsonb_typeof(roll->'values')='array' and jsonb_array_length(roll->'values') between 1 and 50
     and jsonb_typeof(roll->'total')='number' and octet_length(roll::text)<2048))
);
create index combat_log_campaign_time_idx on public.campaign_combat_log(campaign_id,created_at desc,id);
alter table public.campaign_combat_log enable row level security;
revoke all on public.campaign_combat_log from public,anon,authenticated;
grant select on public.campaign_combat_log to authenticated;
grant insert(campaign_id,kind,description,roll) on public.campaign_combat_log to authenticated;
create policy combat_log_members_read on public.campaign_combat_log for select to authenticated
 using (exists(select 1 from public.campaigns c where c.id=campaign_combat_log.campaign_id));
create policy combat_log_members_append on public.campaign_combat_log for insert to authenticated
 with check (author_id=(select auth.uid()) and exists(select 1 from public.campaigns c where c.id=campaign_combat_log.campaign_id));
