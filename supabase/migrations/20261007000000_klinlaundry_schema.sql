-- =====================================================================
-- KlinLaundry Database Schema Migration
-- Version: 2.0
-- Platform: Supabase (PostgreSQL 15+)
-- Features: Auth, Profiles, Customers, Services, Orders, Order Items,
--           Payments, Order Status History, Photos, Notifications,
--           Device Tokens, Business Settings, RLS & Triggers
-- =====================================================================

-- 1. EXTENSIONS
create extension if not exists pgcrypto;

-- 2. ENUM TYPES
do $$ begin
  create type public.user_role as enum ('customer', 'cashier', 'admin');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.order_status as enum (
    'received',   -- Diterima
    'weighed',    -- Ditimbang/Dicek
    'washing',    -- Dicuci
    'drying',     -- Dikeringkan
    'ironing',    -- Disetrika/Dilipat
    'ready',      -- Siap Diambil
    'done',       -- Selesai
    'cancelled'   -- Dibatalkan
  );
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.service_unit as enum ('kg', 'pcs', 'pair', 'm2');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.payment_method as enum ('cash', 'transfer', 'qris');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.payment_state as enum ('pending', 'paid', 'failed');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.pay_status as enum ('unpaid', 'partial', 'paid');
exception when duplicate_object then null; end $$;

-- 3. PROFILES TABLE (1:1 with auth.users)
create table if not exists public.profiles (
  id          uuid primary key references auth.users(id) on delete cascade,
  full_name   text not null,
  phone       text unique check (phone is null or phone ~ '^\+62[0-9]{8,13}$'),
  role        public.user_role not null default 'customer',
  avatar_url  text,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- 4. CUSTOMERS TABLE (Can exist without auth account for walk-in clients)
create table if not exists public.customers (
  id          uuid primary key default gen_random_uuid(),
  profile_id  uuid unique references public.profiles(id) on delete set null,
  full_name   text not null,
  phone       text not null unique check (phone ~ '^\+62[0-9]{8,13}$'),
  address     text,
  notes       text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- 5. SERVICES CATALOG
create table if not exists public.services (
  id                    uuid primary key default gen_random_uuid(),
  name                  text not null,
  description           text,
  unit                  public.service_unit not null default 'kg',
  price                 numeric(12,2) not null check (price >= 0),
  express_surcharge_pct numeric(5,2)  not null default 0 check (express_surcharge_pct >= 0),
  est_hours             int not null default 48 check (est_hours > 0),
  icon_name             text default 'sparkles',
  is_active             boolean not null default true,
  created_at            timestamptz not null default now()
);

-- 6. ORDERS TABLE
create sequence if not exists public.receipt_seq;

create table if not exists public.orders (
  id             uuid primary key default gen_random_uuid(),
  receipt_no     text not null unique default
                   ('KL-' || to_char(now() at time zone 'Asia/Jakarta', 'YYMMDD') || '-' || lpad(nextval('public.receipt_seq')::text, 4, '0')),
  tracking_code  text not null unique default upper(encode(gen_random_bytes(4), 'hex')),
  customer_id    uuid not null references public.customers(id),
  cashier_id     uuid references public.profiles(id),
  status         public.order_status not null default 'received',
  is_express     boolean not null default false,
  subtotal       numeric(12,2) not null default 0 check (subtotal >= 0),
  discount       numeric(12,2) not null default 0 check (discount >= 0),
  total          numeric(12,2) not null default 0 check (total >= 0),
  paid_amount    numeric(12,2) not null default 0 check (paid_amount >= 0),
  payment_status public.pay_status not null default 'unpaid',
  est_done_at    timestamptz,
  notes          text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

-- 7. ORDER ITEMS
create table if not exists public.order_items (
  id          uuid primary key default gen_random_uuid(),
  order_id    uuid not null references public.orders(id) on delete cascade,
  service_id  uuid not null references public.services(id),
  qty         numeric(8,2) not null check (qty > 0),
  unit_price  numeric(12,2) not null check (unit_price >= 0),
  subtotal    numeric(12,2) generated always as (round(qty * unit_price, 2)) stored
);

-- 8. PAYMENTS
create table if not exists public.payments (
  id           uuid primary key default gen_random_uuid(),
  order_id     uuid not null references public.orders(id) on delete cascade,
  method       public.payment_method not null,
  amount       numeric(12,2) not null check (amount > 0),
  state        public.payment_state not null default 'paid',
  reference    text,
  received_by  uuid references public.profiles(id),
  paid_at      timestamptz not null default now()
);

-- 9. ORDER STATUS HISTORY (Audit Trail)
create table if not exists public.order_status_history (
  id          bigint generated always as identity primary key,
  order_id    uuid not null references public.orders(id) on delete cascade,
  status      public.order_status not null,
  changed_by  uuid references public.profiles(id),
  note        text,
  created_at  timestamptz not null default now()
);

-- 10. ORDER PHOTOS
create table if not exists public.order_photos (
  id          uuid primary key default gen_random_uuid(),
  order_id    uuid not null references public.orders(id) on delete cascade,
  path        text not null,
  caption     text,
  created_at  timestamptz not null default now()
);

-- 11. NOTIFICATIONS
create table if not exists public.notifications (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles(id) on delete cascade,
  order_id    uuid references public.orders(id) on delete cascade,
  title       text not null,
  body        text not null,
  is_read     boolean not null default false,
  created_at  timestamptz not null default now()
);

-- 12. DEVICE TOKENS (Push Notification)
create table if not exists public.device_tokens (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles(id) on delete cascade,
  token       text not null unique,
  platform    text not null check (platform in ('android', 'ios', 'web')),
  created_at  timestamptz not null default now()
);

-- 13. BUSINESS SETTINGS (Singleton)
create table if not exists public.business_settings (
  id                    int primary key default 1 check (id = 1),
  business_name         text not null default 'KlinLaundry',
  tagline               text default 'Bersih, Higienis & Tepat Waktu',
  address               text default 'Jl. Melati No. 42, Kebayoran Baru, Jakarta Selatan',
  phone                 text default '+6281234567890',
  whatsapp              text default '+6281234567890',
  open_hours            text default 'Setiap Hari: 07.00 - 21.00 WIB',
  logo_path             text,
  pickup_reminder_days  int not null default 3,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);

-- Insert default settings row if missing
insert into public.business_settings (id, business_name)
values (1, 'KlinLaundry')
on conflict (id) do nothing;

-- 14. INDEXES
create index if not exists idx_orders_customer_id on public.orders (customer_id);
create index if not exists idx_orders_status on public.orders (status);
create index if not exists idx_orders_created_at on public.orders (created_at desc);
create index if not exists idx_orders_receipt_no on public.orders (receipt_no);
create index if not exists idx_orders_tracking_code on public.orders (tracking_code);
create index if not exists idx_order_items_order_id on public.order_items (order_id);
create index if not exists idx_payments_order_id on public.payments (order_id);
create index if not exists idx_order_status_history_order on public.order_status_history (order_id, created_at);
create index if not exists idx_notifications_user on public.notifications (user_id, is_read, created_at desc);
create index if not exists idx_customers_phone on public.customers (phone);

-- =====================================================================
-- 15. HELPER FUNCTIONS & TRIGGERS
-- =====================================================================

-- Helper: Get authenticated user's role
create or replace function public.get_my_role()
returns public.user_role language sql stable security definer set search_path = public as $$
  select role from public.profiles where id = auth.uid() and is_active;
$$;

-- Helper: Check if user is staff (cashier or admin)
create or replace function public.is_staff()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((
    select role in ('cashier', 'admin')
    from public.profiles
    where id = auth.uid() and is_active
  ), false);
$$;

-- Trigger: Touch updated_at automatically
create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_orders_touch on public.orders;
create trigger trg_orders_touch
before update on public.orders
for each row execute function public.touch_updated_at();

-- Trigger: Handle new auth user registration
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_phone text := case when new.phone is null then null else '+' || ltrim(new.phone, '+') end;
  v_name  text := coalesce(new.raw_user_meta_data->>'full_name', 'Pelanggan');
begin
  insert into public.profiles (id, full_name, phone)
  values (new.id, v_name, v_phone)
  on conflict (id) do update set
    full_name = excluded.full_name,
    phone = coalesce(excluded.phone, public.profiles.phone);

  -- Link walk-in customer record if phone matches
  if v_phone is not null then
    update public.customers
    set profile_id = new.id
    where phone = v_phone and profile_id is null;
  end if;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_user();

-- Helper & Trigger: Recalculate order subtotal and total
create or replace function public.recalc_order_total(p_order uuid)
returns void language sql security definer set search_path = public as $$
  update public.orders o
  set subtotal = coalesce((select sum(subtotal) from public.order_items where order_id = p_order), 0),
      total    = greatest(coalesce((select sum(subtotal) from public.order_items where order_id = p_order), 0) - o.discount, 0)
  where o.id = p_order;
$$;

create or replace function public.trg_items_recalc()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform public.recalc_order_total(coalesce(new.order_id, old.order_id));
  return null;
end;
$$;

drop trigger if exists trg_items_recalc on public.order_items;
create trigger trg_items_recalc
after insert or update or delete on public.order_items
for each row execute function public.trg_items_recalc();

-- Trigger: Enforce status progression order
create or replace function public.enforce_status_flow()
returns trigger language plpgsql as $$
begin
  if new.status = old.status then return new; end if;

  -- Locked once completed or cancelled
  if old.status in ('done', 'cancelled') then
    raise exception 'Pesanan sudah berstatus % dan tidak dapat diubah lagi.', old.status;
  end if;

  -- Block rollback unless authorized session flag is set
  if new.status <> 'cancelled' and new.status < old.status
     and coalesce(current_setting('app.allow_rollback', true), 'off') <> 'on' then
    raise exception 'Status tidak boleh mundur secara langsung. Gunakan fungsi rollback_order_status().';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_enforce_status_flow on public.orders;
create trigger trg_enforce_status_flow
before update of status on public.orders
for each row execute function public.enforce_status_flow();

-- Trigger: Record order status history and push in-app notification
create or replace function public.on_order_status_change()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_user  uuid;
  v_label text;
begin
  if tg_op = 'UPDATE' and new.status is not distinct from old.status then
    return new;
  end if;

  -- Audit history log
  insert into public.order_status_history (order_id, status, changed_by)
  values (new.id, new.status, auth.uid());

  -- Customer profile lookup
  select profile_id into v_user from public.customers where id = new.customer_id;

  v_label := case new.status
    when 'received'  then 'Cucian Diterima & Masuk Antrean'
    when 'weighed'   then 'Cucian Telah Ditimbang & Dicek'
    when 'washing'   then 'Sedang Dalam Proses Pencucian'
    when 'drying'    then 'Sedang Dalam Proses Pengeringan'
    when 'ironing'   then 'Sedang Disetrika & Dilipat Rapi'
    when 'ready'     then 'Cucian Bersih & Siap Diambil!'
    when 'done'      then 'Cucian Selesai Diambil'
    when 'cancelled' then 'Pesanan Dibatalkan'
    else null end;

  if v_user is not null and v_label is not null then
    insert into public.notifications (user_id, order_id, title, body)
    values (
      v_user,
      new.id,
      'Pembaruan Status Cucian',
      'Pesanan ' || new.receipt_no || ': ' || v_label
    );
  end if;

  return new;
end;
$$;

drop trigger if exists trg_order_status on public.orders;
create trigger trg_order_status
after insert or update of status on public.orders
for each row execute function public.on_order_status_change();

-- Trigger: Synchronize payments to order paid_amount & payment_status
create or replace function public.sync_payment()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_order uuid := coalesce(new.order_id, old.order_id);
  v_paid  numeric;
  v_total numeric;
begin
  select coalesce(sum(amount), 0) into v_paid
  from public.payments
  where order_id = v_order and state = 'paid';

  select total into v_total from public.orders where id = v_order;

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

drop trigger if exists trg_sync_payment on public.payments;
create trigger trg_sync_payment
after insert or update or delete on public.payments
for each row execute function public.sync_payment();

-- =====================================================================
-- 16. RPC FUNCTIONS (Guest Tracking, Rollback, Admin Reports)
-- =====================================================================

-- Guest tracking: Publicly accessible through Edge Function with rate limiting
create or replace function public.track_order(p_code text, p_phone_last4 text default null)
returns table (
  receipt_no          text,
  status              public.order_status,
  is_express          boolean,
  est_done_at         timestamptz,
  total               numeric,
  paid_amount         numeric,
  payment_status      public.pay_status,
  customer_first_name text,
  history             jsonb
)
language sql stable security definer set search_path = public as $$
  select
    o.receipt_no,
    o.status,
    o.is_express,
    o.est_done_at,
    o.total,
    o.paid_amount,
    o.payment_status,
    split_part(c.full_name, ' ', 1) as customer_first_name,
    coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'status', h.status,
          'at', h.created_at,
          'note', h.note
        ) order by h.created_at
      )
      from public.order_status_history h
      where h.order_id = o.id
    ), '[]'::jsonb) as history
  from public.orders o
  join public.customers c on c.id = o.customer_id
  where o.tracking_code = upper(trim(p_code))
     or (
       o.receipt_no = upper(trim(p_code))
       and p_phone_last4 is not null
       and right(c.phone, 4) = p_phone_last4
     )
  limit 1;
$$;

revoke all on function public.track_order(text, text) from public, anon, authenticated;
grant execute on function public.track_order(text, text) to service_role;

-- Rollback order status with mandatory reason note
create or replace function public.rollback_order_status(
  p_order uuid,
  p_status public.order_status,
  p_note text
)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_staff() then
    raise exception 'Akses ditolak: Hanya staf/kasir yang dapat memundurkan status.';
  end if;

  if coalesce(trim(p_note), '') = '' then
    raise exception 'Alasan wajib diisi ketika memundurkan status cucian.';
  end if;

  perform set_config('app.allow_rollback', 'on', true);
  update public.orders set status = p_status where id = p_order;

  -- Add note to the latest status history entry
  update public.order_status_history
  set note = 'Mundur status: ' || p_note
  where id = (select max(id) from public.order_status_history where order_id = p_order);
end;
$$;

-- Admin Revenue Report
create or replace function public.report_revenue(p_from date, p_to date)
returns table (
  day date,
  order_count bigint,
  total_revenue numeric,
  cash_amount numeric,
  non_cash_amount numeric
)
language plpgsql stable security definer set search_path = public as $$
begin
  if public.get_my_role() is distinct from 'admin' then
    raise exception 'Akses ditolak: Hanya admin yang berhak mengakses laporan keuangan.';
  end if;

  return query
    select
      (o.created_at at time zone 'Asia/Jakarta')::date as day,
      count(o.id) as order_count,
      coalesce(sum(o.total), 0) as total_revenue,
      coalesce(sum(case when p.method = 'cash' then p.amount else 0 end), 0) as cash_amount,
      coalesce(sum(case when p.method in ('transfer', 'qris') then p.amount else 0 end), 0) as non_cash_amount
    from public.orders o
    left join public.payments p on p.order_id = o.id and p.state = 'paid'
    where o.status <> 'cancelled'
      and (o.created_at at time zone 'Asia/Jakarta')::date between p_from and p_to
    group by 1
    order by 1;
end;
$$;

-- =====================================================================
-- 17. ROW LEVEL SECURITY (RLS) POLICIES
-- =====================================================================

alter table public.profiles             enable row level security;
alter table public.customers            enable row level security;
alter table public.services             enable row level security;
alter table public.orders               enable row level security;
alter table public.order_items          enable row level security;
alter table public.payments             enable row level security;
alter table public.order_status_history enable row level security;
alter table public.order_photos         enable row level security;
alter table public.notifications        enable row level security;
alter table public.device_tokens        enable row level security;
alter table public.business_settings    enable row level security;

-- PROFILES
create policy profiles_select on public.profiles for select to authenticated
  using (id = (select auth.uid()) or public.is_staff());

create policy profiles_update_self on public.profiles for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

revoke update on public.profiles from authenticated;
grant update (full_name, avatar_url) on public.profiles to authenticated;

-- CUSTOMERS
create policy customers_select on public.customers for select to authenticated
  using (profile_id = (select auth.uid()) or public.is_staff());

create policy customers_staff_write on public.customers for all to authenticated
  using (public.is_staff()) with check (public.is_staff());

-- SERVICES
create policy services_select on public.services for select to anon, authenticated
  using (is_active or public.is_staff());

create policy services_admin_write on public.services for all to authenticated
  using (public.get_my_role() = 'admin') with check (public.get_my_role() = 'admin');

-- ORDERS
create policy orders_select on public.orders for select to authenticated
  using (
    public.is_staff()
    or customer_id in (select id from public.customers where profile_id = (select auth.uid()))
  );

create policy orders_staff_insert on public.orders for insert to authenticated
  with check (public.is_staff());

create policy orders_staff_update on public.orders for update to authenticated
  using (public.is_staff()) with check (public.is_staff());

-- ORDER ITEMS
create policy items_select on public.order_items for select to authenticated
  using (exists (select 1 from public.orders o where o.id = order_id));

create policy items_staff_write on public.order_items for all to authenticated
  using (public.is_staff()) with check (public.is_staff());

-- PAYMENTS
create policy payments_select on public.payments for select to authenticated
  using (exists (select 1 from public.orders o where o.id = order_id));

create policy payments_staff_insert on public.payments for insert to authenticated
  with check (public.is_staff());

-- ORDER STATUS HISTORY
create policy history_select on public.order_status_history for select to authenticated
  using (exists (select 1 from public.orders o where o.id = order_id));

-- ORDER PHOTOS
create policy photos_select on public.order_photos for select to authenticated
  using (exists (select 1 from public.orders o where o.id = order_id));

create policy photos_staff_write on public.order_photos for all to authenticated
  using (public.is_staff()) with check (public.is_staff());

-- NOTIFICATIONS
create policy notif_select on public.notifications for select to authenticated
  using (user_id = (select auth.uid()));

create policy notif_mark_read on public.notifications for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

revoke update on public.notifications from authenticated;
grant update (is_read) on public.notifications to authenticated;

-- DEVICE TOKENS
create policy tokens_own on public.device_tokens for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- BUSINESS SETTINGS
create policy settings_select on public.business_settings for select to anon, authenticated
  using (true);

create policy settings_admin_update on public.business_settings for update to authenticated
  using (public.get_my_role() = 'admin') with check (public.get_my_role() = 'admin');

-- 18. SUPABASE REALTIME CONFIGURATION
do $$ begin
  alter publication supabase_realtime add table public.orders;
  alter publication supabase_realtime add table public.notifications;
exception when others then null; end $$;
