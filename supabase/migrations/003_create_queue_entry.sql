-- Real customer join transaction.
-- Customers can call this function, but cannot insert directly into queue_entries.

create sequence if not exists public.queue_token_seq start with 1 increment by 1;

create or replace function public.create_queue_entry(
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
  joined_at timestamptz
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name text := trim(coalesce(p_name, ''));
  v_digits text := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
  v_phone text;
  v_barber_id uuid := p_barber_id;
  v_service_id uuid := p_service_id;
  v_secret text := encode(extensions.gen_random_bytes(24), 'hex');
  v_entry public.queue_entries;
begin
  if char_length(v_name) < 2 or char_length(v_name) > 100 then
    raise exception using errcode = '22023', message = 'Please enter a valid name';
  end if;

  -- Accept a local Indian 10-digit number and store it in a consistent form.
  if left(v_digits, 2) = '00' then
    v_digits := substring(v_digits from 3);
  end if;
  if char_length(v_digits) = 10 then
    v_digits := '91' || v_digits;
  end if;
  if char_length(v_digits) < 11 or char_length(v_digits) > 15 or left(v_digits, 1) = '0' then
    raise exception using errcode = '22023', message = 'Please enter a valid phone number';
  end if;
  v_phone := '+' || v_digits;

  if v_service_id is null or not exists (
    select 1 from public.services s where s.id = v_service_id and s.is_active = true
  ) then
    raise exception using errcode = '22023', message = 'That service is not available';
  end if;

  if exists (
    select 1 from public.queue_entries q
    where q.phone = v_phone
      and q.status in ('waiting', 'heads_up_sent', 'confirm_asked', 'confirmed', 'in_service')
  ) then
    raise exception using errcode = '23505', message = 'This phone number already has an active queue entry';
  end if;

  if v_barber_id is null then
    -- “Any” goes to the available barber with the lowest current estimated work.
    select b.id into v_barber_id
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
    if not exists (
      select 1 from public.barbers b
      left join public.barber_status bs on bs.barber_id = b.id
      where b.id = v_barber_id
        and b.is_active = true
        and coalesce(bs.status, 'available'::public.barber_status_value) = 'available'
    ) then
      raise exception using errcode = '22023', message = 'That barber is not available right now';
    end if;
  end if;

  if v_barber_id is null then
    raise exception using errcode = '22023', message = 'No barber is available right now';
  end if;

  begin
    insert into public.queue_entries (
      token, access_secret, name, phone, barber_id, service_id, status
    ) values (
      nextval('public.queue_token_seq')::integer,
      v_secret,
      v_name,
      v_phone,
      v_barber_id,
      v_service_id,
      'waiting'
    )
    returning * into v_entry;
  exception when unique_violation then
    raise exception using errcode = '23505', message = 'This phone number already has an active queue entry';
  end;

  return query select v_entry.id, v_entry.token, v_entry.access_secret,
    v_entry.name, v_entry.phone, v_entry.barber_id, v_entry.service_id,
    v_entry.status, v_entry.joined_at;
end;
$$;

revoke all on function public.create_queue_entry(text, text, uuid, uuid) from public;
grant execute on function public.create_queue_entry(text, text, uuid, uuid) to anon, authenticated;
