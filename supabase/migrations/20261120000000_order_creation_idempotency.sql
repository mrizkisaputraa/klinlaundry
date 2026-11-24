begin;

-- A request ID makes a cashier retry safe when the network drops after the
-- database commits but before the browser receives the response.
create table if not exists public.laundry_order_requests (
  actor_id uuid not null references auth.users(id) on delete cascade,
  request_id uuid not null,
  request_payload jsonb not null,
  response_payload jsonb not null,
  created_at timestamptz not null default now(),
  primary key (actor_id, request_id)
);

alter table public.laundry_order_requests enable row level security;
revoke all on table public.laundry_order_requests from public, anon, authenticated;

create or replace function public.create_laundry_order_multi_idempotent(
  p_request_id uuid,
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
  v_actor_id uuid := auth.uid();
  v_payload jsonb;
  v_existing_payload jsonb;
  v_response jsonb;
begin
  if v_actor_id is null or not public.is_staff() then
    raise exception 'Akses ditolak: hanya kasir atau pemilik yang dapat membuat pesanan.';
  end if;
  if p_request_id is null then
    raise exception 'ID permintaan transaksi tidak valid. Muat ulang form lalu coba lagi.';
  end if;

  v_payload := jsonb_build_object(
    'customer_id', p_customer_id,
    'customer_name', p_customer_name,
    'customer_phone', p_customer_phone,
    'items', p_items,
    'is_express', p_is_express,
    'discount', p_discount,
    'paid_amount', p_paid_amount,
    'payment_method', p_payment_method::text,
    'notes', p_notes
  );

  -- Serialize simultaneous retries for the same user and request ID.
  perform pg_advisory_xact_lock(hashtext(v_actor_id::text), hashtext(p_request_id::text));

  select request_payload, response_payload
  into v_existing_payload, v_response
  from public.laundry_order_requests
  where actor_id = v_actor_id and request_id = p_request_id
  for update;

  if found then
    if v_existing_payload is distinct from v_payload then
      raise exception 'Permintaan ini sudah dipakai untuk transaksi lain. Periksa daftar pesanan sebelum membuat nota baru.';
    end if;
    return jsonb_set(v_response, '{deduplicated}', 'true'::jsonb, true);
  end if;

  v_response := public.create_laundry_order_multi(
    p_customer_id,
    p_customer_name,
    p_customer_phone,
    p_items,
    p_is_express,
    p_discount,
    p_paid_amount,
    p_payment_method,
    p_notes
  );

  insert into public.laundry_order_requests (
    actor_id, request_id, request_payload, response_payload
  ) values (
    v_actor_id,
    p_request_id,
    v_payload,
    jsonb_set(v_response, '{deduplicated}', 'false'::jsonb, true)
  );

  return jsonb_set(v_response, '{deduplicated}', 'false'::jsonb, true);
end;
$$;

revoke all on function public.create_laundry_order_multi_idempotent(
  uuid, uuid, text, text, jsonb, boolean, numeric, numeric, public.payment_method, text
) from public, anon;
grant execute on function public.create_laundry_order_multi_idempotent(
  uuid, uuid, text, text, jsonb, boolean, numeric, numeric, public.payment_method, text
) to authenticated;

notify pgrst, 'reload schema';
commit;
