-- Preserve units, assignments, positions and orders when clearing a board.
alter table public.tactical_units
  add column archived_at timestamptz,
  add column archive_reason text,
  add constraint tactical_archive_state check (
    (archived_at is null and archive_reason is null) or
    (archived_at is not null and archive_reason is not null and
     archive_reason in ('removed','disbanded','board_reset'))
  );

grant update (archived_at,archive_reason) on public.tactical_units to authenticated;

create policy tactical_archive_owner_view on public.tactical_units
  as restrictive for select to authenticated
  using (archived_at is null or exists (
    select 1 from public.campaigns c
    where c.id=tactical_units.campaign_id and c.dm_id=(select auth.uid())
  ));

create function public.guard_tactical_unit_archive()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
  if tg_op = 'INSERT' then
    if new.archived_at is not null or new.archive_reason is not null then
      raise exception 'New tactical units must be active' using errcode='42501';
    end if;
    return new;
  end if;
  if new.revision <> old.revision + 1 then
    raise exception 'Tactical update must advance the current revision by one' using errcode='23514';
  end if;
  if old.archived_at is not null and (new.x,new.y,new.status,new.orders) is distinct from (old.x,old.y,old.status,old.orders) then
    raise exception 'Restore the unit before changing its position or orders' using errcode='42501';
  end if;
  if (new.archived_at is distinct from old.archived_at or new.archive_reason is distinct from old.archive_reason)
    and not exists (select 1 from public.campaigns c where c.id=old.campaign_id and c.dm_id=(select auth.uid())) then
      raise exception 'Only the campaign DM can archive or restore tactical units' using errcode='42501';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_tactical_unit_archive() from public,anon,authenticated;
create trigger tactical_unit_archive_guard before insert or update on public.tactical_units
for each row execute function public.guard_tactical_unit_archive();

create function public.clear_tactical_board(p_campaign uuid,p_confirmation text)
returns integer language plpgsql security invoker set search_path='' as $$
declare affected integer;
begin
  if p_confirmation is distinct from 'CLEAR BOARD' then
    raise exception 'Explicit board-clear confirmation required' using errcode='22023';
  end if;
  if not exists(select 1 from public.campaigns c where c.id=p_campaign and c.dm_id=(select auth.uid())) then
    raise exception 'Only the campaign DM can clear this board' using errcode='42501';
  end if;
  update public.tactical_units
  set archived_at=clock_timestamp(), archive_reason='board_reset', revision=revision+1
  where campaign_id=p_campaign and archived_at is null;
  get diagnostics affected = row_count;
  return affected;
end;
$$;
revoke all on function public.clear_tactical_board(uuid,text) from public,anon,authenticated;
grant execute on function public.clear_tactical_board(uuid,text) to authenticated;
