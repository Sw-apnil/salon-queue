-- Expose only the authenticated-by-secret entry status to the customer page.
-- This lets the app show an in-app turn notification when staff call the customer.

drop function if exists public.get_queue_position(text);

create or replace function public.get_queue_position(p_access_secret text)
returns table (
  queue_position integer,
  estimated_wait_minutes integer,
  entry_status public.queue_status
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not exists (
    select 1
    from public.queue_entries current_entry
    where current_entry.access_secret = p_access_secret
      and current_entry.status in ('waiting', 'heads_up_sent', 'confirm_asked', 'confirmed', 'in_service')
  ) then
    return;
  end if;

  return query
  select
    count(ahead.id)::integer + 1,
    coalesce(sum(ahead_service.minutes), 0)::integer,
    current_entry.status
  from public.queue_entries current_entry
  left join public.queue_entries ahead
    on ahead.barber_id = current_entry.barber_id
   and ahead.status in ('waiting', 'heads_up_sent', 'confirm_asked', 'confirmed', 'in_service')
   and (ahead.joined_at, ahead.id) < (current_entry.joined_at, current_entry.id)
  left join public.services ahead_service on ahead_service.id = ahead.service_id
  where current_entry.access_secret = p_access_secret
    and current_entry.status in ('waiting', 'heads_up_sent', 'confirm_asked', 'confirmed', 'in_service')
  group by current_entry.status;
end;
$$;

revoke all on function public.get_queue_position(text) from public;
grant execute on function public.get_queue_position(text) to anon, authenticated;
