-- Ensure the pending staff request RPC returns the declared text columns.
begin;

create or replace function public.list_staff_access_requests()
returns table (
  request_id uuid,
  full_name text,
  email text,
  requested_role public.user_role,
  created_at timestamptz
)
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or public.get_my_role() is distinct from 'admin' then
    raise exception 'Hanya pemilik yang dapat melihat permintaan akun staf.';
  end if;

  return query
  select r.id::uuid,
         p.full_name::text,
         coalesce(u.email, '')::text,
         r.requested_role::public.user_role,
         r.created_at::timestamptz
  from public.staff_access_requests r
  join public.profiles p on p.id = r.user_id
  left join auth.users u on u.id = r.user_id
  where r.status = 'pending'
    and p.role = 'customer'
  order by r.created_at asc;
end;
$$;

revoke all on function public.list_staff_access_requests() from public, anon;
grant execute on function public.list_staff_access_requests() to authenticated;

notify pgrst, 'reload schema';
commit;
