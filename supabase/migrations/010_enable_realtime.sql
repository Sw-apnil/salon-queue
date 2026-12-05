-- Enable Supabase Realtime for the staff dashboard tables.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'queue_entries'
  ) then
    execute 'alter publication supabase_realtime add table public.queue_entries';
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'barber_status'
  ) then
    execute 'alter publication supabase_realtime add table public.barber_status';
  end if;
end;
$$;
