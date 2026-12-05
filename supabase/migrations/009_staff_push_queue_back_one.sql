-- Allow authenticated staff to move a waiting customer back exactly one position.
-- The customer is never sent to the end of the queue.

create or replace function public.staff_push_queue_entry_back_one(p_entry_id uuid)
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
  if not public.is_staff() then
    raise exception using errcode = '42501', message = 'Staff access required';
  end if;

  select * into v_current
  from public.queue_entries
  where id = p_entry_id
    and status in ('waiting', 'heads_up_sent', 'confirm_asked', 'confirmed')
  for update;

  if not found then
    return false;
  end if;

  select * into v_next
  from public.queue_entries
  where barber_id = v_current.barber_id
    and status in ('waiting', 'heads_up_sent', 'confirm_asked', 'confirmed')
    and queue_order > v_current.queue_order
  order by queue_order
  limit 1
  for update;

  if not found then
    return false;
  end if;

  select coalesce(max(queue_order), 0) + 1
    into v_temp_order
  from public.queue_entries;

  update public.queue_entries set queue_order = v_temp_order where id = v_current.id;
  update public.queue_entries set queue_order = v_current.queue_order where id = v_next.id;
  update public.queue_entries set queue_order = v_next.queue_order where id = v_current.id;

  return true;
end;
$$;

revoke all on function public.staff_push_queue_entry_back_one(uuid) from public;
grant execute on function public.staff_push_queue_entry_back_one(uuid) to authenticated;
