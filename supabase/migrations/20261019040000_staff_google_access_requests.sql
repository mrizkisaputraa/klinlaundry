-- Let Google users request cashier/owner access without granting themselves a role.
-- The first admin account must be assigned manually by the trusted project owner.
-- After the trusted user has signed in once, bootstrap with:
-- update public.profiles p set role = 'admin'
-- from auth.users u where u.id = p.id and lower(u.email) = lower('OWNER_EMAIL');
begin;

create table if not exists public.staff_access_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  requested_role public.user_role not null check (requested_role in ('cashier', 'admin')),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid references public.profiles(id)
);

create unique index if not exists staff_access_requests_one_pending_per_user
  on public.staff_access_requests (user_id)
  where status = 'pending';

alter table public.staff_access_requests enable row level security;
revoke all on table public.staff_access_requests from public, anon, authenticated;

create or replace function public.request_staff_access(p_role text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_current_role public.user_role;
  v_requested_role public.user_role;
begin
  if auth.uid() is null or not public.is_active_user() then
    raise exception 'Sesi tidak aktif. Silakan masuk kembali.';
  end if;

  if p_role is null or p_role not in ('cashier', 'admin') then
    raise exception 'Pilih peran kasir atau pemilik.';
  end if;
  v_requested_role := p_role::public.user_role;

  select role into v_current_role
  from public.profiles
  where id = auth.uid();

  if v_current_role is null then
    raise exception 'Profil akun belum tersedia.';
  end if;
  if v_current_role <> 'customer' then
    raise exception 'Akun ini sudah memiliki akses staf.';
  end if;

  insert into public.staff_access_requests (user_id, requested_role)
  values (auth.uid(), v_requested_role)
  on conflict (user_id) where status = 'pending'
  do update set requested_role = excluded.requested_role;
end;
$$;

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
  select r.id, p.full_name, coalesce(u.email, ''), r.requested_role, r.created_at
  from public.staff_access_requests r
  join public.profiles p on p.id = r.user_id
  left join auth.users u on u.id = r.user_id
  where r.status = 'pending'
    and p.role = 'customer'
  order by r.created_at asc;
end;
$$;

create or replace function public.review_staff_access_request(
  p_request uuid,
  p_approve boolean
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid;
  v_requested_role public.user_role;
begin
  if auth.uid() is null or public.get_my_role() is distinct from 'admin' then
    raise exception 'Hanya pemilik yang dapat menyetujui permintaan akun staf.';
  end if;

  select user_id, requested_role
    into v_user_id, v_requested_role
  from public.staff_access_requests
  where id = p_request and status = 'pending'
  for update;

  if not found then
    raise exception 'Permintaan akun tidak ditemukan atau sudah diproses.';
  end if;

  if p_approve then
    update public.profiles
    set role = v_requested_role
    where id = v_user_id and role = 'customer' and is_active;

    if not found then
      raise exception 'Akun tidak aktif atau tidak lagi memenuhi syarat untuk diberi akses staf.';
    end if;

    -- Keep any old customer/order records, but detach the account from its customer profile.
    update public.customers
    set profile_id = null
    where profile_id = v_user_id;
  end if;

  update public.staff_access_requests
  set status = case when p_approve then 'approved' else 'rejected' end,
      reviewed_at = now(),
      reviewed_by = auth.uid()
  where id = p_request;
end;
$$;

revoke all on function public.request_staff_access(text) from public, anon;
revoke all on function public.list_staff_access_requests() from public, anon;
revoke all on function public.review_staff_access_request(uuid, boolean) from public, anon;
grant execute on function public.request_staff_access(text) to authenticated;
grant execute on function public.list_staff_access_requests() to authenticated;
grant execute on function public.review_staff_access_request(uuid, boolean) to authenticated;

notify pgrst, 'reload schema';
commit;
