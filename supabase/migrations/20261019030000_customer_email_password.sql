-- Create customer records for email/password customer accounts as well as Google accounts.
begin;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_phone text := case when new.phone is null then null else '+' || ltrim(new.phone, '+') end;
  v_email text := lower(coalesce(new.email, ''));
  v_name text := coalesce(
    nullif(trim(new.raw_user_meta_data->>'full_name'), ''),
    nullif(trim(new.raw_user_meta_data->>'name'), ''),
    nullif(split_part(v_email, '@', 1), ''),
    'Pelanggan'
  );
  v_role public.user_role;
begin
  insert into public.profiles (id, full_name, phone)
  values (new.id, v_name, v_phone)
  on conflict (id) do update set
    full_name = excluded.full_name,
    phone = coalesce(excluded.phone, public.profiles.phone);

  select role into v_role
  from public.profiles
  where id = new.id;

  if v_phone is not null then
    update public.customers
    set profile_id = new.id,
        full_name = v_name
    where phone = v_phone and profile_id is null;

    if not found then
      insert into public.customers (profile_id, full_name, phone)
      values (new.id, v_name, v_phone)
      on conflict (phone) do update
        set profile_id = coalesce(public.customers.profile_id, excluded.profile_id);
    end if;
  elsif v_role = 'customer' then
    insert into public.customers (profile_id, full_name, phone)
    values (new.id, v_name, null)
    on conflict (profile_id) do update
      set full_name = excluded.full_name;
  end if;

  return new;
end;
$$;

-- Give existing customer accounts a linked customer row if they do not have one yet.
insert into public.customers (profile_id, full_name, phone)
select p.id, p.full_name, null
from public.profiles p
where p.role = 'customer'
  and not exists (
    select 1
    from public.customers c
    where c.profile_id = p.id
  )
on conflict (profile_id) do nothing;

notify pgrst, 'reload schema';
commit;
