-- Staff-only operations used by the Counter dashboard.

create or replace function public.staff_set_barber_status(
  p_barber_id uuid,
  p_status public.barber_status_value
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_staff() then raise exception 'staff access required'; end if;
  insert into public.barber_status (barber_id, status, back_at)
  values (p_barber_id, p_status, null)
  on conflict (barber_id) do update
    set status = excluded.status, back_at = null, updated_at = now();
  return found;
end;
$$;

create or replace function public.staff_advance_queue(p_barber_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_entry_id uuid;
begin
  if not public.is_staff() then raise exception 'staff access required'; end if;

  select id into v_entry_id
  from public.queue_entries
  where barber_id = p_barber_id and status = 'in_service'
  order by queue_order, joined_at, id
  limit 1;

  if v_entry_id is not null then
    update public.queue_entries
    set status = 'done', completed_at = now()
    where id = v_entry_id;
  end if;

  update public.queue_entries
  set status = 'in_service'
  where id = (
    select id from public.queue_entries
    where barber_id = p_barber_id
      and status in ('waiting', 'heads_up_sent', 'confirm_asked', 'confirmed')
    order by queue_order, joined_at, id
    limit 1
  );

  return found;
end;
$$;

create or replace function public.staff_skip_queue_entry(p_entry_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_staff() then raise exception 'staff access required'; end if;
  update public.queue_entries
  set status = 'skipped', completed_at = now()
  where id = p_entry_id
    and status in ('waiting', 'heads_up_sent', 'confirm_asked', 'confirmed', 'in_service');
  return found;
end;
$$;

revoke all on function public.staff_set_barber_status(uuid, public.barber_status_value) from public;
grant execute on function public.staff_set_barber_status(uuid, public.barber_status_value) to authenticated;
revoke all on function public.staff_advance_queue(uuid) from public;
grant execute on function public.staff_advance_queue(uuid) to authenticated;
revoke all on function public.staff_skip_queue_entry(uuid) from public;
grant execute on function public.staff_skip_queue_entry(uuid) to authenticated;
