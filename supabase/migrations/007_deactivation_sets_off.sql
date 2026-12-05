-- A deactivated barber must never remain operationally available.
insert into public.barber_status (barber_id, status, back_at)
select id, 'off', null
from public.barbers
where is_active = false
on conflict (barber_id) do update
  set status = 'off', back_at = null, updated_at = now();

create or replace function public.owner_set_barber_active(p_barber_id uuid, p_is_active boolean)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_owner() then raise exception 'owner access required'; end if;

  update public.barbers
  set is_active = p_is_active
  where id = p_barber_id;

  if found and not p_is_active then
    insert into public.barber_status (barber_id, status, back_at)
    values (p_barber_id, 'off', null)
    on conflict (barber_id) do update
      set status = 'off', back_at = null, updated_at = now();
  end if;

  return found;
end;
$$;

revoke all on function public.owner_set_barber_active(uuid, boolean) from public;
grant execute on function public.owner_set_barber_active(uuid, boolean) to authenticated;
