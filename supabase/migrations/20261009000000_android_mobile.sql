-- KlinLaundry Android app: atomic order creation and grants used by the native client.

-- Express fees are calculated from each service's configured surcharge percentage.
create or replace function public.recalc_order_total(p_order uuid)
returns void
language sql
security definer
set search_path = public
as $$
  update public.orders o
  set subtotal = coalesce((
        select sum(oi.subtotal)
        from public.order_items oi
        where oi.order_id = p_order
      ), 0),
      total = greatest(
        coalesce((
          select sum(oi.subtotal)
          from public.order_items oi
          where oi.order_id = p_order
        ), 0)
        + case when o.is_express then coalesce((
            select round(sum(oi.subtotal * s.express_surcharge_pct / 100), 2)
            from public.order_items oi
            join public.services s on s.id = oi.service_id
            where oi.order_id = p_order
          ), 0) else 0 end
        - o.discount,
        0
      )
  where o.id = p_order;
$$;

revoke all on function public.recalc_order_total(uuid) from public, anon, authenticated;

do $$
declare
  v_order uuid;
begin
  for v_order in select id from public.orders loop
    perform public.recalc_order_total(v_order);
  end loop;
end;
$$;

create or replace function public.sync_payment()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order uuid := coalesce(new.order_id, old.order_id);
  v_paid numeric;
  v_total numeric;
begin
  select coalesce(sum(amount), 0) into v_paid
  from public.payments
  where order_id = v_order and state = 'paid';

  select total into v_total from public.orders where id = v_order;
  if v_total is not null and v_paid > v_total then
    raise exception 'Pembayaran melebihi total nota.';
  end if;

  update public.orders
  set paid_amount = v_paid,
      payment_status = case
        when v_paid >= v_total and v_total > 0 then 'paid'::public.pay_status
        when v_paid > 0 then 'partial'::public.pay_status
        else 'unpaid'::public.pay_status
      end
  where id = v_order;

  return null;
end;
$$;

-- Preserve payment rows for the included demo receipts when upgrading an already seeded project.
insert into public.payments (id, order_id, method, amount, state)
select x.payment_id, o.id, x.method::public.payment_method, x.amount, 'paid'
from (values
  ('44444444-4444-4444-4444-444444444301'::uuid, 'KL-261007-1001', 'qris', 62500::numeric),
  ('44444444-4444-4444-4444-444444444302'::uuid, 'KL-261007-1002', 'cash', 20000::numeric)
) as x(payment_id, receipt_no, method, amount)
join public.orders o on o.receipt_no = x.receipt_no
where not exists (select 1 from public.payments p where p.order_id = o.id)
on conflict (id) do nothing;

-- Link phone OTP accounts to existing customers, or create their customer profile.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_phone text := case when new.phone is null then null else '+' || ltrim(new.phone, '+') end;
  v_name text := coalesce(nullif(trim(new.raw_user_meta_data->>'full_name'), ''), 'Pelanggan');
begin
  insert into public.profiles (id, full_name, phone)
  values (new.id, v_name, v_phone)
  on conflict (id) do update set
    full_name = excluded.full_name,
    phone = coalesce(excluded.phone, public.profiles.phone);

  if v_phone is not null then
    update public.customers
    set profile_id = new.id
    where phone = v_phone and profile_id is null;

    if not found then
      insert into public.customers (profile_id, full_name, phone)
      values (new.id, v_name, v_phone)
      on conflict (phone) do update
        set profile_id = coalesce(public.customers.profile_id, excluded.profile_id);
    end if;
  end if;

  return new;
end;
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
  v_total numeric;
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
    customer_id, cashier_id, status, is_express, discount, est_done_at, notes
  ) values (
    v_customer_id,
    auth.uid(),
    'received',
    coalesce(p_is_express, false),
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

-- Keep SQL grants aligned with the existing RLS policies. RLS remains the row-level guard.
grant usage on schema public to anon, authenticated;
grant usage on type public.user_role, public.order_status, public.service_unit,
  public.payment_method, public.payment_state, public.pay_status to anon, authenticated;
grant select on public.services, public.business_settings to anon, authenticated;
grant select on public.profiles to authenticated;
grant update (full_name, avatar_url) on public.profiles to authenticated;
grant select, insert, update on public.customers to authenticated;
grant select, insert, update on public.orders to authenticated;
grant select, insert, update, delete on public.order_items to authenticated;
grant select, insert on public.payments to authenticated;
grant select on public.order_status_history to authenticated;
grant select, insert, update, delete on public.order_photos to authenticated;
grant select on public.notifications to authenticated;
grant update (is_read) on public.notifications to authenticated;
grant select, insert, update, delete on public.device_tokens to authenticated;
grant update on public.business_settings to authenticated;
grant insert, update on public.services to authenticated;

-- Attach existing phone-auth users to their walk-in customer rows and create missing rows.
insert into public.profiles (id, full_name, phone)
select
  u.id,
  coalesce(nullif(trim(u.raw_user_meta_data->>'full_name'), ''), 'Pelanggan'),
  case when u.phone is null then null else '+' || ltrim(u.phone, '+') end
from auth.users u
on conflict (id) do nothing;

update public.customers c
set profile_id = u.id
from auth.users u
where c.profile_id is null
  and c.phone = '+' || ltrim(coalesce(u.phone, ''), '+');

insert into public.customers (profile_id, full_name, phone)
select p.id, p.full_name, p.phone
from public.profiles p
where p.phone is not null
  and not exists (select 1 from public.customers c where c.phone = p.phone)
on conflict (phone) do nothing;
