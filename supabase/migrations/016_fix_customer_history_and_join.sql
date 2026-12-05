-- Fix the ambiguous phone reference in the customer join function.
-- Also return the private queue secret for the authenticated customer's active history row.

create or replace function public.create_queue_entry_with_pin(
  p_name text,
  p_phone text,
  p_barber_id uuid default null,
  p_service_id uuid default null
)
returns table (
  id uuid,
  token integer,
  access_secret text,
  name text,
  phone text,
  barber_id uuid,
  service_id uuid,
  status public.queue_status,
  joined_at timestamptz,
  login_pin text
)
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_entry record;
  v_phone text := public.normalize_customer_phone(p_phone);
  v_pin text;
  v_salt text;
  v_bytes bytea;
  v_number bigint;
begin
  select * into v_entry
  from public.create_queue_entry(p_name, p_phone, p_barber_id, p_service_id);

  if not exists (
    select 1 from public.customer_accounts ca where ca.phone = v_phone
  ) then
    v_bytes := extensions.gen_random_bytes(4);
    v_number := get_byte(v_bytes, 0)::bigint * 16777216
      + get_byte(v_bytes, 1)::bigint * 65536
      + get_byte(v_bytes, 2)::bigint * 256
      + get_byte(v_bytes, 3)::bigint;
    v_pin := lpad((v_number % 1000000)::text, 6, '0');
    v_salt := encode(extensions.gen_random_bytes(16), 'hex');
    insert into public.customer_accounts (phone, pin_salt, pin_hash)
    values (v_phone, v_salt, encode(extensions.digest(convert_to(v_salt || v_pin, 'UTF8'), 'sha256'), 'hex'))
    on conflict (phone) do nothing;
  end if;

  return query select v_entry.id, v_entry.token, v_entry.access_secret,
    v_entry.name, v_entry.phone, v_entry.barber_id, v_entry.service_id,
    v_entry.status, v_entry.joined_at, v_pin;
end;
$$;

drop function if exists public.customer_get_history(text, text);

create function public.customer_get_history(
  p_phone text,
  p_pin text
)
returns table (
  id uuid,
  token integer,
  customer_name text,
  barber_name text,
  service_name text,
  status public.queue_status,
  joined_at timestamptz,
  completed_at timestamptz,
  is_current boolean,
  access_secret text
)
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_phone text := public.normalize_customer_phone(p_phone);
  v_account public.customer_accounts;
  v_hash text;
begin
  select * into v_account
  from public.customer_accounts ca
  where ca.phone = v_phone
  for update;

  if not found or (v_account.locked_until is not null and v_account.locked_until > now()) then
    raise exception using errcode = '28000', message = 'Phone number or PIN is incorrect';
  end if;

  v_hash := encode(extensions.digest(convert_to(v_account.pin_salt || coalesce(p_pin, ''), 'UTF8'), 'sha256'), 'hex');
  if v_hash <> v_account.pin_hash then
    update public.customer_accounts ca
    set failed_attempts = ca.failed_attempts + 1,
        locked_until = case when ca.failed_attempts + 1 >= 5 then now() + interval '15 minutes' else ca.locked_until end,
        updated_at = now()
    where ca.phone = v_phone;
    raise exception using errcode = '28000', message = 'Phone number or PIN is incorrect';
  end if;

  update public.customer_accounts ca
  set failed_attempts = 0, locked_until = null, updated_at = now()
  where ca.phone = v_phone;

  return query
  select q.id, q.token, q.name, b.name, s.name, q.status, q.joined_at,
         q.completed_at,
         q.status in ('waiting', 'heads_up_sent', 'confirm_asked', 'confirmed', 'in_service'),
         q.access_secret
  from public.queue_entries q
  left join public.barbers b on b.id = q.barber_id
  join public.services s on s.id = q.service_id
  where q.phone = v_phone
  order by q.joined_at desc;
end;
$$;

revoke all on function public.create_queue_entry_with_pin(text, text, uuid, uuid) from public;
grant execute on function public.create_queue_entry_with_pin(text, text, uuid, uuid) to anon, authenticated;
revoke all on function public.customer_get_history(text, text) from public;
grant execute on function public.customer_get_history(text, text) to anon, authenticated;
