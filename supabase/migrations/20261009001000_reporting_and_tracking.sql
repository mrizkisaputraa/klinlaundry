-- Correct owner summaries and put guest order tracking behind an edge function.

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
      select (o.created_at at time zone 'Asia/Jakarta')::date as report_day,
             coalesce(sum(p.amount) filter (where p.method = 'cash'), 0)::numeric as cash,
             coalesce(sum(p.amount) filter (where p.method in ('transfer', 'qris')), 0)::numeric as non_cash
      from public.orders o
      join public.payments p on p.order_id = o.id and p.state = 'paid'
      where o.status <> 'cancelled'
        and (o.created_at at time zone 'Asia/Jakarta')::date between p_from and p_to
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
      count(*) filter (
        where o.status <> 'cancelled'
          and (o.created_at at time zone 'Asia/Jakarta')::date = v_today
      )::bigint,
      coalesce(sum(o.paid_amount) filter (
        where o.status <> 'cancelled'
          and (o.created_at at time zone 'Asia/Jakarta')::date = v_today
      ), 0)::numeric,
      count(*) filter (where o.status in ('received', 'weighed', 'washing', 'drying', 'ironing'))::bigint,
      count(*) filter (where o.status = 'ready')::bigint
    from public.orders o;
end;
$$;

revoke all on function public.report_owner_dashboard() from public, anon;
grant execute on function public.report_owner_dashboard() to authenticated;

create table if not exists public.track_order_rate_limits (
  client_ip text primary key,
  window_started_at timestamptz not null,
  attempts integer not null check (attempts > 0)
);
alter table public.track_order_rate_limits enable row level security;
revoke all on public.track_order_rate_limits from public, anon, authenticated;

create or replace function public.consume_tracking_attempt(p_client_ip text)
returns boolean
language plpgsql security definer set search_path = public as $$
declare
  v_attempts integer;
begin
  if coalesce(trim(p_client_ip), '') = '' then
    return false;
  end if;

  insert into public.track_order_rate_limits as limits (client_ip, window_started_at, attempts)
  values (p_client_ip, now(), 1)
  on conflict (client_ip) do update set
    attempts = case
      when limits.window_started_at < now() - interval '1 minute' then 1
      else limits.attempts + 1
    end,
    window_started_at = case
      when limits.window_started_at < now() - interval '1 minute' then now()
      else limits.window_started_at
    end
  returning attempts into v_attempts;

  delete from public.track_order_rate_limits
  where window_started_at < now() - interval '1 day';

  return v_attempts <= 30;
end;
$$;
revoke all on function public.consume_tracking_attempt(text) from public, anon, authenticated;
grant execute on function public.consume_tracking_attempt(text) to service_role;

drop function if exists public.track_order(text, text);
create function public.track_order(p_code text, p_phone_last4 text default null)
returns table (
  order_id uuid,
  receipt_no text,
  tracking_code text,
  status public.order_status,
  is_express boolean,
  subtotal numeric,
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
language sql stable security definer set search_path = public as $$
  select
    o.id,
    o.receipt_no,
    o.tracking_code,
    o.status,
    o.is_express,
    o.subtotal,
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

-- Raise tracking-code entropy for newly created receipts.
alter table public.orders alter column tracking_code
  set default upper(encode(gen_random_bytes(8), 'hex'));
