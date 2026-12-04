-- Safe public read model for the customer join screen.
-- No customer names, phone numbers, secrets, or entry IDs are returned.

create or replace function public.get_public_queue_options()
returns table (
  barber_id uuid,
  name text,
  status public.barber_status_value,
  queue_count bigint,
  eta_minutes bigint
)
language sql
stable
security definer
set search_path = public
as $$
  select
    b.id as barber_id,
    b.name,
    coalesce(bs.status, 'available'::public.barber_status_value) as status,
    count(q.id) filter (where q.id is not null) as queue_count,
    coalesce(sum(s.minutes) filter (where q.id is not null), 0)::bigint as eta_minutes
  from public.barbers b
  left join public.barber_status bs on bs.barber_id = b.id
  left join public.queue_entries q
    on q.barber_id = b.id
   and q.status in ('waiting', 'heads_up_sent', 'confirm_asked', 'confirmed', 'in_service')
  left join public.services s on s.id = q.service_id
  where b.is_active = true
  group by b.id, b.name, bs.status
  order by b.name;
$$;

revoke all on function public.get_public_queue_options() from public;
grant execute on function public.get_public_queue_options() to anon, authenticated;
