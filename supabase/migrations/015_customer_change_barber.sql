-- Let a waiting customer switch to another available barber without cutting the line.

create or replace function public.customer_change_barber(
  p_access_secret text,
  p_barber_id uuid default null
)
returns table (
  assigned_barber_id uuid,
  assigned_barber_name text
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_entry public.queue_entries;
  v_target_id uuid := p_barber_id;
  v_next_order bigint;
begin
  select * into v_entry
  from public.queue_entries
  where access_secret = p_access_secret
  for update;

  if not found or v_entry.status not in ('waiting', 'heads_up_sent', 'confirm_asked', 'confirmed') then
    raise exception 'Barber can only be changed while waiting';
  end if;

  if v_target_id is null then
    select b.id into v_target_id
    from public.barbers b
    left join public.barber_status bs on bs.barber_id = b.id
    where b.is_active = true
      and coalesce(bs.status, 'available'::public.barber_status_value) = 'available'
    order by coalesce((
      select sum(s.minutes)::bigint
      from public.queue_entries q
      join public.services s on s.id = q.service_id
      where q.barber_id = b.id
        and q.status in ('waiting', 'heads_up_sent', 'confirm_asked', 'confirmed', 'in_service')
    ), 0), b.name
    limit 1;
  else
    perform 1 from public.barbers where id = v_target_id and is_active = true for update;
    if not found or not exists (
      select 1
      from public.barbers b
      left join public.barber_status bs on bs.barber_id = b.id
      where b.id = v_target_id
        and b.is_active = true
        and coalesce(bs.status, 'available'::public.barber_status_value) = 'available'
    ) then
      raise exception 'That barber is not available right now';
    end if;
  end if;

  if v_target_id is null then
    raise exception 'No barber is available right now';
  end if;

  select coalesce(max(queue_order), 0) + 1 into v_next_order
  from public.queue_entries
  where barber_id = v_target_id
    and status in ('waiting', 'heads_up_sent', 'confirm_asked', 'confirmed', 'in_service');

  update public.queue_entries
  set barber_id = v_target_id,
      queue_order = v_next_order
  where id = v_entry.id;

  return query
  select b.id, b.name
  from public.barbers b
  where b.id = v_target_id;
end;
$$;

revoke all on function public.customer_change_barber(text, uuid) from public;
grant execute on function public.customer_change_barber(text, uuid) to anon, authenticated;
