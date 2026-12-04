-- Ravi Salon Queue
-- Foundation migration: schema, constraints, indexes, RLS, and customer-safe RPCs.

create extension if not exists pgcrypto;

-- The enum and table cannot share the same PostgreSQL type namespace.
create type public.barber_status_value as enum ('available', 'break', 'off');
create type public.queue_status as enum (
  'waiting', 'heads_up_sent', 'confirm_asked', 'confirmed',
  'in_service', 'done', 'cancelled', 'skipped', 'no_show'
);
create type public.staff_role as enum ('owner', 'counter');

create table public.settings (
  id boolean primary key default true check (id = true),
  name text not null default 'Ravi Salon',
  timezone text not null default 'Asia/Kolkata',
  opens_at time not null default '09:00',
  closes_at time not null default '21:00',
  default_language text not null default 'en' check (default_language in ('en', 'hi')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

insert into public.settings (id) values (true) on conflict (id) do nothing;

create table public.barbers (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 2 and 80),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.barber_status (
  barber_id uuid primary key references public.barbers(id) on delete cascade,
  status public.barber_status_value not null default 'available',
  back_at timestamptz,
  updated_at timestamptz not null default now()
);

create table public.weekly_default (
  barber_id uuid not null references public.barbers(id) on delete cascade,
  weekday smallint not null check (weekday between 0 and 6),
  default_status public.barber_status_value not null default 'available',
  primary key (barber_id, weekday)
);

create table public.services (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 2 and 80),
  minutes integer not null check (minutes between 1 and 480),
  price numeric(10,2) not null default 0 check (price >= 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.staff (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role public.staff_role not null,
  created_at timestamptz not null default now()
);

create table public.queue_entries (
  id uuid primary key default gen_random_uuid(),
  token integer not null check (token > 0),
  access_secret text not null unique check (char_length(access_secret) >= 32),
  name text not null check (char_length(trim(name)) between 2 and 100),
  phone text not null check (phone ~ '^[0-9+ ()-]{7,24}$'),
  barber_id uuid references public.barbers(id),
  service_id uuid not null references public.services(id),
  status public.queue_status not null default 'waiting',
  joined_at timestamptz not null default now(),
  notified_at timestamptz,
  confirmed_at timestamptz,
  completed_at timestamptz,
  created_by_staff uuid references auth.users(id)
);

create unique index queue_entries_one_active_phone
  on public.queue_entries (phone)
  where status in ('waiting', 'heads_up_sent', 'confirm_asked', 'confirmed', 'in_service');

create index queue_entries_active_order
  on public.queue_entries (status, barber_id, joined_at)
  where status in ('waiting', 'heads_up_sent', 'confirm_asked', 'confirmed', 'in_service');

create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  entry_id uuid not null references public.queue_entries(id) on delete cascade,
  endpoint text not null,
  subscription_keys jsonb not null check (jsonb_typeof(subscription_keys) = 'object'),
  created_at timestamptz not null default now(),
  unique (entry_id, endpoint)
);

create or replace function public.is_staff()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.staff where user_id = auth.uid());
$$;

alter table public.settings enable row level security;
alter table public.barbers enable row level security;
alter table public.barber_status enable row level security;
alter table public.weekly_default enable row level security;
alter table public.services enable row level security;
alter table public.staff enable row level security;
alter table public.queue_entries enable row level security;
alter table public.push_subscriptions enable row level security;

-- Staff can read and manage operational data. Customers use RPCs below instead.
create policy settings_staff_all on public.settings for all using (public.is_staff()) with check (public.is_staff());
create policy barbers_staff_all on public.barbers for all using (public.is_staff()) with check (public.is_staff());
create policy barber_status_staff_all on public.barber_status for all using (public.is_staff()) with check (public.is_staff());
create policy weekly_default_staff_all on public.weekly_default for all using (public.is_staff()) with check (public.is_staff());
create policy services_staff_all on public.services for all using (public.is_staff()) with check (public.is_staff());
create policy staff_self_read on public.staff for select using (user_id = auth.uid());
create policy queue_staff_all on public.queue_entries for all using (public.is_staff()) with check (public.is_staff());
create policy push_staff_all on public.push_subscriptions for all using (public.is_staff()) with check (public.is_staff());

-- Public read-only data needed before a customer joins. No phone numbers or queue entries.
create policy active_barbers_public_read on public.barbers for select using (is_active = true);
create policy active_services_public_read on public.services for select using (is_active = true);
create policy public_settings_read on public.settings for select using (true);

-- Customer access is intentionally function-based. The secret is never exposed as a table column.
create or replace function public.get_queue_entry(p_access_secret text)
returns table (
  id uuid,
  token integer,
  name text,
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
  select q.id, q.token, q.name, q.barber_id, q.service_id, q.status,
         q.joined_at, q.notified_at, q.confirmed_at
  from public.queue_entries q
  where q.access_secret = p_access_secret;
$$;

create or replace function public.update_queue_entry_status(
  p_access_secret text,
  p_status public.queue_status
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_status not in ('confirmed', 'cancelled') then
    raise exception 'customer cannot set this status';
  end if;

  update public.queue_entries
  set status = p_status,
      confirmed_at = case when p_status = 'confirmed' then now() else confirmed_at end
  where access_secret = p_access_secret
    and status in ('waiting', 'heads_up_sent', 'confirm_asked', 'confirmed');

  return found;
end;
$$;

revoke all on function public.get_queue_entry(text) from public;
grant execute on function public.get_queue_entry(text) to anon, authenticated;
revoke all on function public.update_queue_entry_status(text, public.queue_status) from public;
grant execute on function public.update_queue_entry_status(text, public.queue_status) to anon, authenticated;

-- Keep updated_at consistent without relying on the client.
create or replace function public.touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger settings_touch_updated_at before update on public.settings
for each row execute function public.touch_updated_at();
create trigger barber_status_touch_updated_at before update on public.barber_status
for each row execute function public.touch_updated_at();
