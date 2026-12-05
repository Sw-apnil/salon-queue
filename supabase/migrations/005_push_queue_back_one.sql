-- Stable ordering for active queue entries.
-- This lets us move one customer without changing the original join time.

alter table public.queue_entries
  add column if not exists queue_order bigint;

with ranked_entries as (
  select
    id,
    row_number() over (
      partition by barber_id
      order by joined_at, id
    )::bigint as next_order
  from public.queue_entries
  where status in ('waiting', 'heads_up_sent', 'confirm_asked', 'confirmed', 'in_service')
)
update public.queue_entries q
set queue_order = ranked_entries.next_order
from ranked_entries
where q.id = ranked_entries.id;

create unique index if not exists queue_entries_active_barber_order
  on public.queue_entries (barber_id, queue_order)
  where status in ('waiting', 'heads_up_sent', 'confirm_asked', 'confirmed', 'in_service');

create or replace function public.assign_queue_order()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.queue_order is null
     and new.status in ('waiting', 'heads_up_sent', 'confirm_asked', 'confirmed', 'in_service') then
    perform 1 from public.barbers where id = new.barber_id for update;
    select coalesce(max(q.queue_order), 0) + 1
      into new.queue_order
    from public.queue_entries q
    where q.barber_id = new.barber_id
      and q.status in ('waiting', 'heads_up_sent', 'confirm_asked', 'confirmed', 'in_service');
  end if;
  return new;
end;
$$;

drop trigger if exists queue_entries_assign_order on public.queue_entries;
create trigger queue_entries_assign_order
before insert on public.queue_entries
for each row execute function public.assign_queue_order();

create or replace function public.push_queue_entry_back_one(p_access_secret text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_current public.queue_entries;
  v_next public.queue_entries;
  v_temp_order bigint;
begin
  select * into v_current
  from public.queue_entries
  where access_secret = p_access_secret
    and status in ('waiting', 'heads_up_sent', 'confirm_asked', 'confirmed', 'in_service')
  for update;

  if not found then
    return false;
  end if;

  select * into v_next
  from public.queue_entries
  where barber_id = v_current.barber_id
    and status in ('waiting', 'heads_up_sent', 'confirm_asked', 'confirmed', 'in_service')
    and queue_order > v_current.queue_order
  order by queue_order
  limit 1
  for update;

  if not found then
    return false;
  end if;

  select coalesce(max(queue_order), 0) + 1 into v_temp_order
  from public.queue_entries;

  update public.queue_entries set queue_order = v_temp_order where id = v_current.id;
  update public.queue_entries set queue_order = v_current.queue_order where id = v_next.id;
  update public.queue_entries set queue_order = v_next.queue_order where id = v_current.id;

  return true;
end;
$$;

revoke all on function public.push_queue_entry_back_one(text) from public;
grant execute on function public.push_queue_entry_back_one(text) to anon, authenticated;

-- Rebuild the position calculation to use the stable queue order.
create or replace function public.get_queue_position(p_access_secret text)
returns table (
  queue_position integer,
  estimated_wait_minutes integer
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not exists (
    select 1 from public.queue_entries current_entry
    where current_entry.access_secret = p_access_secret
      and current_entry.status in ('waiting', 'heads_up_sent', 'confirm_asked', 'confirmed', 'in_service')
  ) then
    return;
  end if;

  return query
  select count(ahead.id)::integer + 1,
         coalesce(sum(ahead_service.minutes), 0)::integer
  from public.queue_entries current_entry
  left join public.queue_entries ahead
    on ahead.barber_id = current_entry.barber_id
   and ahead.status in ('waiting', 'heads_up_sent', 'confirm_asked', 'confirmed', 'in_service')
   and ahead.queue_order < current_entry.queue_order
  left join public.services ahead_service on ahead_service.id = ahead.service_id
  where current_entry.access_secret = p_access_secret
    and current_entry.status in ('waiting', 'heads_up_sent', 'confirm_asked', 'confirmed', 'in_service');
end;
$$;

revoke all on function public.get_queue_position(text) from public;
grant execute on function public.get_queue_position(text) to anon, authenticated;
