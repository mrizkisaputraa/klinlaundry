-- Publish the tables that drive live updates in the web and Android clients.
-- Safe to run repeatedly, including when the original schema already added
-- orders and notifications to this publication.
do $$
declare
  table_name text;
begin
  if not exists (
    select 1 from pg_publication where pubname = 'supabase_realtime'
  ) then
    create publication supabase_realtime;
  end if;

  foreach table_name in array array[
    'profiles',
    'customers',
    'services',
    'orders',
    'order_items',
    'payments',
    'order_status_history',
    'notifications',
    'business_settings'
  ] loop
    if not exists (
      select 1
      from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = table_name
    ) then
      execute format('alter publication supabase_realtime add table public.%I', table_name);
    end if;
  end loop;
end;
$$;
