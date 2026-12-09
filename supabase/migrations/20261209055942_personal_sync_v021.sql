create table public.personal_sync (
  user_id uuid primary key references auth.users(id),
  revision integer not null check (revision > 0),
  payload jsonb not null check (
    jsonb_typeof(payload) = 'object'
    and payload ?& array['format', 'character', 'inventory']
    and payload -> 'format' = '1'::jsonb
    and jsonb_typeof(payload -> 'character') = 'array'
    and jsonb_typeof(payload -> 'inventory') = 'object'
    and octet_length(payload::text) <= 1048576
  )
);

alter table public.personal_sync enable row level security;
revoke all on public.personal_sync from public, anon, authenticated;
grant select, insert on public.personal_sync to authenticated;
grant update (revision, payload) on public.personal_sync to authenticated;

create policy personal_sync_read on public.personal_sync
  for select to authenticated using ((select auth.uid()) = user_id);
create policy personal_sync_insert on public.personal_sync
  for insert to authenticated with check ((select auth.uid()) = user_id and revision = 1);
create policy personal_sync_update on public.personal_sync
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
