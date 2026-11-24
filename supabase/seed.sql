-- =====================================================================
-- KlinLaundry Development & Demo Seed Data
-- =====================================================================

-- 1. BUSINESS SETTINGS
insert into public.business_settings (
  id, business_name, tagline, address, phone, whatsapp, open_hours, pickup_reminder_days
) values (
  1,
  'KlinLaundry Express & Care',
  'Bersih, Wangi & Tepat Waktu',
  'Jl. Senopati Raya No. 18, Kebayoran Baru, Jakarta Selatan 12190',
  '+628118899001',
  '+628118899001',
  'Senin - Minggu: 07.00 - 21.00 WIB',
  3
)
on conflict (id) do update set
  business_name = excluded.business_name,
  address = excluded.address;

-- 2. SERVICES
insert into public.services (id, name, description, unit, price, express_surcharge_pct, est_hours, icon_name, is_active) values
('11111111-1111-1111-1111-111111111101', 'Cuci Komplit (Cuci + Kering + Setrika)', 'Pakaian dicuci bersih, dikeringkan, disetrika rapi dan dikemas rapi wangi.', 'kg', 9000, 50, 48, 'sparkles', true),
('11111111-1111-1111-1111-111111111102', 'Cuci Kering Lipat', 'Pencucian higienis dan pengeringan maksimal, dilipat tanpa setrika.', 'kg', 7000, 50, 24, 'wind', true),
('11111111-1111-1111-1111-111111111103', 'Setrika Saja (Steam Ironing)', 'Setrika uap halus untuk pakaian kusut Anda, wangi tahan lama.', 'kg', 6000, 50, 24, 'flame', true),
('11111111-1111-1111-1111-111111111104', 'Bed Cover King / Queen', 'Perawatan khusus bed cover tebal, pencucian mendalam bebas tungau.', 'pcs', 35000, 30, 72, 'bed', true),
('11111111-1111-1111-1111-111111111105', 'Cuci Sepatu Sneaker / Canvas', 'Deep clean sol dan bahan luar tanpa merusak warna & tekstur.', 'pair', 45000, 40, 48, 'footprints', true),
('11111111-1111-1111-1111-111111111106', 'Dry Clean Jas / Blazer', 'Pencucian premium profesional untuk pakaian formal berbahan wol/katun halus.', 'pcs', 55000, 50, 72, 'shirt', true)
on conflict (id) do nothing;

-- 3. CUSTOMERS
insert into public.customers (id, full_name, phone, address, notes) values
('22222222-2222-2222-2222-222222222201', 'Rina Wulandari', '+6281234567890', 'Apartemen Sudirman Tower Lt. 12', 'Pelanggan setia mingguan. Suka parfum aroma sakura.'),
('22222222-2222-2222-2222-222222222202', 'Bu Sari Rahayu', '+6281298765432', 'Jl. Kemang Timur No. 4B', 'Minta dipisahkan pakaian warna putih saat dicuci.'),
('22222222-2222-2222-2222-222222222203', 'Budi Santoso', '+6281311223344', 'Jl. Tebet Barat Dalam VII No. 12', 'Sering ambil sore hari setelah jam kantor.')
on conflict (id) do nothing;

-- 4. ORDERS DEMO
-- Order 1: Bu Rina - Siap Diambil (Ready)
insert into public.orders (
  id, receipt_no, tracking_code, customer_id, status, is_express, subtotal, discount, total, paid_amount, payment_status, est_done_at, notes, created_at
) values (
  '33333333-3333-3333-3333-333333333301',
  'KL-261007-1001',
  'KLIN-8891',
  '22222222-2222-2222-2222-222222222201',
  'ready',
  false,
  62500,
  0,
  62500,
  62500,
  'paid',
  now() + interval '2 hours',
  'Pakaian kerja kantor dan blouse sutra.',
  now() - interval '18 hours'
) on conflict (id) do nothing;

insert into public.order_items (id, order_id, service_id, qty, unit_price) values
(gen_random_uuid(), '33333333-3333-3333-3333-333333333301', '11111111-1111-1111-1111-111111111101', 3.5, 9000),
(gen_random_uuid(), '33333333-3333-3333-3333-333333333301', '11111111-1111-1111-1111-111111111104', 1.0, 31000)
on conflict do nothing;

-- Order 2: Bu Sari - Sedang Disetrika (Ironing)
insert into public.orders (
  id, receipt_no, tracking_code, customer_id, status, is_express, subtotal, discount, total, paid_amount, payment_status, est_done_at, notes, created_at
) values (
  '33333333-3333-3333-3333-333333333302',
  'KL-261007-1002',
  'KLIN-4420',
  '22222222-2222-2222-2222-222222222202',
  'ironing',
  false,
  45000,
  5000,
  40000,
  20000,
  'partial',
  now() + interval '5 hours',
  'Sprei dan sarung bantal. DP Rp 20.000 tunai.',
  now() - interval '8 hours'
) on conflict (id) do nothing;

insert into public.order_items (id, order_id, service_id, qty, unit_price) values
(gen_random_uuid(), '33333333-3333-3333-3333-333333333302', '11111111-1111-1111-1111-111111111101', 5.0, 9000)
on conflict do nothing;

-- Order 3: Budi Santoso - Sedang Dicuci (Washing) Express
insert into public.orders (
  id, receipt_no, tracking_code, customer_id, status, is_express, subtotal, discount, total, paid_amount, payment_status, est_done_at, notes, created_at
) values (
  '33333333-3333-3333-3333-333333333303',
  'KL-261007-1003',
  'KLIN-1932',
  '22222222-2222-2222-2222-222222222203',
  'washing',
  true,
  72000,
  0,
  72000,
  0,
  'unpaid',
  now() + interval '12 hours',
  'Express 24 Jam. Bayar saat pengambilan via QRIS.',
  now() - interval '2 hours'
) on conflict (id) do nothing;

insert into public.order_items (id, order_id, service_id, qty, unit_price) values
(gen_random_uuid(), '33333333-3333-3333-3333-333333333303', '11111111-1111-1111-1111-111111111105', 1.0, 45000),
(gen_random_uuid(), '33333333-3333-3333-3333-333333333303', '11111111-1111-1111-1111-111111111102', 3.0, 9000)
on conflict do nothing;

-- Demo payment rows keep paid_amount in sync with the payments ledger.
insert into public.payments (id, order_id, method, amount, state) values
('44444444-4444-4444-4444-444444444301', '33333333-3333-3333-3333-333333333301', 'qris', 62500, 'paid'),
('44444444-4444-4444-4444-444444444302', '33333333-3333-3333-3333-333333333302', 'cash', 20000, 'paid')
on conflict (id) do nothing;
