-- Support Google OAuth customer profiles that do not provide a phone number.

alter table public.customers
  alter column phone drop not null;

alter table public.customers
  drop constraint if exists customers_phone_check;

alter table public.customers
  add constraint customers_phone_check
  check (phone is null or phone ~ '^\+62[0-9]{8,13}$');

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
begin
  insert into public.profiles (id, full_name, phone)
  values (new.id, v_name, v_phone)
  on conflict (id) do update set
    full_name = excluded.full_name,
    phone = coalesce(excluded.phone, public.profiles.phone);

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
  elsif new.raw_app_meta_data->>'provider' = 'google' then
    insert into public.customers (profile_id, full_name, phone)
    values (new.id, v_name, null)
    on conflict (profile_id) do update
      set full_name = excluded.full_name;
  end if;

  return new;
end;
$$;

-- Backfill Google accounts created before this migration was applied.
insert into public.customers (profile_id, full_name, phone)
select p.id,
       coalesce(
         nullif(trim(u.raw_user_meta_data->>'full_name'), ''),
         nullif(trim(u.raw_user_meta_data->>'name'), ''),
         nullif(split_part(lower(coalesce(u.email, '')), '@', 1), ''),
         p.full_name
       ),
       null
from public.profiles p
join auth.users u on u.id = p.id
where p.role = 'customer'
  and u.raw_app_meta_data->>'provider' = 'google'
on conflict (profile_id) do nothing;
