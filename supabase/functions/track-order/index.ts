import { createClient } from 'npm:@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

Deno.serve(async (request: Request) => {
  if (request.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  if (request.method !== 'POST') {
    return json({ error: 'Method tidak diizinkan.' }, 405);
  }

  let payload: { code?: unknown; phoneLast4?: unknown };
  try {
    payload = await request.json();
  } catch {
    return json({ error: 'Format permintaan tidak valid.' }, 400);
  }
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
    return json({ error: 'Format permintaan tidak valid.' }, 400);
  }

  const code = typeof payload.code === 'string' ? payload.code.trim().toUpperCase() : '';
  const phoneLast4 = typeof payload.phoneLast4 === 'string' ? payload.phoneLast4.trim() : '';
  if (!/^[A-Z0-9-]{4,40}$/.test(code) || (phoneLast4 && !/^\d{4}$/.test(phoneLast4))) {
    return json({ error: 'Isi kode lacak atau nomor nota dan empat digit akhir nomor HP.' }, 400);
  }

  const projectUrl = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!projectUrl || !serviceKey) {
    return json({ error: 'Konfigurasi fungsi pelacakan belum lengkap.' }, 500);
  }

  const clientIp = request.headers.get('cf-connecting-ip')
    ?? request.headers.get('x-real-ip')
    ?? request.headers.get('x-forwarded-for')?.split(',').at(-1)?.trim()
    ?? '';
  const admin = createClient(projectUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: allowed, error: limitError } = await admin.rpc('consume_tracking_attempt', {
    p_client_ip: clientIp,
  });
  if (limitError) {
    console.error('Tracking rate limiter failed:', limitError.message);
    return json({ error: 'Pelacakan sedang tidak tersedia.' }, 503);
  }
  if (!allowed) {
    return json({ error: 'Terlalu banyak percobaan. Coba lagi dalam satu menit.' }, 429);
  }

  const { data, error } = await admin.rpc('track_order', {
    p_code: code,
    p_phone_last4: phoneLast4 || null,
  });
  if (error) {
    console.error('Guest tracking failed:', error.message);
    return json({ error: 'Pelacakan sedang tidak tersedia.' }, 503);
  }
  const order = Array.isArray(data) ? data[0] : data;
  if (!order) {
    return json({ error: 'Pesanan tidak ditemukan. Periksa kembali kodenya.' }, 404);
  }
  return json({ order });
});

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}
