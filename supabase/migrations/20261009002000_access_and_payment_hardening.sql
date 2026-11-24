-- Restrict direct client writes and record payments atomically through RPC.

create or replace function public.is_active_user()
returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((
    select p.is_active from public.profiles p where p.id = auth.uid()
  ), false);
$$;
revoke all on function public.is_active_user() from public, anon;
grant execute on function public.is_active_user() to authenticated, service_role;

-- Inactive accounts may not read customer-owned records even when calling REST directly.
drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles for select to authenticated
  using (id = (select auth.uid()) or public.is_staff());

drop policy if exists profiles_update_self on public.profiles;
create policy profiles_update_self on public.profiles for update to authenticated
  using (id = (select auth.uid()) and public.is_active_user())
  with check (id = (select auth.uid()) and public.is_active_user());

drop policy if exists customers_select on public.customers;
create policy customers_select on public.customers for select to authenticated
  using (public.is_active_user() and (profile_id = (select auth.uid()) or public.is_staff()));

drop policy if exists orders_select on public.orders;
create policy orders_select on public.orders for select to authenticated
  using (
    public.is_active_user() and (
      public.is_staff()
      or customer_id in (select id from public.customers where profile_id = (select auth.uid()))
    )
  );

drop policy if exists notif_select on public.notifications;
create policy notif_select on public.notifications for select to authenticated
  using (public.is_active_user() and user_id = (select auth.uid()));

drop policy if exists notif_mark_read on public.notifications;
create policy notif_mark_read on public.notifications for update to authenticated
  using (public.is_active_user() and user_id = (select auth.uid()))
  with check (public.is_active_user() and user_id = (select auth.uid()));

drop policy if exists tokens_own on public.device_tokens;
create policy tokens_own on public.device_tokens for all to authenticated
  using (public.is_active_user() and user_id = (select auth.uid()))
  with check (public.is_active_user() and user_id = (select auth.uid()));

-- Only the workflow RPCs may create order rows or change line items.
revoke insert, update, delete on public.orders from public, anon, authenticated;
revoke insert, update, delete on public.order_items from public, anon, authenticated;
revoke insert, update, delete on public.payments from public, anon, authenticated;
revoke insert, update, delete on public.customers from public, anon, authenticated;
grant select on public.orders, public.order_items, public.payments, public.customers to authenticated;

drop policy if exists orders_staff_insert on public.orders;
drop policy if exists orders_staff_update on public.orders;
drop policy if exists items_staff_write on public.order_items;
drop policy if exists customers_staff_write on public.customers;
drop policy if exists payments_staff_insert on public.payments;

create or replace function public.advance_order_status(p_order uuid)
returns public.order_status
language plpgsql security definer set search_path = public as $$
declare
  v_status public.order_status;
  v_next public.order_status;
  v_total numeric;
  v_paid numeric;
begin
  if not public.is_staff() then
    raise exception 'Akses ditolak: hanya kasir atau pemilik yang dapat memperbarui status.';
  end if;

  select o.status, o.total, o.paid_amount
  into v_status, v_total, v_paid
  from public.orders o
  where o.id = p_order
  for update;
  if not found then raise exception 'Pesanan tidak ditemukan.'; end if;

  v_next := case v_status
    when 'received' then 'weighed'::public.order_status
    when 'weighed' then 'washing'::public.order_status
    when 'washing' then 'drying'::public.order_status
    when 'drying' then 'ironing'::public.order_status
    when 'ironing' then 'ready'::public.order_status
    when 'ready' then 'done'::public.order_status
    else null
  end;
  if v_next is null then raise exception 'Status pesanan ini tidak dapat dimajukan.'; end if;
  if v_next = 'done' and v_total > v_paid then
    raise exception 'Terima sisa pembayaran sebelum menandai pesanan selesai.';
  end if;

  update public.orders set status = v_next where id = p_order;
  return v_next;
end;
$$;
revoke all on function public.advance_order_status(uuid) from public, anon;
grant execute on function public.advance_order_status(uuid) to authenticated;

create or replace function public.set_service_active(p_service uuid, p_active boolean)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.get_my_role() is distinct from 'admin' then
    raise exception 'Akses ditolak: hanya pemilik yang dapat mengelola layanan.';
  end if;
  update public.services set is_active = p_active where id = p_service;
  if not found then raise exception 'Layanan tidak ditemukan.'; end if;
end;
$$;
revoke all on function public.set_service_active(uuid, boolean) from public, anon;
grant execute on function public.set_service_active(uuid, boolean) to authenticated;

create or replace function public.record_order_payment(
  p_order uuid,
  p_amount numeric,
  p_method public.payment_method
)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_total numeric;
  v_paid numeric;
begin
  if not public.is_staff() then
    raise exception 'Akses ditolak: hanya kasir atau pemilik yang dapat menerima pembayaran.';
  end if;
  if p_amount is null or p_amount <= 0 or p_method is null then
    raise exception 'Jumlah dan metode pembayaran tidak valid.';
  end if;

  select o.total into v_total
  from public.orders o
  where o.id = p_order and o.status <> 'cancelled'
  for update;
  if not found then
    raise exception 'Pesanan tidak ditemukan atau sudah dibatalkan.';
  end if;

  select coalesce(sum(p.amount), 0) into v_paid
  from public.payments p
  where p.order_id = p_order and p.state = 'paid';
  if p_amount > v_total - v_paid then
    raise exception 'Pembayaran melebihi sisa tagihan.';
  end if;

  insert into public.payments (order_id, method, amount, state, received_by)
  values (p_order, p_method, p_amount, 'paid', auth.uid());
end;
$$;

revoke all on function public.record_order_payment(uuid, numeric, public.payment_method) from public, anon;
grant execute on function public.record_order_payment(uuid, numeric, public.payment_method) to authenticated;

-- Report sales by order date and cash flow by the time a payment was received.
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
  if p_from is null or p_to is null or p_from > p_to then
    raise exception 'Rentang tanggal laporan tidak valid.';
  end if;

  return query
    with order_totals as (
      select (o.created_at at time zone 'Asia/Jakarta')::date as report_day,
             count(*)::bigint as orders,
             coalesce(sum(o.total), 0)::numeric as revenue
      from public.orders o
      where o.status <> 'cancelled'
        and (o.created_at at time zone 'Asia/Jakarta')::date between p_from and p_to
      group by 1
    ), payment_totals as (
      select (p.paid_at at time zone 'Asia/Jakarta')::date as report_day,
             coalesce(sum(p.amount) filter (where p.method = 'cash'), 0)::numeric as cash,
             coalesce(sum(p.amount) filter (where p.method in ('transfer', 'qris')), 0)::numeric as non_cash
      from public.payments p
      join public.orders o on o.id = p.order_id
      where p.state = 'paid' and o.status <> 'cancelled'
        and (p.paid_at at time zone 'Asia/Jakarta')::date between p_from and p_to
      group by 1
    )
    select coalesce(o.report_day, p.report_day),
           coalesce(o.orders, 0),
           coalesce(o.revenue, 0),
           coalesce(p.cash, 0),
           coalesce(p.non_cash, 0)
    from order_totals o
    full outer join payment_totals p using (report_day)
    order by 1;
end;
$$;
revoke all on function public.report_revenue(date, date) from public, anon;
grant execute on function public.report_revenue(date, date) to authenticated;

create or replace function public.report_owner_dashboard()
returns table (
  order_count bigint,
  paid_amount numeric,
  in_progress_count bigint,
  ready_count bigint
)
language plpgsql stable security definer set search_path = public as $$
declare
  v_today date := (now() at time zone 'Asia/Jakarta')::date;
begin
  if public.get_my_role() is distinct from 'admin' then
    raise exception 'Akses ditolak: Hanya admin yang berhak mengakses ringkasan usaha.';
  end if;

  return query
    select
      (select count(*)::bigint from public.orders o
       where o.status <> 'cancelled'
         and (o.created_at at time zone 'Asia/Jakarta')::date = v_today),
      (select coalesce(sum(p.amount), 0)::numeric
       from public.payments p join public.orders o on o.id = p.order_id
       where p.state = 'paid' and o.status <> 'cancelled'
         and (p.paid_at at time zone 'Asia/Jakarta')::date = v_today),
      (select count(*)::bigint from public.orders o
       where o.status in ('received', 'weighed', 'washing', 'drying', 'ironing')),
      (select count(*)::bigint from public.orders o where o.status = 'ready');
end;
$$;
revoke all on function public.report_owner_dashboard() from public, anon;
grant execute on function public.report_owner_dashboard() to authenticated;
