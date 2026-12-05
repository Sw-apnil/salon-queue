-- Customer account creation for the auth-first prototype.
-- The application currently uses a development OTP before production SMS is configured.

create or replace function public.customer_create_account(p_phone text)
returns table (phone text, login_pin text)
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_phone text := public.normalize_customer_phone(p_phone);
  v_pin text;
  v_salt text;
  v_bytes bytea;
  v_number bigint;
begin
  if exists (select 1 from public.customer_accounts where customer_accounts.phone = v_phone) then
    raise exception using errcode = '23505', message = 'An account already exists for this phone number';
  end if;

  v_bytes := extensions.gen_random_bytes(4);
  v_number := get_byte(v_bytes, 0)::bigint * 16777216
    + get_byte(v_bytes, 1)::bigint * 65536
    + get_byte(v_bytes, 2)::bigint * 256
    + get_byte(v_bytes, 3)::bigint;
  v_pin := lpad((v_number % 1000000)::text, 6, '0');
  v_salt := encode(extensions.gen_random_bytes(16), 'hex');

  insert into public.customer_accounts (phone, pin_salt, pin_hash)
  values (v_phone, v_salt, encode(extensions.digest(convert_to(v_salt || v_pin, 'UTF8'), 'sha256'), 'hex'));

  return query select v_phone, v_pin;
end;
$$;

revoke all on function public.customer_create_account(text) from public;
grant execute on function public.customer_create_account(text) to anon, authenticated;

-- Include the normalized phone when restoring a private queue URL so the app
-- can ensure the signed-in customer owns that entry.
drop function if exists public.get_queue_entry(text);

create function public.get_queue_entry(p_access_secret text)
returns table (
  id uuid,
  token integer,
  name text,
  phone text,
  barber_id uuid,
  service_id uuid,
  status public.queue_status,
  joined_at timestamptz,
  notified_at timestamptz,
  confirmed_at timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  select q.id, q.token, q.name, q.phone, q.barber_id, q.service_id, q.status,
         q.joined_at, q.notified_at, q.confirmed_at
  from public.queue_entries q
  where q.access_secret = p_access_secret;
$$;

revoke all on function public.get_queue_entry(text) from public;
grant execute on function public.get_queue_entry(text) to anon, authenticated;
