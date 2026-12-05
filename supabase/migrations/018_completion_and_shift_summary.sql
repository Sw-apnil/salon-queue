-- Store completion details and expose a staff-only end-of-day summary.

alter table public.queue_entries
  add column if not exists completed_amount numeric(10,2),
  add column if not exists completion_notes text;

do $$
begin
  alter table public.queue_entries
    add constraint queue_entries_completed_amount_check check (completed_amount is null or completed_amount >= 0);
exception when duplicate_object then null;
end $$;

create or replace function public.staff_complete_queue_entry(
  p_entry_id uuid,
  p_amount numeric,
  p_notes text default null
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_entry public.queue_entries;
begin
  if not public.is_staff() then raise exception 'staff access required'; end if;
  if p_amount is null or p_amount < 0 then raise exception 'Enter a valid amount'; end if;

  select * into v_entry
  from public.queue_entries
  where id = p_entry_id and status = 'in_service'
  for update;

  if not found then
    raise exception 'That customer is not currently in service';
  end if;

  update public.queue_entries
  set status = 'done',
      completed_at = now(),
      completed_amount = p_amount,
      completion_notes = nullif(trim(coalesce(p_notes, '')), '')
  where id = v_entry.id;

  update public.queue_entries
  set status = 'in_service'
  where id = (
    select id
    from public.queue_entries
    where barber_id = v_entry.barber_id
      and status in ('waiting', 'heads_up_sent', 'confirm_asked', 'confirmed')
    order by queue_order, joined_at, id
    limit 1
  );

  return true;
end;
$$;

create or replace function public.staff_get_today_summary()
returns table (
  barber_name text,
  services_completed bigint,
  total_amount numeric
)
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(b.name, 'Unassigned'), count(q.id), coalesce(sum(q.completed_amount), 0)
  from public.queue_entries q
  left join public.barbers b on b.id = q.barber_id
  where public.is_staff()
    and q.status = 'done'
    and q.completed_at >= ((now() at time zone 'Asia/Kolkata')::date at time zone 'Asia/Kolkata')
  group by b.name
  order by b.name;
$$;

revoke all on function public.staff_complete_queue_entry(uuid, numeric, text) from public;
grant execute on function public.staff_complete_queue_entry(uuid, numeric, text) to authenticated;
revoke all on function public.staff_get_today_summary() from public;
grant execute on function public.staff_get_today_summary() to authenticated;
