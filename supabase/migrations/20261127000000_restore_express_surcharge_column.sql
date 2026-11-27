begin;

-- Repair databases where newer order RPC migrations were applied without the
-- workflow migration that adds and backfills the Express surcharge column.
do $$
begin
  if not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'orders'
      and column_name = 'express_surcharge'
  ) then
    alter table public.orders
      add column express_surcharge numeric(12,2) not null default 0;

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

notify pgrst, 'reload schema';
commit;
