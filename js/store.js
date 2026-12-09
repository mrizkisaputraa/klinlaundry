import { normalizePhone, supabase } from './supabase.js?v=20261209-realtime';

class EventBus {
  constructor() { this.listeners = {}; }
  on(event, callback) {
    if (!this.listeners[event]) this.listeners[event] = [];
    this.listeners[event].push(callback);
    return () => this.off(event, callback);
  }
  off(event, callback) {
    if (!this.listeners[event]) return;
    this.listeners[event] = this.listeners[event].filter(listener => listener !== callback);
  }
  emit(event, data) {
    [...(this.listeners[event] || [])].forEach(callback => {
      try {
        callback(data);
      } catch (error) {
        console.error(`KlinLaundry event listener failed (${event}).`, error);
      }
    });
  }
}

export const realtimeBus = new EventBus();

export function playChime(type = 'success') {
  try {
    const context = new (window.AudioContext || window.webkitAudioContext)();
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.type = type === 'ready' ? 'triangle' : 'sine';
    oscillator.frequency.setValueAtTime(type === 'ready' ? 587.33 : 659.25, context.currentTime);
    if (type === 'ready') oscillator.frequency.setValueAtTime(880, context.currentTime + 0.15);
    gain.gain.setValueAtTime(0.15, context.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, context.currentTime + (type === 'ready' ? 0.6 : 0.35));
    oscillator.start();
    oscillator.stop(context.currentTime + (type === 'ready' ? 0.6 : 0.35));
  } catch {
    // Audio remains optional when browser playback is unavailable.
  }
}

const ORDER_SELECT = '*,customers(id,full_name,phone,address,notes),order_items(id,service_id,qty,unit_price,subtotal,services(id,name,unit)),order_status_history(status,note,created_at),payments(method,amount,state,paid_at)';
const ORDER_FLOW = ['received', 'weighed', 'washing', 'drying', 'ironing', 'ready', 'done'];
const ORDER_STATUS_LABELS = {
  received: 'Diterima',
  weighed: 'Ditimbang',
  washing: 'Dicuci',
  drying: 'Dikeringkan',
  ironing: 'Disetrika',
  ready: 'Siap diambil',
  done: 'Selesai',
  cancelled: 'Dibatalkan',
};

export function formatOrderStatus(status) {
  return ORDER_STATUS_LABELS[status] || status || 'Tidak diketahui';
}

class Store {
  constructor() {
    this.currentUser = null;
    this.customers = [];
    this.services = [];
    this.businessSettings = null;
    this.orders = [];
    this.staffAccessRequests = [];
    this.staffAccessRequestError = false;
    this.notifications = [];
    this.guestOrder = null;
    this.metrics = emptyMetrics();
    this.authNotice = null;
  }

  async initialize() {
    if (!supabase.isConfigured()) return null;
    await supabase.initializeOAuthCallback();
    const oauthIntent = supabase.readOAuthIntent();
    const accessToken = supabase.session?.access_token;
    if (!accessToken) {
      supabase.clearOAuthIntent();
      await this.loadPublicServices();
      return null;
    }
    try {
      const authUser = supabase.session.user || await supabase.getUser();
      await this.setProfile(authUser);

      if (oauthIntent?.intent === 'staff-login' && this.currentUser.role === 'customer') {
        supabase.clearOAuthIntent();
        await this.logout();
        this.authNotice = 'Akun Google ini belum terdaftar sebagai kasir atau pemilik. Pilih “Belum punya akun?” untuk mendaftar.';
        return null;
      }

      if (oauthIntent?.intent === 'staff-register' && this.currentUser.role === 'customer') {
        await supabase.request('/rest/v1/rpc/request_staff_access', {
          method: 'POST',
          body: { p_role: oauthIntent.requestedRole },
        });
        supabase.clearOAuthIntent();
        await this.logout();
        const roleName = oauthIntent.requestedRole === 'admin' ? 'pemilik' : 'kasir';
        this.authNotice = `Pendaftaran sebagai ${roleName} sudah terkirim. Pemilik perlu menyetujuinya sebelum Anda bisa masuk.`;
        return null;
      }

      supabase.clearOAuthIntent();
      await this.refreshWorkspace();
      return this.currentUser;
    } catch (error) {
      if (isNetworkError(error)) {
        if (oauthIntent?.intent === 'staff-login' || oauthIntent?.intent === 'staff-register') {
          supabase.clearOAuthIntent();
          await this.logout();
        }
        throw error;
      }
      supabase.clearOAuthIntent();
      supabase.clearSession();
      this.currentUser = null;
      throw error;
    }
  }

  isConfigured() {
    return supabase.isConfigured();
  }

  async requestPhoneOtp(phone, fullName) {
    await supabase.requestPhoneOtp(phone, fullName);
    return normalizePhone(phone);
  }

  async verifyPhoneOtp(phone, token) {
    try {
      const authUser = await supabase.verifyPhoneOtp(phone, token);
      await this.setProfile(authUser);
      await this.refreshWorkspace();
      realtimeBus.emit('user_logged_in', this.currentUser);
      return this.currentUser;
    } catch (error) {
      if (supabase.session && !isNetworkError(error)) await this.logout();
      throw error;
    }
  }

  async loginWithStaff(email, password) {
    try {
      const authUser = await supabase.signInWithPassword(email, password);
      await this.setProfile(authUser);
      const requestedRole = authUser.user_metadata?.staff_requested_role;
      if (this.currentUser.role === 'customer' && ['cashier', 'admin'].includes(requestedRole)) {
        await supabase.request('/rest/v1/rpc/request_staff_access', {
          method: 'POST',
          body: { p_role: requestedRole },
        });
        await this.logout();
        return { requestSubmitted: true, requestedRole };
      }
      if (!['cashier', 'admin'].includes(this.currentUser.role)) {
        throw new Error('Akun ini belum memiliki akses kasir atau pemilik. Pilih Daftar untuk mengajukan akses.');
      }
      await this.refreshWorkspace();
      realtimeBus.emit('user_logged_in', this.currentUser);
      return this.currentUser;
    } catch (error) {
      if (supabase.session && !isNetworkError(error)) await this.logout();
      throw error;
    }
  }

  async loginWithCustomerPassword(email, password) {
    try {
      const authUser = await supabase.signInWithPassword(email, password);
      await this.setProfile(authUser);
      if (this.currentUser.role !== 'customer') {
        throw new Error('Akun ini bukan akun pelanggan. Pilih tab Kasir & Pemilik untuk masuk sebagai staf.');
      }
      if (!this.currentUser.customerId) {
        throw new Error('Profil pelanggan belum tersedia. Minta pengelola menjalankan migrasi Supabase terbaru.');
      }
      await this.refreshWorkspace();
      realtimeBus.emit('user_logged_in', this.currentUser);
      return this.currentUser;
    } catch (error) {
      if (supabase.session && !isNetworkError(error)) await this.logout();
      throw error;
    }
  }

  async registerCustomerWithPassword(email, password, fullName) {
    if (!fullName?.trim()) throw new Error('Nama lengkap wajib diisi.');
    if (password.length < 8) throw new Error('Kata sandi minimal 8 karakter.');
    const result = await supabase.signUpWithPassword(email, password, fullName);
    if (!supabase.session?.access_token) return { requiresEmailConfirmation: true };

    try {
      const authUser = result?.user || supabase.session.user || await supabase.getUser();
      await this.setProfile(authUser);
      if (this.currentUser.role !== 'customer') {
        throw new Error('Akun baru tidak memiliki role pelanggan. Hubungi pengelola laundry.');
      }
      if (!this.currentUser.customerId) {
        throw new Error('Profil pelanggan belum tersedia. Minta pengelola menjalankan migrasi Supabase terbaru.');
      }
      await this.refreshWorkspace();
      realtimeBus.emit('user_logged_in', this.currentUser);
      return { user: this.currentUser, requiresEmailConfirmation: false };
    } catch (error) {
      if (supabase.session && !isNetworkError(error)) await this.logout();
      throw error;
    }
  }

  async verifyCustomerSignupEmail(email, token) {
    try {
      const authUser = await supabase.verifyEmailSignupOtp(email, token);
      await this.setProfile(authUser);
      if (this.currentUser.role !== 'customer') {
        throw new Error('Akun ini bukan akun pelanggan. Pilih tab Kasir & Pemilik untuk masuk sebagai staf.');
      }
      if (!this.currentUser.customerId) {
        throw new Error('Profil pelanggan belum tersedia. Minta pengelola menjalankan migrasi Supabase terbaru.');
      }
      await this.refreshWorkspace();
      realtimeBus.emit('user_logged_in', this.currentUser);
      return this.currentUser;
    } catch (error) {
      if (supabase.session && !isNetworkError(error)) await this.logout();
      throw error;
    }
  }

  async resendCustomerSignupEmail(email) {
    return supabase.resendEmailSignupOtp(email);
  }

  async registerStaffWithPassword(email, password, fullName, requestedRole) {
    if (!fullName?.trim()) throw new Error('Nama lengkap wajib diisi.');
    if (!['cashier', 'admin'].includes(requestedRole)) throw new Error('Pilih peran kasir atau pemilik.');
    if (password.length < 8) throw new Error('Kata sandi minimal 8 karakter.');

    const result = await supabase.signUpWithPassword(email, password, fullName, {
      staff_requested_role: requestedRole,
    });
    if (!supabase.session?.access_token) return { requiresEmailConfirmation: true };

    try {
      const authUser = result?.user || supabase.session.user || await supabase.getUser();
      await this.setProfile(authUser);
      if (this.currentUser.role !== 'customer') {
        throw new Error('Akun ini sudah memiliki peran. Silakan masuk menggunakan akun tersebut.');
      }
      await supabase.request('/rest/v1/rpc/request_staff_access', {
        method: 'POST',
        body: { p_role: requestedRole },
      });
      await this.logout();
      return { requiresEmailConfirmation: false, requestSubmitted: true, requestedRole };
    } catch (error) {
      if (supabase.session && !isNetworkError(error)) await this.logout();
      throw error;
    }
  }

  async loginWithGoogle(options = {}) {
    return supabase.signInWithGoogle(options);
  }

  async requestPasswordRecovery(email) {
    const cleanEmail = String(email || '').trim();
    if (!cleanEmail) throw new Error('Masukkan alamat email akun Anda.');
    const redirectTo = window.location.hostname === 'appassets.androidplatform.net'
      ? 'klinlaundry://reset-password'
      : new URL('reset-password.html', window.location.href).toString();
    await supabase.requestPasswordRecovery(cleanEmail, redirectTo);
  }

  async setProfile(authUser) {
    if (!authUser?.id) throw new Error('Pengguna Supabase tidak ditemukan. Silakan masuk kembali.');
    const rows = await supabase.request(`/rest/v1/profiles?select=id,full_name,phone,role,avatar_url,is_active&id=eq.${encodeURIComponent(authUser.id)}&limit=1`);
    if (!rows?.length) throw new Error('Profil belum tersedia. Pastikan migrasi Supabase sudah diterapkan.');
    const row = rows[0];
    if (!row.is_active) throw new Error('Akun ini sedang dinonaktifkan. Hubungi pengelola laundry.');
    const customers = await supabase.request(`/rest/v1/customers?select=id,full_name,phone,address,notes&profile_id=eq.${encodeURIComponent(authUser.id)}&limit=1`);
    const customer = customers?.[0] || null;
    this.currentUser = {
      id: row.id,
      full_name: escapeHtml(customer?.full_name || row.full_name || 'Pengguna KlinLaundry'),
      email: escapeHtml(authUser.email || ''),
      phone: escapeHtml(row.phone || authUser.phone || ''),
      role: row.role,
      customerId: customer?.id || null,
      avatar: escapeHtml(row.avatar_url || '👤'),
    };
  }

  async loadPublicServices() {
    const [services, settings] = await Promise.all([
      supabase.request('/rest/v1/services?select=id,name,description,unit,price,express_surcharge_pct,est_hours,is_active&is_active=eq.true&order=name'),
      supabase.request('/rest/v1/business_settings?select=business_name,phone,whatsapp,address,open_hours&id=eq.1&limit=1'),
    ]);
    this.services = services.map(mapService);
    this.businessSettings = settings?.[0] || null;
  }

  async refreshWorkspace() {
    if (!this.currentUser) {
      await this.loadPublicServices();
      realtimeBus.emit('data_refreshed', null);
      return;
    }
    const [customers, services, rows, notificationRows, businessSettings] = await Promise.all([
      supabase.selectAll('/rest/v1/customers?select=id,profile_id,full_name,phone,address,notes&order=full_name'),
      supabase.selectAll('/rest/v1/services?select=id,name,description,unit,price,express_surcharge_pct,est_hours,is_active&order=name'),
      supabase.selectAll(`/rest/v1/orders?select=${encodeURIComponent(ORDER_SELECT)}&order=created_at.desc`),
      this.currentUser.role === 'customer'
        ? supabase.selectAll('/rest/v1/notifications?select=id,title,body,order_id,is_read,created_at&order=created_at.desc&limit=50')
        : Promise.resolve([]),
      supabase.request('/rest/v1/business_settings?select=business_name,phone,whatsapp,address,open_hours&id=eq.1&limit=1'),
    ]);
    this.customers = customers.map(mapCustomer);
    this.services = services.map(mapService);
    this.orders = rows.map(mapOrder);
    this.notifications = notificationRows.map(mapNotification);
    this.businessSettings = businessSettings?.[0] || null;
    if (this.currentUser.role === 'admin') {
      let requestLoadError = '';
      const requests = await supabase.request('/rest/v1/rpc/list_staff_access_requests', {
        method: 'POST', body: {},
      }).catch(error => {
        console.error('Tidak dapat memuat permintaan akun staf.', error);
        requestLoadError = error?.message || 'Kesalahan tidak diketahui saat memuat permintaan.';
        return [];
      });
      this.staffAccessRequestError = requestLoadError;
      this.staffAccessRequests = Array.isArray(requests) ? requests : [];
      await this.refreshOwnerMetrics();
    } else {
      this.staffAccessRequests = [];
      this.staffAccessRequestError = false;
    }
    realtimeBus.emit('data_refreshed', this.currentUser);
  }

  async reviewStaffAccessRequest(requestId, approve) {
    await supabase.request('/rest/v1/rpc/review_staff_access_request', {
      method: 'POST',
      body: { p_request: requestId, p_approve: Boolean(approve) },
    });
    await this.refreshWorkspace();
  }

  async refreshOwnerMetrics() {
    const today = dateInJakarta();
    const [summaryRows, revenueRows] = await Promise.all([
      supabase.request('/rest/v1/rpc/report_owner_dashboard', { method: 'POST', body: {} }),
      supabase.request('/rest/v1/rpc/report_revenue', {
        method: 'POST',
        body: { p_from: addDays(today, -6), p_to: today },
      }),
    ]);
    const summary = summaryRows?.[0] || {};
    const byDay = new Map((revenueRows || []).map(row => [row.day, row]));
    const dates = Array.from({ length: 7 }, (_, index) => addDays(today, index - 6));
    this.metrics = {
      todayRevenue: Number(summary.paid_amount) || 0,
      totalOrdersToday: Number(summary.order_count) || 0,
      inProgressCount: Number(summary.in_progress_count) || 0,
      readyCount: Number(summary.ready_count) || 0,
      cashTotal: (revenueRows || []).reduce((sum, row) => sum + Number(row.cash_amount || 0), 0),
      nonCashTotal: (revenueRows || []).reduce((sum, row) => sum + Number(row.non_cash_amount || 0), 0),
      orderCountsByDay: dates.map(day => Number(byDay.get(day)?.order_count) || 0),
      days: dates.map(day => new Intl.DateTimeFormat('id-ID', { weekday: 'short', timeZone: 'Asia/Jakarta' }).format(new Date(`${day}T12:00:00+07:00`))),
      dates,
      revenueTrend: dates.map(day => Number(byDay.get(day)?.total_revenue) || 0),
      cashByDay: dates.map(day => Number(byDay.get(day)?.cash_amount) || 0),
      nonCashByDay: dates.map(day => Number(byDay.get(day)?.non_cash_amount) || 0),
    };
  }

  getCurrentUser() { return this.currentUser; }
  getUsers() { return this.currentUser ? [this.currentUser] : []; }
  getCustomers() { return this.customers; }
  getCustomerById(id) { return this.customers.find(customer => customer.id === id) || null; }
  getServices() { return this.services; }
  getBusinessSettings() { return this.businessSettings ? { ...this.businessSettings } : null; }

  async askLaundryAssistant(question, context) {
    if (this.currentUser?.role !== 'admin') throw new Error('Asisten AI hanya tersedia untuk akun pemilik.');
    return supabase.request('/functions/v1/laundry-ai', {
      method: 'POST',
      body: { question, context },
    });
  }

  async saveBusinessSettings({ businessName, phone, whatsapp, address, openHours }) {
    if (this.currentUser?.role !== 'admin') throw new Error('Hanya pemilik yang dapat mengubah pengaturan usaha.');
    const values = {
      business_name: String(businessName || '').trim(),
      phone: String(phone || '').trim(),
      whatsapp: String(whatsapp || '').trim(),
      address: String(address || '').trim(),
      open_hours: String(openHours || '').trim(),
    };
    if (!values.business_name || values.business_name.length > 120) throw new Error('Nama usaha wajib diisi dan maksimal 120 karakter.');
    if (values.phone.length > 30 || values.address.length > 500 || values.open_hours.length > 120) {
      throw new Error('Nomor telepon, alamat, atau jam operasional terlalu panjang.');
    }
    if (values.whatsapp) values.whatsapp = normalizePhone(values.whatsapp);
    await supabase.request('/rest/v1/business_settings?id=eq.1', {
      method: 'PATCH',
      body: values,
    });
    await this.refreshWorkspace();
  }
  getNotifications() { return [...this.notifications]; }
  getStaffAccessRequests() { return [...this.staffAccessRequests]; }
  hasStaffAccessRequestError() { return this.staffAccessRequestError; }
  takeAuthNotice() {
    const notice = this.authNotice;
    this.authNotice = null;
    return notice;
  }
  getOrders() { return [...this.orders].sort((a, b) => new Date(b.created_at) - new Date(a.created_at)); }
  getOrderById(id) { return this.orders.find(order => order.id === id) || (this.guestOrder?.id === id ? this.guestOrder : null); }
  getRevenueMetrics() {
    return {
      ...this.metrics,
      orderCountsByDay: [...this.metrics.orderCountsByDay],
      days: [...this.metrics.days],
      dates: [...this.metrics.dates],
      revenueTrend: [...this.metrics.revenueTrend],
      cashByDay: [...this.metrics.cashByDay],
      nonCashByDay: [...this.metrics.nonCashByDay],
    };
  }

  async createCustomer(fullName, phone, address = '', notes = '') {
    const cleanPhone = normalizePhone(phone);
    const existing = this.customers.find(customer => customer.phone === cleanPhone);
    if (existing) return existing;
    const rows = await supabase.request('/rest/v1/customers?select=id,full_name,phone,address,notes', {
      method: 'POST',
      headers: { Prefer: 'return=representation' },
      body: { full_name: fullName.trim(), phone: cleanPhone, address: address || null, notes: notes || null },
    });
    const customer = rows[0];
    const safeCustomer = mapCustomer(customer);
    this.customers.push(safeCustomer);
    return safeCustomer;
  }

  async updateCustomerProfile({ fullName, address = '', notes = '' }) {
    const user = this.currentUser;
    const cleanName = String(fullName || '').trim();
    if (!user?.customerId) throw new Error('Profil pelanggan belum terhubung. Keluar lalu masuk kembali, atau hubungi pemilik laundry.');
    if (!cleanName || cleanName.length > 120) throw new Error('Nama wajib diisi dan maksimal 120 karakter.');
    if (String(address).trim().length > 500) throw new Error('Alamat maksimal 500 karakter.');
    if (String(notes).trim().length > 1000) throw new Error('Catatan maksimal 1000 karakter.');

    await supabase.request('/rest/v1/rpc/update_customer_profile', {
      method: 'POST',
      body: {
        p_full_name: cleanName,
        p_address: String(address || '').trim() || null,
        p_notes: String(notes || '').trim() || null,
      },
    });
    user.full_name = escapeHtml(cleanName);
    await this.refreshWorkspace();
    return this.getCustomerById(user.customerId);
  }

  async saveService(serviceData) {
    const existingService = serviceData.id
      ? this.services.find(service => service.id === serviceData.id)
      : null;
    const body = {
      name: serviceData.name.trim(),
      description: serviceData.description || null,
      unit: serviceData.unit,
      price: Number(serviceData.price),
      express_surcharge_pct: Number(serviceData.express_surcharge_pct ?? 50),
      est_hours: Math.max(1, Number(serviceData.est_hours) || 48),
      is_active: serviceData.is_active ?? existingService?.is_active ?? true,
    };
    if (serviceData.id) {
      await supabase.request(`/rest/v1/services?id=eq.${encodeURIComponent(serviceData.id)}`, { method: 'PATCH', body });
    } else {
      await supabase.request('/rest/v1/services', { method: 'POST', body });
    }
    await this.refreshWorkspace();
  }

  async toggleService(id) {
    const service = this.services.find(item => item.id === id);
    if (!service) return;
    await supabase.request('/rest/v1/rpc/set_service_active', {
      method: 'POST',
      body: { p_service: id, p_active: !service.is_active },
    });
    await this.refreshWorkspace();
  }

  async trackGuestOrder(query, phoneLast4 = '') {
    const result = await supabase.trackGuestOrder(query, phoneLast4);
    const row = result.order;
    if (!row) return null;
    this.guestOrder = {
      id: row.order_id,
      receipt_no: escapeHtml(row.receipt_no),
      tracking_code: escapeHtml(row.tracking_code),
      customer_id: null,
      guest_customer_name: escapeHtml(row.customer_first_name || 'Pelanggan'),
      status: escapeHtml(row.status),
      is_express: row.is_express,
      items: Array.isArray(row.items) ? row.items.map(item => ({ ...item, service_name: escapeHtml(item.service_name), unit: escapeHtml(item.unit), qty: Number(item.qty), unit_price: Number(item.unit_price), subtotal: Number(item.subtotal) })) : [],
      subtotal: Number(row.subtotal) || 0,
      express_surcharge: Number(row.express_surcharge) || 0,
      discount: Number(row.discount) || 0,
      total: Number(row.total) || 0,
      paid_amount: Number(row.paid_amount) || 0,
      payment_status: row.payment_status,
      payment_method: '',
      est_done_at: row.est_done_at,
      notes: escapeHtml(row.notes || ''),
      created_at: row.created_at,
      history: Array.isArray(row.history) ? row.history.map(item => ({ status: escapeHtml(item.status), at: item.at, note: escapeHtml(item.note || '') })) : [],
    };
    return this.guestOrder;
  }

  async markNotificationRead(notificationId) {
    await supabase.request(`/rest/v1/notifications?id=eq.${encodeURIComponent(notificationId)}`, {
      method: 'PATCH',
      body: { is_read: true },
    });
    this.notifications = this.notifications.map(notification => notification.id === notificationId
      ? { ...notification, is_read: true }
      : notification);
    realtimeBus.emit('data_refreshed', this.currentUser);
  }

  async uploadOrderPhoto(orderId, file, caption = '') {
    if (!['cashier', 'admin'].includes(this.currentUser?.role)) {
      throw new Error('Hanya staf yang dapat mengunggah foto pesanan.');
    }
    if (!file || !['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      throw new Error('Pilih foto berformat JPEG, PNG, atau WebP.');
    }
    if (file.size <= 0 || file.size > 5 * 1024 * 1024) {
      throw new Error('Ukuran foto harus lebih dari 0 dan maksimal 5 MB.');
    }
    const extension = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }[file.type];
    const path = `${orderId}/${crypto.randomUUID()}.${extension}`;
    const cleanCaption = String(caption || '').trim().slice(0, 250);
    await supabase.uploadStorageObject('order-photos', path, file);
    try {
      await supabase.request('/rest/v1/order_photos', {
        method: 'POST',
        body: { order_id: orderId, path, caption: cleanCaption || null },
      });
    } catch (error) {
      await supabase.deleteStorageObject('order-photos', path).catch(() => {});
      throw error;
    }
    await this.refreshWorkspace();
    return path;
  }

  async getSignedOrderPhotos(orderId) {
    const rows = await supabase.request(`/rest/v1/order_photos?select=id,path,caption,created_at&order_id=eq.${encodeURIComponent(orderId)}&order=created_at.desc`);
    return Promise.all((rows || []).map(async row => ({
      id: row.id,
      caption: escapeHtml(row.caption || ''),
      created_at: row.created_at,
      url: await supabase.createSignedStorageUrl('order-photos', row.path),
    })));
  }

  async createOrder({ requestId, customerId, customerName = '', customerPhone = '', items, isExpress, discount = 0, paymentMethod, paidAmount = 0, notes = '' }) {
    if (!requestId) throw new Error('ID transaksi tidak tersedia. Muat ulang form sebelum mencoba lagi.');
    if (!items?.length) throw new Error('Tambahkan layanan ke pesanan terlebih dahulu.');
    if (items.length > 20) throw new Error('Satu nota maksimal berisi 20 layanan.');
    const created = await supabase.request('/rest/v1/rpc/create_laundry_order_multi_idempotent', {
      method: 'POST',
      body: {
        p_request_id: requestId,
        p_customer_id: customerId || null,
        p_customer_name: customerName || null,
        p_customer_phone: customerPhone || null,
        p_items: items.map(item => ({
          service_id: item.service_id,
          qty: Number(item.qty),
        })),
        p_is_express: Boolean(isExpress),
        p_discount: Math.max(0, Number(discount) || 0),
        p_paid_amount: Math.max(0, Number(paidAmount) || 0),
        p_payment_method: paymentMethod || 'cash',
        p_notes: notes || null,
      },
    });
    await this.refreshWorkspace();
    const order = this.getOrderById(created.order_id);
    if (!order) throw new Error('Transaksi sudah diproses, tetapi nota belum muncul di daftar. Coba lagi; permintaan ini mencegah nota ganda.');
    if (order && !created.deduplicated) {
      playChime('normal');
      realtimeBus.emit('realtime_event', { title: 'Pesanan baru dibuat', message: `Nota ${order.receipt_no} berhasil disimpan.`, type: 'success' });
    }
    return order ? { ...order, wasDeduplicated: Boolean(created.deduplicated) } : order;
  }

  async advanceOrderStatus(orderId) {
    const order = this.getOrderById(orderId);
    if (!order) return null;
    const index = ORDER_FLOW.indexOf(order.status);
    if (index < 0 || index === ORDER_FLOW.length - 1) return null;
    const status = ORDER_FLOW[index + 1];
    if (status === 'done' && order.total > order.paid_amount) throw new Error('Terima sisa pembayaran sebelum menandai pesanan selesai.');
    await supabase.request('/rest/v1/rpc/advance_order_status', {
      method: 'POST',
      body: { p_order: orderId },
    });
    await this.refreshWorkspace();
    const updated = this.getOrderById(orderId);
    playChime(status === 'ready' ? 'ready' : 'normal');
    return updated;
  }

  async rollbackOrderStatus(orderId, targetStatus, reason) {
    if (!reason?.trim()) throw new Error('Alasan wajib diisi ketika memundurkan status cucian.');
    await supabase.request('/rest/v1/rpc/rollback_order_status', {
      method: 'POST',
      body: { p_order: orderId, p_status: targetStatus, p_note: reason.trim() },
    });
    await this.refreshWorkspace();
    const updated = this.getOrderById(orderId);
    return updated;
  }

  async payOrder(orderId, amount, method = 'cash') {
    const order = this.getOrderById(orderId);
    const value = Number(amount);
    const balance = order ? order.total - order.paid_amount : 0;
    if (!order || value <= 0 || value > balance) throw new Error('Jumlah pembayaran melebihi sisa tagihan atau tidak valid.');
    await supabase.request('/rest/v1/rpc/record_order_payment', {
      method: 'POST',
      body: { p_order: orderId, p_amount: value, p_method: method },
    });
    await this.refreshWorkspace();
  }

  async logout() {
    const priorUser = this.currentUser;
    this.currentUser = null;
    this.customers = [];
    this.orders = [];
    this.staffAccessRequests = [];
    this.staffAccessRequestError = false;
    this.notifications = [];
    this.guestOrder = null;
    this.metrics = emptyMetrics();
    await supabase.signOut();
    await this.loadPublicServices().catch(() => { this.services = []; });
    realtimeBus.emit('user_logged_out', priorUser);
  }
}

function mapOrder(row) {
  const customer = row.customers || null;
  const items = (row.order_items || []).map(item => ({
    id: item.id,
    service_id: item.service_id,
    service_name: escapeHtml(item.services?.name || 'Layanan'),
    qty: Number(item.qty),
    unit: escapeHtml(item.services?.unit || ''),
    unit_price: Number(item.unit_price),
    subtotal: Number(item.subtotal),
  }));
  const payments = (row.payments || []).filter(payment => payment.state === 'paid');
  const paymentMethods = [...new Set(payments.map(payment => payment.method))];
  return {
    ...row,
    receipt_no: escapeHtml(row.receipt_no),
    tracking_code: escapeHtml(row.tracking_code),
    status: escapeHtml(row.status),
    notes: escapeHtml(row.notes || ''),
    customer: customer ? mapCustomer(customer) : null,
    items,
    history: (row.order_status_history || []).map(item => ({ status: escapeHtml(item.status), at: item.created_at, note: escapeHtml(item.note || '') })),
    subtotal: Number(row.subtotal) || 0,
    discount: Number(row.discount) || 0,
    express_surcharge: Number(row.express_surcharge) || 0,
    total: Number(row.total) || 0,
    paid_amount: Number(row.paid_amount) || payments.reduce((sum, payment) => sum + Number(payment.amount), 0),
    payment_status: row.payment_status || 'unpaid',
    payment_method: paymentMethods.length > 1 ? 'campuran' : paymentMethods[0] || 'cash',
  };
}

function mapCustomer(customer) {
  return {
    ...customer,
    full_name: escapeHtml(customer.full_name),
    phone: escapeHtml(customer.phone),
    address: escapeHtml(customer.address || ''),
    notes: escapeHtml(customer.notes || ''),
  };
}

function mapService(service) {
  return {
    ...service,
    name: escapeHtml(service.name),
    description: escapeHtml(service.description || ''),
    unit: escapeHtml(service.unit),
    price: Number(service.price) || 0,
    express_surcharge_pct: Number(service.express_surcharge_pct) || 0,
    est_hours: Number(service.est_hours) || 48,
    is_active: Boolean(service.is_active),
  };
}

function mapNotification(notification) {
  return {
    ...notification,
    title: escapeHtml(notification.title),
    body: escapeHtml(notification.body),
    is_read: Boolean(notification.is_read),
  };
}

export function escapeHtml(value) {
  return String(value ?? '').replace(/&(?!(?:amp|lt|gt|quot|#39);)|[<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]);
}

export function showAppError(message, title = 'Tindakan gagal') {
  const text = typeof message === 'string' ? message : message?.message || 'Terjadi kesalahan. Silakan coba lagi.';
  if (typeof window !== 'undefined' && window.klinApp?.showToast) {
    window.klinApp.showToast(title, text, 'warning');
    return;
  }
  if (typeof document === 'undefined') return;

  let container = document.getElementById('toast-container');
  if (!container) {
    container = document.createElement('aside');
    container.id = 'toast-container';
    container.className = 'toast-container';
    container.setAttribute('aria-live', 'assertive');
    container.setAttribute('aria-atomic', 'false');
    document.body.appendChild(container);
  }

  const toast = document.createElement('div');
  toast.className = 'toast warning';
  toast.setAttribute('role', 'alert');
  const icon = document.createElement('span');
  icon.setAttribute('aria-hidden', 'true');
  icon.textContent = '⚠️';
  const content = document.createElement('div');
  content.className = 'toast-content';
  const heading = document.createElement('h4');
  heading.textContent = title;
  const detail = document.createElement('p');
  detail.textContent = text;
  content.append(heading, detail);
  toast.append(icon, content);
  container.appendChild(toast);
  setTimeout(() => toast.remove(), 5000);
}

function emptyMetrics() {
  return { todayRevenue: 0, totalOrdersToday: 0, inProgressCount: 0, readyCount: 0, cashTotal: 0, nonCashTotal: 0, orderCountsByDay: [], days: [], dates: [], revenueTrend: [], cashByDay: [], nonCashByDay: [] };
}

function isNetworkError(error) {
  return error instanceof TypeError || error?.name === 'AbortError' || /failed to fetch|network request failed/i.test(error?.message || '');
}

function dateInJakarta() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function addDays(date, amount) {
  const value = new Date(`${date}T12:00:00Z`);
  value.setUTCDate(value.getUTCDate() + amount);
  return value.toISOString().slice(0, 10);
}

export const store = new Store();
