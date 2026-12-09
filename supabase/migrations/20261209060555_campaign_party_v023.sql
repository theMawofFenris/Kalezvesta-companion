create table public.campaign_party (
  campaign_id uuid primary key references public.campaigns(id),
  revision integer not null check (revision > 0),
  coins integer[] not null default array[0,0,0,0,0] check (
    array_ndims(coins) = 1 and cardinality(coins) = 5 and array_position(coins,null) is null
    and 0 <= all (coins) and 1000000000 >= all (coins)
  ),
  items jsonb not null default '[]'::jsonb check (
    jsonb_typeof(items) = 'array' and jsonb_array_length(items) <= 250 and octet_length(items::text) <= 262144
  )
);
alter table public.campaign_party enable row level security;
revoke all on public.campaign_party from public,anon,authenticated;
grant select,insert on public.campaign_party to authenticated;
grant update (revision,coins,items) on public.campaign_party to authenticated;
-- Only a campaign visible through its existing owner/membership RLS is shared with this user.
create policy party_campaign_read on public.campaign_party for select to authenticated
  using (exists(select 1 from public.campaigns c where c.id=campaign_party.campaign_id));
create policy party_campaign_create on public.campaign_party for insert to authenticated
  with check (revision=1 and exists(select 1 from public.campaigns c where c.id=campaign_party.campaign_id));
create policy party_campaign_write on public.campaign_party for update to authenticated
  using (exists(select 1 from public.campaigns c where c.id=campaign_party.campaign_id))
  with check (exists(select 1 from public.campaigns c where c.id=campaign_party.campaign_id));
