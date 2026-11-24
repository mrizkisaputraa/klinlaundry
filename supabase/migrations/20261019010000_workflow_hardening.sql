-- Keep Express pricing consistent between the POS preview and the database.
begin;

do $$
begin       
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'orders'
      and column_name = 'express_surcharge'
  ) then
    alter table public.orders
      add column express_surcharge numeric(12,2) not null default 0;

    -- Preserve the Express fee already included in existing order totals.
    update public.orders o
    set express_surcharge = fees.amount
    from (
      select oi.order_id,
             round(sum(oi.subtotal * s.express_surcharge_pct / 100), 2)::numeric(12,2) as amount
      from public.order_items oi
      join public.services s on s.id = oi.service_id
      group by oi.order_id
    ) fees
    where o.id = fees.order_id
      and o.is_express;
  end if;
end;
$$;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.orders'::regclass
      and conname = 'orders_express_surcharge_check'
  ) then
    alter table public.orders
      add constraint orders_express_surcharge_check check (express_surcharge >= 0);
  end if;
end;
$$;

create or replace function public.recalc_order_total(p_order uuid)
returns void
language sql
security definer
set search_path = public
as $$
  update public.orders o
  set subtotal = totals.subtotal,
      total = greatest(totals.subtotal + o.express_surcharge - o.discount, 0)
  from (
    select coalesce(sum(oi.subtotal), 0)::numeric(12,2) as subtotal
    from public.order_items oi
    where oi.order_id = p_order
  ) totals
  where o.id = p_order;
$$;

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
language plpgsql
security definer
set search_path = public
as $$
declare
  v_customer_id uuid;
  v_order_id uuid;
  v_service public.services%rowtype;
  v_phone text;
  v_express_surcharge numeric(12,2);
  v_total numeric(12,2);
  v_subtotal numeric(12,2);
begin
  if not public.is_staff() then
    raise exception 'Akses ditolak: hanya kasir atau pemilik yang dapat membuat pesanan.';
  end if;
  if p_qty is null or p_qty <= 0 then
    raise exception 'Jumlah atau berat harus lebih dari nol.';
  end if;
  if coalesce(p_discount, 0) < 0 or coalesce(p_paid_amount, 0) < 0 then
    raise exception 'Diskon dan pembayaran tidak boleh bernilai negatif.';
  end if;

  select * into v_service
  from public.services
  where id = p_service_id and is_active;
  if not found then
    raise exception 'Layanan tidak ditemukan atau sedang nonaktif.';
  end if;
  if v_service.unit in ('pcs', 'pair') and p_qty <> trunc(p_qty) then
    raise exception 'Jumlah untuk layanan satuan atau pasang harus berupa bilangan bulat.';
  end if;

  v_subtotal := round(p_qty * v_service.price, 2);
  v_express_surcharge := case
    when coalesce(p_is_express, false)
      then round(v_subtotal * v_service.express_surcharge_pct / 100, 2)
    else 0
  end;
  if coalesce(p_discount, 0) > v_subtotal + v_express_surcharge then
    raise exception 'Diskon melebihi nilai pesanan.';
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
    if coalesce(trim(p_customer_name), '') = '' or v_phone !~ '^\+62[0-9]{8,13}$' then
      raise exception 'Nama dan nomor WhatsApp pelanggan harus diisi dengan benar.';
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
    now() + make_interval(hours => case when coalesce(p_is_express, false) then 24 else v_service.est_hours end),
    nullif(trim(coalesce(p_notes, '')), '')
  ) returning id into v_order_id;

  insert into public.order_items (order_id, service_id, qty, unit_price)
  values (v_order_id, v_service.id, p_qty, v_service.price);

  select total into v_total from public.orders where id = v_order_id;
  if coalesce(p_paid_amount, 0) > v_total then
    raise exception 'Pembayaran melebihi total nota.';
  end if;

  if coalesce(p_paid_amount, 0) > 0 then
    insert into public.payments (order_id, method, amount, state, received_by)
    values (v_order_id, coalesce(p_payment_method, 'cash'), p_paid_amount, 'paid', auth.uid());
  end if;

  return jsonb_build_object(
    'order_id', v_order_id,
    'receipt_no', (select receipt_no from public.orders where id = v_order_id)
  );
end;
$$;

revoke all on function public.create_laundry_order(uuid, text, text, uuid, numeric, boolean, numeric, numeric, public.payment_method, text) from public, anon;
grant execute on function public.create_laundry_order(uuid, text, text, uuid, numeric, boolean, numeric, numeric, public.payment_method, text) to authenticated;

-- Include the Express fee in guest tracking receipts as well.
drop function if exists public.track_order(text, text);
create function public.track_order(p_code text, p_phone_last4 text default null)
returns table (
  order_id uuid,
  receipt_no text,
  tracking_code text,
  status public.order_status,
  is_express boolean,
  subtotal numeric,
  express_surcharge numeric,
  discount numeric,
  est_done_at timestamptz,
  total numeric,
  paid_amount numeric,
  payment_status public.pay_status,
  notes text,
  created_at timestamptz,
  customer_first_name text,
  history jsonb,
  items jsonb
)
language sql
stable
security definer
set search_path = public
as $$
  select
    o.id,
    o.receipt_no,
    o.tracking_code,
    o.status,
    o.is_express,
    o.subtotal,
    o.express_surcharge,
    o.discount,
    o.est_done_at,
    o.total,
    o.paid_amount,
    o.payment_status,
    o.notes,
    o.created_at,
    split_part(c.full_name, ' ', 1),
    coalesce((
      select jsonb_agg(jsonb_build_object(
        'status', h.status,
        'at', h.created_at,
        'note', h.note
      ) order by h.created_at)
      from public.order_status_history h
      where h.order_id = o.id
    ), '[]'::jsonb),
    coalesce((
      select jsonb_agg(jsonb_build_object(
        'service_name', s.name,
        'qty', oi.qty,
        'unit', s.unit,
        'unit_price', oi.unit_price,
        'subtotal', oi.subtotal
      ) order by oi.id)
      from public.order_items oi
      join public.services s on s.id = oi.service_id
      where oi.order_id = o.id
    ), '[]'::jsonb)
  from public.orders o
  join public.customers c on c.id = o.customer_id
  where o.tracking_code = upper(trim(p_code))
     or (
       o.receipt_no = upper(trim(p_code))
       and p_phone_last4 ~ '^[0-9]{4}$'
       and right(c.phone, 4) = p_phone_last4
     )
  limit 1;
$$;
revoke all on function public.track_order(text, text) from public, anon, authenticated;
grant execute on function public.track_order(text, text) to service_role;

notify pgrst, 'reload schema';
commit;
