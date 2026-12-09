import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from './supabase-config.js';

const SESSION_KEY = 'klinlaundry_supabase_session';
const PKCE_KEY = 'klinlaundry_oauth_code_verifier';
const OAUTH_INTENT_KEY = 'klinlaundry_oauth_intent';

class SupabaseRestClient {
  constructor() {
    this.url = SUPABASE_URL.replace(/\/$/, '');
    this.key = SUPABASE_PUBLISHABLE_KEY.trim();
    this.session = this.readSession();
    this.refreshPromise = null;
    this.realtimeClient = null;
    this.realtimeChannel = null;
    this.realtimeSdkPromise = null;
  }

  isConfigured() {
    return this.url.startsWith('https://') && this.key.length > 10 && !this.key.includes('YOUR_');
  }

  readSession() {
    try {
      return JSON.parse(sessionStorage.getItem(SESSION_KEY) || 'null');
    } catch {
      return null;
    }
  }

  saveSession(session) {
    this.session = session;
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
    if (session?.access_token && this.realtimeClient) {
      Promise.resolve(this.realtimeClient.realtime.setAuth(session.access_token)).catch(() => {});
    }
  }

  clearSession() {
    this.session = null;
    sessionStorage.removeItem(SESSION_KEY);
  }

  async initializeOAuthCallback() {
    const params = new URLSearchParams(window.location.search);
    const oauthError = params.get('error_description') || params.get('error');
    if (oauthError) {
      this.clearOAuthIntent();
      window.history.replaceState({}, document.title, window.location.pathname + window.location.hash);
      throw new Error(oauthError);
    }
    const code = params.get('code');
    if (!code) return;
    const verifier = sessionStorage.getItem(PKCE_KEY);
    if (!verifier) {
      this.clearOAuthIntent();
      window.history.replaceState({}, document.title, window.location.pathname + window.location.hash);
      throw new Error('Sesi masuk Google tidak cocok. Silakan coba masuk lagi.');
    }
    try {
      const session = await this.request('/auth/v1/token?grant_type=pkce', {
        method: 'POST',
        auth: false,
        body: { auth_code: code, code_verifier: verifier },
      });
      this.saveSession(session);
    } finally {
      sessionStorage.removeItem(PKCE_KEY);
      window.history.replaceState({}, document.title, window.location.pathname + window.location.hash);
    }
  }

  readOAuthIntent() {
    try {
      return JSON.parse(sessionStorage.getItem(OAUTH_INTENT_KEY) || 'null');
    } catch {
      return null;
    }
  }

  clearOAuthIntent() {
    sessionStorage.removeItem(OAUTH_INTENT_KEY);
  }

  async signInWithGoogle(options = {}) {
    if (!this.isConfigured()) throw new Error('Konfigurasi Supabase belum diisi.');
    const intent = options.intent || 'customer';
    const requestedRole = options.requestedRole;
    if (!['customer', 'staff-login', 'staff-register'].includes(intent)) {
      throw new Error('Jenis login Google tidak valid.');
    }
    if (intent === 'staff-register' && !['cashier', 'admin'].includes(requestedRole)) {
      throw new Error('Pilih peran kasir atau pemilik untuk mengajukan akun staf.');
    }
    this.clearOAuthIntent();
    if (intent !== 'customer') {
      sessionStorage.setItem(OAUTH_INTENT_KEY, JSON.stringify({ intent, requestedRole: requestedRole || null }));
    }
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    const verifier = toBase64Url(bytes);
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
    const challenge = toBase64Url(new Uint8Array(digest));
    sessionStorage.setItem(PKCE_KEY, verifier);
    const redirectTo = window.location.hostname === 'appassets.androidplatform.net'
      ? 'klinlaundry://auth/callback'
      : `${window.location.origin}${window.location.pathname}`;
    const params = new URLSearchParams({
      provider: 'google',
      redirect_to: redirectTo,
      code_challenge: challenge,
      code_challenge_method: 's256',
    });
    window.location.assign(`${this.url}/auth/v1/authorize?${params}`);
  }

  async requestPhoneOtp(rawPhone, fullName = '') {
    const phone = normalizePhone(rawPhone);
    return this.request('/auth/v1/otp', {
      method: 'POST',
      auth: false,
      body: {
        phone,
        create_user: true,
        data: { full_name: fullName.trim() || 'Pelanggan' },
      },
    });
  }

  async verifyPhoneOtp(rawPhone, token) {
    const session = await this.request('/auth/v1/verify', {
      method: 'POST',
      auth: false,
      body: { phone: normalizePhone(rawPhone), token: token.trim(), type: 'sms' },
    });
    this.saveSession(session);
    return session.user || this.getUser();
  }

  async verifyEmailSignupOtp(email, token) {
    const session = await this.request('/auth/v1/verify', {
      method: 'POST',
      auth: false,
      body: { email: email.trim(), token: token.trim(), type: 'signup' },
    });
    this.saveSession(session);
    return session.user || this.getUser();
  }

  async resendEmailSignupOtp(email) {
    const cleanEmail = String(email || '').trim();
    if (!cleanEmail) throw new Error('Alamat email tidak ditemukan. Kembali ke pendaftaran.');
    return this.request('/auth/v1/resend', {
      method: 'POST',
      auth: false,
      body: { email: cleanEmail, type: 'signup' },
    });
  }

  async signInWithPassword(email, password) {
    const session = await this.request('/auth/v1/token?grant_type=password', {
      method: 'POST',
      auth: false,
      body: { email: email.trim(), password },
    });
    this.saveSession(session);
    return session.user || this.getUser();
  }

  async signUpWithPassword(email, password, fullName, metadata = {}) {
    const result = await this.request('/auth/v1/signup', {
      method: 'POST',
      auth: false,
      body: {
        email: email.trim(),
        password,
        data: { full_name: fullName.trim(), ...metadata },
      },
    });
    if (result?.access_token) this.saveSession(result);
    return result;
  }

  async requestPasswordRecovery(email, redirectTo) {
    return this.request(`/auth/v1/recover?redirect_to=${encodeURIComponent(redirectTo)}`, {
      method: 'POST',
      auth: false,
      body: { email: email.trim() },
    });
  }

  async initializePasswordRecovery() {
    const params = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    const oauthError = params.get('error_description') || params.get('error');
    if (oauthError) {
      window.history.replaceState({}, document.title, window.location.pathname + window.location.search);
      throw new Error(oauthError);
    }
    if (params.get('type') !== 'recovery') return false;

    const accessToken = params.get('access_token');
    const refreshToken = params.get('refresh_token');
    if (!accessToken || !refreshToken) {
      window.history.replaceState({}, document.title, window.location.pathname + window.location.search);
      throw new Error('Tautan pemulihan tidak valid atau sudah kedaluwarsa. Minta tautan baru.');
    }

    this.saveSession({
      access_token: accessToken,
      refresh_token: refreshToken,
      expires_in: Number(params.get('expires_in')) || 3600,
      token_type: params.get('token_type') || 'bearer',
    });
    window.history.replaceState({}, document.title, window.location.pathname + window.location.search);
    const user = await this.getUser();
    this.saveSession({ ...this.session, user });
    return true;
  }

  async updatePassword(password) {
    if (String(password).length < 8) throw new Error('Kata sandi minimal 8 karakter.');
    const user = await this.request('/auth/v1/user', {
      method: 'PUT',
      body: { password },
    });
    if (this.session) this.saveSession({ ...this.session, user });
    return user;
  }

  async getUser() {
    return this.request('/auth/v1/user');
  }

  async signOut() {
    await this.unsubscribeFromChanges();
    const session = this.session;
    const accessToken = session?.access_token;
    this.clearSession();
    if (!accessToken) return;
    try {
      await this.request('/auth/v1/logout', {
        method: 'POST',
        auth: false,
        headers: { Authorization: `Bearer ${accessToken}` },
      });
    } catch {
      // The local session is already cleared, even if the request is offline.
    }
  }

  async selectAll(path) {
    const rows = [];
    const pageSize = 1000;
    for (let offset = 0; ; offset += pageSize) {
      const page = await this.request(path, {
        headers: { Range: `${offset}-${offset + pageSize - 1}` },
      });
      const list = Array.isArray(page) ? page : [];
      rows.push(...list);
      if (list.length < pageSize) break;
    }
    return rows;
  }

  async subscribeToChanges(tables, { onChange, onStatus } = {}) {
    if (!this.isConfigured() || !this.session?.access_token) return false;

    if (!this.realtimeSdkPromise) {
      // Load Realtime only for signed-in users so the rest of the app still works
      // if the optional SDK CDN is unavailable.
      this.realtimeSdkPromise = import('https://esm.sh/@supabase/supabase-js@2.120.0?bundle')
        .then(({ createClient }) => createClient(this.url, this.key, {
          accessToken: () => this.getRealtimeAccessToken(),
          auth: {
            autoRefreshToken: false,
            persistSession: false,
            detectSessionInUrl: false,
          },
        }));
    }

    try {
      this.realtimeClient = await this.realtimeSdkPromise;
    } catch (error) {
      this.realtimeSdkPromise = null;
      throw error;
    }
    if (!this.session?.access_token) return false;
    await this.realtimeClient.realtime.setAuth(await this.getRealtimeAccessToken());
    if (!this.session?.access_token) return false;
    await this.unsubscribeFromChanges();

    let channel = this.realtimeClient.channel(`klinlaundry-workspace-${this.session.user?.id || 'user'}`);
    for (const table of tables) {
      for (const event of ['INSERT', 'UPDATE']) {
        channel = channel.on('postgres_changes', {
          event,
          schema: 'public',
          table,
        }, payload => onChange?.(payload));
      }
    }
    this.realtimeChannel = channel;
    channel.subscribe((status, error) => onStatus?.(status, error));
    return true;
  }

  async unsubscribeFromChanges() {
    const channel = this.realtimeChannel;
    this.realtimeChannel = null;
    if (!channel || !this.realtimeClient) return;
    try {
      await this.realtimeClient.removeChannel(channel);
    } catch {
      // Local logout must finish even if the Realtime socket is already closed.
    }
  }

  async getRealtimeAccessToken() {
    let token = this.session?.access_token;
    if (!token) return null;

    try {
      const encodedPayload = token.split('.')[1];
      const payload = JSON.parse(atob(encodedPayload.replace(/-/g, '+').replace(/_/g, '/')));
      if (navigator.onLine !== false && Number(payload.exp) <= Math.floor(Date.now() / 1000) + 90) {
        const refreshed = await this.refreshSession();
        if (refreshed) token = this.session?.access_token;
      }
    } catch {
      // If the token format cannot be decoded, use the current session token.
    }
    return token || null;
  }

  async trackGuestOrder(code, phoneLast4 = '') {
    return this.request('/functions/v1/track-order', {
      method: 'POST',
      auth: false,
      body: { code: code.trim(), phoneLast4: phoneLast4.trim() },
    });
  }

  async uploadStorageObject(bucket, path, file) {
    const encodedPath = path.split('/').map(encodeURIComponent).join('/');
    return this.request(`/storage/v1/object/${encodeURIComponent(bucket)}/${encodedPath}`, {
      method: 'POST',
      rawBody: file,
      headers: { 'Content-Type': file.type, 'x-upsert': 'false' },
    });
  }

  async deleteStorageObject(bucket, path) {
    return this.request(`/storage/v1/object/${encodeURIComponent(bucket)}`, {
      method: 'DELETE',
      body: { prefixes: [path] },
    });
  }

  async createSignedStorageUrl(bucket, path, expiresIn = 3600) {
    const encodedPath = path.split('/').map(encodeURIComponent).join('/');
    const result = await this.request(`/storage/v1/object/sign/${encodeURIComponent(bucket)}/${encodedPath}`, {
      method: 'POST',
      body: { expiresIn },
    });
    if (!result?.signedURL) throw new Error('Tautan foto pesanan tidak dapat dibuat.');
    if (/^https?:\/\//i.test(result.signedURL)) return result.signedURL;
    const signedPath = result.signedURL.replace(/^\/+/, '');
    const storagePath = signedPath.startsWith('storage/v1/') ? signedPath : `storage/v1/${signedPath}`;
    return new URL(storagePath, `${this.url}/`).toString();
  }

  async request(path, { method = 'GET', body, rawBody, auth = true, retryAuth = true, headers = {} } = {}) {
    if (!this.isConfigured()) throw new Error('Salin js/supabase-config.js.example menjadi js/supabase-config.js lalu isi URL dan publishable key Supabase.');
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      throw new Error('Koneksi internet sedang terputus. Perubahan belum dikirim. Sambungkan internet lalu coba lagi.');
    }
    const requestHeaders = { apikey: this.key, Accept: 'application/json', ...headers };
    if (auth && this.session?.access_token) requestHeaders.Authorization = `Bearer ${this.session.access_token}`;
    if (body !== undefined) requestHeaders['Content-Type'] = 'application/json';

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 20_000);
    let response;
    let text;
    try {
      response = await fetch(`${this.url}${path}`, {
        method,
        headers: requestHeaders,
        body: rawBody !== undefined ? rawBody : body === undefined ? undefined : JSON.stringify(body),
        signal: controller.signal,
      });
      text = await response.text();
    } catch (error) {
      if (error?.name === 'AbortError') {
        throw new Error('Koneksi ke Supabase terlalu lama. Periksa internet lalu coba lagi.');
      }
      if (error instanceof TypeError) {
        throw new Error('Tidak dapat terhubung ke Supabase. Periksa internet dan SUPABASE_URL di js/supabase-config.js.');
      }
      throw error;
    } finally {
      clearTimeout(timeout);
    }
    let result = null;
    try {
      result = text ? JSON.parse(text) : null;
    } catch {
      result = text;
    }
    if (response.status === 401 && auth && retryAuth && await this.refreshSession()) {
      return this.request(path, { method, body, rawBody, auth, retryAuth: false, headers });
    }
    if (!response.ok) {
      const message = result?.msg || result?.message || result?.error_description || result?.error;
      throw new Error(message || `Permintaan ke Supabase gagal (${response.status}).`);
    }
    return result;
  }

  async refreshSession() {
    if (this.refreshPromise) return this.refreshPromise;
    const refreshToken = this.session?.refresh_token;
    if (!refreshToken) return false;
    this.refreshPromise = (async () => {
      try {
        const session = await this.request('/auth/v1/token?grant_type=refresh_token', {
          method: 'POST',
          auth: false,
          retryAuth: false,
          body: { refresh_token: refreshToken },
        });
        if (this.session?.refresh_token !== refreshToken) return Boolean(this.session?.access_token);
        this.saveSession(session);
        return true;
      } catch {
        if (this.session?.refresh_token === refreshToken) this.clearSession();
        return false;
      } finally {
        this.refreshPromise = null;
      }
    })();
    return this.refreshPromise;
  }
}

export function normalizePhone(rawPhone) {
  const digits = String(rawPhone || '').trim().replace(/[^0-9+]/g, '');
  const phone = digits.startsWith('+62') ? digits
    : digits.startsWith('62') ? `+${digits}`
      : digits.startsWith('0') ? `+62${digits.slice(1)}`
        : `+62${digits}`;
  if (!/^\+62[0-9]{8,13}$/.test(phone)) throw new Error('Nomor HP Indonesia tidak valid. Gunakan format +62 atau 08.');
  return phone;
}

function toBase64Url(bytes) {
  let binary = '';
  bytes.forEach(byte => { binary += String.fromCharCode(byte); });
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export const supabase = new SupabaseRestClient();
