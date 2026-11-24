-- Support multiple services per receipt and enforce POS quantity rules in SQL.
begin;

create or replace function public.create_laundry_order_multi(
  p_customer_id uuid,
  p_customer_name text,
  p_customer_phone text,
  p_items jsonb,
  p_is_express boolean,
  p_discount numeric,
  p_paid_amount numeric,
  p_payment_method public.payment_method,
  p_notes text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_customer_id uuid;
  v_order_id uuid;
  v_item jsonb;
  v_service_id uuid;
  v_service public.services%rowtype;
  v_qty numeric;
  v_line_subtotal numeric(12,2);
  v_subtotal numeric(12,2) := 0;
  v_express_surcharge numeric(12,2) := 0;
  v_total numeric(12,2);
  v_phone text;
  v_est_hours integer := 1;
begin
  if not public.is_staff() then
    raise exception 'Akses ditolak: hanya kasir atau pemilik yang dapat membuat pesanan.';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' then
    raise exception 'Format layanan pesanan tidak valid.';
  end if;
  if jsonb_array_length(p_items) < 1 or jsonb_array_length(p_items) > 20 then
    raise exception 'Pesanan harus berisi antara 1 dan 20 layanan.';
  end if;
  if coalesce(p_discount, 0) < 0 or coalesce(p_paid_amount, 0) < 0
     or coalesce(p_discount, 0) = 'NaN'::numeric
     or coalesce(p_paid_amount, 0) = 'NaN'::numeric
     or coalesce(p_discount, 0)::text in ('Infinity', '-Infinity')
     or coalesce(p_paid_amount, 0)::text in ('Infinity', '-Infinity') then
    raise exception 'Diskon dan pembayaran harus berupa angka nol atau lebih.';
  end if;
  if char_length(coalesce(trim(p_notes), '')) > 1000 then
    raise exception 'Catatan pesanan maksimal 1000 karakter.';
  end if;

  -- Validate each line and lock its service row so prices cannot change mid-transaction.
  for v_item in select value from jsonb_array_elements(p_items) as line(value) loop
    if jsonb_typeof(v_item) <> 'object' then
      raise exception 'Format salah satu layanan tidak valid.';
    end if;
    v_service_id := nullif(v_item->>'service_id', '')::uuid;
    v_qty := nullif(v_item->>'qty', '')::numeric;
    if v_service_id is null or v_qty is null or v_qty <= 0
       or v_qty::text in ('NaN', 'Infinity', '-Infinity') then
      raise exception 'Layanan dan jumlah harus diisi dengan benar.';
    end if;

    select * into v_service
    from public.services
    where id = v_service_id and is_active
    for share;
    if not found then
      raise exception 'Salah satu layanan tidak ditemukan atau sedang nonaktif.';
    end if;
    if v_service.price::text in ('NaN', 'Infinity', '-Infinity')
       or v_service.express_surcharge_pct::text in ('NaN', 'Infinity', '-Infinity') then
      raise exception 'Tarif salah satu layanan tidak valid.';
    end if;
    if v_service.unit in ('kg', 'm2') then
      if v_qty < 0.5 or v_qty * 2 <> trunc(v_qty * 2) then
        raise exception 'Jumlah layanan kg atau m2 minimal 0,5 dan harus kelipatan 0,5.';
      end if;
    elsif v_qty < 1 or v_qty <> trunc(v_qty) then
      raise exception 'Jumlah layanan pcs atau pair minimal 1 dan harus berupa bilangan bulat.';
    end if;

    v_line_subtotal := round(v_qty * v_service.price, 2);
    v_subtotal := v_subtotal + v_line_subtotal;
    if coalesce(p_is_express, false) then
      v_express_surcharge := v_express_surcharge
        + round(v_line_subtotal * v_service.express_surcharge_pct / 100, 2);
    end if;
    v_est_hours := greatest(v_est_hours, v_service.est_hours);
  end loop;

  if coalesce(p_discount, 0) > v_subtotal + v_express_surcharge then
    raise exception 'Diskon melebihi nilai pesanan.';
  end if;
  v_total := greatest(v_subtotal + v_express_surcharge - coalesce(p_discount, 0), 0);
  if coalesce(p_paid_amount, 0) > v_total then
    raise exception 'Pembayaran melebihi total nota.';
  end if;

  if p_customer_id is not null then
    select id into v_customer_id from public.customers where id = p_customer_id;
    if v_customer_id is null then raise exception 'Pelanggan tidak ditemukan.'; end if;
  else
    v_phone := regexp_replace(coalesce(p_customer_phone, ''), '[^0-9+]', '', 'g');
    if left(v_phone, 3) = '+62' then
      null;
    elsif left(v_phone, 2) = '62' then
      v_phone := '+' || v_phone;
    elsif left(v_phone, 1) = '0' then
      v_phone := '+62' || substr(v_phone, 2);
    else
      v_phone := '+62' || v_phone;
    end if;
    if coalesce(trim(p_customer_name), '') = '' or char_length(trim(p_customer_name)) > 120
       or v_phone !~ '^\+62[0-9]{8,13}$' then
      raise exception 'Nama (maksimal 120 karakter) dan nomor WhatsApp pelanggan harus diisi dengan benar.';
    end if;

    insert into public.customers (full_name, phone)
    values (trim(p_customer_name), v_phone)
    on conflict (phone) do update set phone = excluded.phone
    returning id into v_customer_id;
  end if;

  insert into public.orders (
    customer_id, cashier_id, status, is_express, express_surcharge, discount, est_done_at, notes
  ) values (
    v_customer_id,
    auth.uid(),
    'received',
    coalesce(p_is_express, false),
    v_express_surcharge,
    coalesce(p_discount, 0),
    now() + make_interval(hours => case when coalesce(p_is_express, false) then 24 else v_est_hours end),
    nullif(trim(coalesce(p_notes, '')), '')
  ) returning id into v_order_id;

  for v_item in select value from jsonb_array_elements(p_items) as line(value) loop
    v_service_id := (v_item->>'service_id')::uuid;
    v_qty := (v_item->>'qty')::numeric;
    select * into v_service from public.services where id = v_service_id and is_active;
    insert into public.order_items (order_id, service_id, qty, unit_price)
    values (v_order_id, v_service.id, v_qty, v_service.price);
  end loop;

  if coalesce(p_paid_amount, 0) > 0 then
    insert into public.payments (order_id, method, amount, state, received_by)
    values (v_order_id, coalesce(p_payment_method, 'cash'), p_paid_amount, 'paid', auth.uid());
  end if;

  return jsonb_build_object(
    'order_id', v_order_id,
    'receipt_no', (select receipt_no from public.orders where id = v_order_id)
  );
exception
  when invalid_text_representation or numeric_value_out_of_range then
    raise exception 'Format layanan, jumlah, atau nilai transaksi tidak valid.';
end;
$$;

revoke all on function public.create_laundry_order_multi(uuid, text, text, jsonb, boolean, numeric, numeric, public.payment_method, text) from public, anon;
grant execute on function public.create_laundry_order_multi(uuid, text, text, jsonb, boolean, numeric, numeric, public.payment_method, text) to authenticated;

-- Keep the original RPC signature working for older app builds, but route it through
-- the same server-side validation and pricing rules as multi-item receipts.
create or replace function public.create_laundry_order(
  p_customer_id uuid,
  p_customer_name text,
  p_customer_phone text,
  p_service_id uuid,
  p_qty numeric,
  p_is_express boolean,
  p_discount numeric,
  p_paid_amount numeric,
  p_payment_method public.payment_method,
  p_notes text
)
returns jsonb
language sql
security definer
set search_path = public
as $$
  select public.create_laundry_order_multi(
    p_customer_id,
    p_customer_name,
    p_customer_phone,
    jsonb_build_array(jsonb_build_object('service_id', p_service_id, 'qty', p_qty)),
    p_is_express,
    p_discount,
    p_paid_amount,
    p_payment_method,
    p_notes
  );
$$;

revoke all on function public.create_laundry_order(uuid, text, text, uuid, numeric, boolean, numeric, numeric, public.payment_method, text) from public, anon;
grant execute on function public.create_laundry_order(uuid, text, text, uuid, numeric, boolean, numeric, numeric, public.payment_method, text) to authenticated;

-- Keep order photos private. Customers can read only photos attached to orders
-- their existing order_photos RLS policy allows them to read; staff can upload.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('order-photos', 'order-photos', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists order_photo_objects_select on storage.objects;
create policy order_photo_objects_select on storage.objects
for select to authenticated
using (
  bucket_id = 'order-photos'
  and (
    public.is_staff()
    or exists (
      select 1 from public.order_photos p
      where p.path = storage.objects.name
    )
  )
);

drop policy if exists order_photo_objects_insert on storage.objects;
create policy order_photo_objects_insert on storage.objects
for insert to authenticated
with check (bucket_id = 'order-photos' and public.is_staff());

drop policy if exists order_photo_objects_update on storage.objects;
create policy order_photo_objects_update on storage.objects
for update to authenticated
using (bucket_id = 'order-photos' and public.is_staff())
with check (bucket_id = 'order-photos' and public.is_staff());

drop policy if exists order_photo_objects_delete on storage.objects;
create policy order_photo_objects_delete on storage.objects
for delete to authenticated
using (bucket_id = 'order-photos' and public.is_staff());

create index if not exists idx_order_photos_order_id on public.order_photos (order_id, created_at desc);

notify pgrst, 'reload schema';
commit;
