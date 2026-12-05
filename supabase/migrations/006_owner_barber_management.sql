-- Owner-only barber management.

create or replace function public.is_owner()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.staff
    where user_id = auth.uid() and role = 'owner'
  );
$$;

drop policy if exists barbers_staff_all on public.barbers;
drop policy if exists barber_status_staff_all on public.barber_status;

create policy barbers_staff_read on public.barbers
  for select using (public.is_staff());
create policy barbers_owner_insert on public.barbers
  for insert with check (public.is_owner());
create policy barbers_owner_update on public.barbers
  for update using (public.is_owner()) with check (public.is_owner());
create policy barbers_owner_delete on public.barbers
  for delete using (public.is_owner());

create policy barber_status_staff_read on public.barber_status
  for select using (public.is_staff());
create policy barber_status_owner_insert on public.barber_status
  for insert with check (public.is_owner());
create policy barber_status_owner_update on public.barber_status
  for update using (public.is_owner()) with check (public.is_owner());
create policy barber_status_owner_delete on public.barber_status
  for delete using (public.is_owner());

create or replace function public.owner_add_barber(p_name text)
returns public.barbers
language plpgsql
security definer
set search_path = public
as $$
declare
  v_barber public.barbers;
begin
  if not public.is_owner() then raise exception 'owner access required'; end if;
  insert into public.barbers (name) values (trim(p_name)) returning * into v_barber;
  insert into public.barber_status (barber_id, status) values (v_barber.id, 'available');
  return v_barber;
end;
$$;

create or replace function public.owner_set_barber_active(p_barber_id uuid, p_is_active boolean)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_owner() then raise exception 'owner access required'; end if;
  update public.barbers set is_active = p_is_active where id = p_barber_id;
  return found;
end;
$$;

create or replace function public.owner_set_barber_status(
  p_barber_id uuid,
  p_status public.barber_status_value
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_owner() then raise exception 'owner access required'; end if;
  insert into public.barber_status (barber_id, status, back_at)
  values (p_barber_id, p_status, null)
  on conflict (barber_id) do update
    set status = excluded.status,
        updated_at = now();
  return found;
end;
$$;

revoke all on function public.is_owner() from public;
grant execute on function public.is_owner() to anon, authenticated;
revoke all on function public.owner_add_barber(text) from public;
grant execute on function public.owner_add_barber(text) to authenticated;
revoke all on function public.owner_set_barber_active(uuid, boolean) from public;
grant execute on function public.owner_set_barber_active(uuid, boolean) to authenticated;
revoke all on function public.owner_set_barber_status(uuid, public.barber_status_value) from public;
grant execute on function public.owner_set_barber_status(uuid, public.barber_status_value) to authenticated;
