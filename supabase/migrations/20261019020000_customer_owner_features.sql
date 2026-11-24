-- Enable customers to update their own profile details through a guarded RPC.
begin;

create or replace function public.update_customer_profile(
  p_full_name text,
  p_address text default null,
  p_notes text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_full_name text := nullif(trim(coalesce(p_full_name, '')), '');
  v_address text := nullif(trim(coalesce(p_address, '')), '');
  v_notes text := nullif(trim(coalesce(p_notes, '')), '');
begin
  if auth.uid() is null or not public.is_active_user() then
    raise exception 'Sesi tidak aktif. Silakan masuk kembali.';
  end if;
  if public.get_my_role() is distinct from 'customer' then
    raise exception 'Fitur ini hanya tersedia untuk akun pelanggan.';
  end if;
  if v_full_name is null or char_length(v_full_name) > 120 then
    raise exception 'Nama wajib diisi dan maksimal 120 karakter.';
  end if;
  if char_length(coalesce(v_address, '')) > 500 then
    raise exception 'Alamat maksimal 500 karakter.';
  end if;
  if char_length(coalesce(v_notes, '')) > 1000 then
    raise exception 'Catatan maksimal 1000 karakter.';
  end if;

  update public.customers
  set full_name = v_full_name,
      address = v_address,
      notes = v_notes
  where profile_id = auth.uid();

  if not found then
    raise exception 'Profil pelanggan belum terhubung. Hubungi pemilik laundry.';
  end if;

  update public.profiles
  set full_name = v_full_name
  where id = auth.uid();
end;
$$;

revoke all on function public.update_customer_profile(text, text, text) from public, anon;
grant execute on function public.update_customer_profile(text, text, text) to authenticated;

notify pgrst, 'reload schema';
commit;
