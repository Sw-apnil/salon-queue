-- Store the customer's name on the account so queue joining does not ask for it again.

alter table public.customer_accounts add column if not exists full_name text;

update public.customer_accounts ca
set full_name = coalesce((
  select q.name
  from public.queue_entries q
  where q.phone = ca.phone
  order by q.joined_at desc
  limit 1
), 'Customer')
where ca.full_name is null or char_length(trim(ca.full_name)) < 2;

alter table public.customer_accounts
  alter column full_name set default 'Customer',
  alter column full_name set not null,
  add constraint customer_accounts_full_name_check check (char_length(trim(full_name)) between 2 and 100);

drop function if exists public.customer_create_account(text);

create or replace function public.customer_create_account(p_phone text, p_full_name text)
returns table (phone text, full_name text, login_pin text)
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_phone text := public.normalize_customer_phone(p_phone);
  v_full_name text := trim(coalesce(p_full_name, ''));
  v_pin text;
  v_salt text;
  v_bytes bytea;
  v_number bigint;
begin
  if char_length(v_full_name) < 2 or char_length(v_full_name) > 100 then
    raise exception using errcode = '22023', message = 'Please enter a valid full name';
  end if;
  if exists (select 1 from public.customer_accounts ca where ca.phone = v_phone) then
    raise exception using errcode = '23505', message = 'An account already exists for this phone number';
  end if;

  v_bytes := extensions.gen_random_bytes(4);
  v_number := get_byte(v_bytes, 0)::bigint * 16777216
    + get_byte(v_bytes, 1)::bigint * 65536
    + get_byte(v_bytes, 2)::bigint * 256
    + get_byte(v_bytes, 3)::bigint;
  v_pin := lpad((v_number % 1000000)::text, 6, '0');
  v_salt := encode(extensions.gen_random_bytes(16), 'hex');

  insert into public.customer_accounts (phone, full_name, pin_salt, pin_hash)
  values (v_phone, v_full_name, v_salt, encode(extensions.digest(convert_to(v_salt || v_pin, 'UTF8'), 'sha256'), 'hex'));

  return query select v_phone, v_full_name, v_pin;
end;
$$;

create or replace function public.customer_get_profile(p_phone text, p_pin text)
returns table (phone text, full_name text)
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_phone text := public.normalize_customer_phone(p_phone);
  v_account public.customer_accounts;
  v_hash text;
begin
  select * into v_account from public.customer_accounts ca where ca.phone = v_phone for update;
  if not found or (v_account.locked_until is not null and v_account.locked_until > now()) then
    raise exception using errcode = '28000', message = 'Phone number or PIN is incorrect';
  end if;
  v_hash := encode(extensions.digest(convert_to(v_account.pin_salt || coalesce(p_pin, ''), 'UTF8'), 'sha256'), 'hex');
  if v_hash <> v_account.pin_hash then
    raise exception using errcode = '28000', message = 'Phone number or PIN is incorrect';
  end if;
  return query select v_account.phone, v_account.full_name;
end;
$$;

revoke all on function public.customer_create_account(text, text) from public;
grant execute on function public.customer_create_account(text, text) to anon, authenticated;
revoke all on function public.customer_get_profile(text, text) from public;
grant execute on function public.customer_get_profile(text, text) to anon, authenticated;
