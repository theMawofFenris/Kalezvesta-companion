create table public.tactical_units (
 id uuid primary key default gen_random_uuid(),
 campaign_id uuid not null references public.campaigns(id),
 assigned_to uuid references auth.users(id),
 label text not null check (char_length(btrim(label)) between 1 and 80),
 x integer not null default 0 check (x between 0 and 7),
 y integer not null default 0 check (y between 0 and 7),
 status text not null default 'Ready' check (status in ('Ready','Wounded','Fallen','Missing')),
 orders text not null default '' check (char_length(orders)<=280),
 revision integer not null default 1 check (revision>0)
);
create index tactical_units_campaign_idx on public.tactical_units(campaign_id);
alter table public.tactical_units enable row level security;
revoke all on public.tactical_units from public,anon,authenticated;
grant select,insert on public.tactical_units to authenticated;
grant update (x,y,status,orders,revision) on public.tactical_units to authenticated;
create policy tactical_units_view on public.tactical_units for select to authenticated
  using (exists(select 1 from public.campaigns c where c.id=tactical_units.campaign_id));
create policy tactical_units_create on public.tactical_units for insert to authenticated
  with check (
    revision=1 and exists(select 1 from public.campaigns c where c.id=tactical_units.campaign_id and c.dm_id=(select auth.uid()))
    and (assigned_to is null or assigned_to=(select auth.uid()) or exists(
      select 1 from public.campaign_members m where m.campaign_id=tactical_units.campaign_id and m.user_id=tactical_units.assigned_to))
  );
create policy tactical_units_control on public.tactical_units for update to authenticated
  using (exists(select 1 from public.campaigns c where c.id=tactical_units.campaign_id
    and (c.dm_id=(select auth.uid()) or tactical_units.assigned_to=(select auth.uid()))))
  with check (exists(select 1 from public.campaigns c where c.id=tactical_units.campaign_id
    and (c.dm_id=(select auth.uid()) or tactical_units.assigned_to=(select auth.uid()))));
