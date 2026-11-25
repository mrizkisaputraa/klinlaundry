/**
 * KlinLaundry v2.0 - Main Application Orchestrator
 * Integrates Login, Customer, Cashier, Owner portals, theme toggling, view modes, and toast alerts.
 */

import { store, realtimeBus, escapeHtml, showAppError } from './store.js';
import { CustomerPortal } from './customer.js';
import { CashierPortal } from './cashier.js';
import { OwnerPortal } from './owner.js?v=20261019-staff-requests';
import { LoginPortal } from './login.js?v=20261019-staff-email';

class App {
  constructor() {
    this.activeRole = 'login'; // 'login' | 'customer' | 'cashier' | 'owner'
    this.isMobileFrame = false;
    this.isDarkMode = false;
    this.syncTimer = null;
    this.isLoggingOut = false;

    this.loginPortal = new LoginPortal('portal-content-slot', (user) => {
      this.handleLoginSuccess(user);
    });
    this.customerPortal = new CustomerPortal('portal-content-slot');
    this.cashierPortal = new CashierPortal('portal-content-slot');
    this.ownerPortal = new OwnerPortal('portal-content-slot');

    this.init();
  }

  async init() {
    this.setupTheme();
    this.setupEventListeners();
    this.setupRealtimeAlerts();
    this.updateClock();
    setInterval(() => this.updateClock(), 30000);
    document.getElementById('portal-content-slot').innerHTML = '<p style="padding:24px;text-align:center">Menghubungkan ke Supabase…</p>';
    try {
      if (!store.isConfigured()) {
        throw new Error('Supabase belum dikonfigurasi. Isi URL dan publishable key di js/supabase-config.js, lalu muat ulang halaman.');
      }
      const currentUser = await store.initialize();
      this.renderUserSessionBar();
      if (currentUser?.customerId) this.customerPortal.setCustomer(currentUser.customerId);
      this.switchRole(currentUser ? roleForUser(currentUser.role) : 'login');
      const authNotice = store.takeAuthNotice();
      if (authNotice) this.showToast('Info akun staf', authNotice, 'info');
      if (currentUser) this.startSync();
    } catch (error) {
      this.renderUserSessionBar();
      this.switchRole('login');
      this.showToast('Aplikasi gagal dimuat', error.message, 'warning');
    }
  }

  handleLoginSuccess(user) {
    this.startSync();
    this.renderUserSessionBar();
    this.showToast('Berhasil Masuk', `Selamat datang, ${user.full_name}!`, 'success');

    if (user.role === 'cashier') {
      this.switchRole('cashier');
    } else if (user.role === 'admin') {
      this.switchRole('owner');
    } else {
      if (user.customerId) {
        this.customerPortal.setCustomer(user.customerId);
      }
      this.switchRole('customer');
    }
  }

  renderUserSessionBar() {
    const slot = document.getElementById('user-session-slot');
    if (!slot) return;

    const user = store.getCurrentUser();
    if (!user) {
      slot.innerHTML = `
        <button type="button" class="btn-primary" id="top-btn-login" style="min-height: 32px; padding: 4px 12px; font-size: 0.78rem;">
          🔑 Masuk
        </button>
      `;
      const btn = document.getElementById('top-btn-login');
      if (btn) btn.addEventListener('click', () => this.switchRole('login'));
      return;
    }

    const roleBadgeMap = {
      customer: 'Pelanggan',
      cashier: 'Kasir',
      admin: 'Pemilik'
    };

    slot.innerHTML = `
      <div class="user-session-badge">
        <span class="user-session-avatar">${user.avatar || '👤'}</span>
        <div class="user-session-name" title="${user.full_name}">
          ${user.full_name.split(' ')[0]}
          <span style="font-size:0.68rem; opacity:0.8; font-weight:normal;">(${roleBadgeMap[user.role] || user.role})</span>
        </div>
        <button type="button" class="btn-logout" id="top-btn-logout" title="Keluar dari akun">
          Keluar 🚪
        </button>
      </div>
    `;

    const logoutBtn = document.getElementById('top-btn-logout');
    if (logoutBtn) {
      logoutBtn.addEventListener('click', () => this.logout());
    }
  }

  async logout() {
    if (this.isLoggingOut) return;
    this.isLoggingOut = true;
    if (this.syncTimer) clearInterval(this.syncTimer);
    this.syncTimer = null;
    try {
      await store.logout();
      this.showToast('Keluar', 'Anda telah keluar dari akun.', 'info');
    } catch (error) {
      this.showToast('Sesi lokal dihapus', error.message, 'info');
    } finally {
      this.renderUserSessionBar();
      this.switchRole('login');
      this.isLoggingOut = false;
    }
  }

  setupTheme() {
    const savedTheme = localStorage.getItem('klin_theme') || 'light';
    this.isDarkMode = savedTheme === 'dark';
    if (this.isDarkMode) {
      document.documentElement.setAttribute('data-theme', 'dark');
    } else {
      document.documentElement.removeAttribute('data-theme');
    }
  }

  toggleTheme() {
    this.isDarkMode = !this.isDarkMode;
    if (this.isDarkMode) {
      document.documentElement.setAttribute('data-theme', 'dark');
      localStorage.setItem('klin_theme', 'dark');
    } else {
      document.documentElement.removeAttribute('data-theme');
      localStorage.setItem('klin_theme', 'light');
    }
  }

  toggleFrameMode() {
    const container = document.getElementById('main-app-container');
    const toggleBtn = document.getElementById('btn-toggle-frame');
    if (!container) return;

    this.isMobileFrame = !this.isMobileFrame;
    if (this.isMobileFrame) {
      container.classList.remove('mode-full-width');
      container.classList.add('mode-mobile-frame');
      if (toggleBtn) toggleBtn.innerHTML = '📱 Ponsel';
    } else {
      container.classList.remove('mode-mobile-frame');
      container.classList.add('mode-full-width');
      if (toggleBtn) toggleBtn.innerHTML = '💻 Layar Penuh';
    }
  }

  switchRole(role, allowGuest = false) {
    const user = store.getCurrentUser();
    const permittedRole = user ? roleForUser(user.role) : 'login';
    if (user && role !== permittedRole) {
      this.showToast('Akses dibatasi', 'Akun ini tidak memiliki hak untuk membuka halaman tersebut.', 'warning');
      role = permittedRole;
    } else if (!user && role !== 'login' && !(allowGuest && role === 'customer')) {
      role = permittedRole;
    }
    this.activeRole = role;
    this.loginPortal.isActive = role === 'login';
    this.customerPortal.isActive = role === 'customer';
    this.cashierPortal.isActive = role === 'cashier';
    this.ownerPortal.isActive = role === 'owner';

    // Update active button state
    document.querySelectorAll('.role-btn').forEach(btn => {
      btn.classList.toggle('active', btn.getAttribute('data-role') === role);
    });

    // Render corresponding view
    if (role === 'login') {
      this.loginPortal.render();
    } else if (role === 'customer') {
      const user = store.getCurrentUser();
      if (user && user.customerId) {
        this.customerPortal.setCustomer(user.customerId);
      }
      this.customerPortal.render();
    } else if (role === 'cashier') {
      this.cashierPortal.render();
    } else if (role === 'owner') {
      this.ownerPortal.render();
    }
  }

  showToast(title, message, type = 'info') {
    const container = document.getElementById('toast-container');
    if (!container) return;

    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    toast.innerHTML = `
      <div style="font-size: 1.2rem;">${type === 'success' ? '🔔' : (type === 'warning' ? '⚠️' : 'ℹ️')}</div>
      <div class="toast-content">
        <h4>${escapeHtml(title)}</h4>
        <p>${escapeHtml(message)}</p>
      </div>
    `;

    container.appendChild(toast);
    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transform = 'translateY(10px)';
      toast.style.transition = 'all 0.3s ease';
      setTimeout(() => toast.remove(), 300);
    }, 4500);
  }

  setupRealtimeAlerts() {
    realtimeBus.on('realtime_event', (evt) => {
      this.showToast(evt.title, evt.message, evt.type);
    });
  }

  startSync() {
    if (this.syncTimer) return;
    this.syncTimer = setInterval(() => {
      store.refreshWorkspace().catch(error => this.showToast('Sinkronisasi gagal', error.message, 'warning'));
    }, 30000);
  }

  updateClock() {
    const clockEl = document.getElementById('phone-clock');
    if (clockEl) {
      const now = new Date();
      const hrs = String(now.getHours()).padStart(2, '0');
      const mins = String(now.getMinutes()).padStart(2, '0');
      clockEl.innerText = `${hrs}:${mins}`;
    }
  }

  setupEventListeners() {
    // Role Switchers
    document.querySelectorAll('.role-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const role = btn.getAttribute('data-role');
        this.switchRole(role);
      });
    });

    // Theme toggle
    const themeBtn = document.getElementById('btn-toggle-theme');
    if (themeBtn) {
      themeBtn.addEventListener('click', () => this.toggleTheme());
    }

    // Frame Mode toggle
    const frameBtn = document.getElementById('btn-toggle-frame');
    if (frameBtn) {
      frameBtn.addEventListener('click', () => this.toggleFrameMode());
    }

    const refreshBtn = document.getElementById('btn-refresh-data');
    if (refreshBtn) {
      refreshBtn.addEventListener('click', async () => {
        refreshBtn.disabled = true;
        try {
          await store.refreshWorkspace();
          this.showToast('Data diperbarui', 'Data terbaru berhasil dimuat dari Supabase.', 'success');
        } catch (error) {
          this.showToast('Pembaruan gagal', error.message, 'warning');
        } finally {
          refreshBtn.disabled = false;
        }
      });
    }

    // Modal Close buttons
    document.querySelectorAll('.modal-overlay').forEach(modal => {
      modal.addEventListener('click', (e) => {
        if (e.target === modal || e.target.classList.contains('modal-close-btn') || e.target.getAttribute('data-close-modal')) {
          modal.classList.remove('open');
        }
      });
    });

    // Guest Track Modal Submission
    const guestModalForm = document.getElementById('guest-track-form');
    if (guestModalForm) {
      guestModalForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const codeInput = document.getElementById('modal-track-code').value.trim();
        const phoneInput = document.getElementById('modal-track-phone').value.trim();
        const submitButton = guestModalForm.querySelector('button[type="submit"]');
        if (submitButton) submitButton.disabled = true;

        try {
          const found = await store.trackGuestOrder(codeInput, phoneInput);
          if (!found) throw new Error('Pesanan tidak ditemukan. Periksa kode lacak atau nomor nota dan empat digit akhir HP.');
          document.getElementById('guest-track-modal').classList.remove('open');
          this.customerPortal.activeCustomer = null;
          this.customerPortal.showOrderTimeline(found.id);
          this.switchRole('customer', true);
        } catch (error) {
          showAppError(error);
        } finally {
          if (submitButton?.isConnected) submitButton.disabled = false;
        }
      });
    }

    const paymentForm = document.getElementById('payment-form');
    if (paymentForm) {
      paymentForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const orderId = document.getElementById('payment-order-id').value;
        const amount = Number(document.getElementById('payment-amount-input').value);
        const method = document.getElementById('payment-method-select').value;
        const submitButton = paymentForm.querySelector('button[type="submit"]');
        if (submitButton) submitButton.disabled = true;
        try {
          await store.payOrder(orderId, amount, method);
          document.getElementById('payment-modal').classList.remove('open');
          paymentForm.reset();
          this.showToast('Pembayaran dicatat', 'Pembayaran berhasil disimpan.', 'success');
        } catch (error) {
          this.showToast('Pembayaran gagal', error.message, 'warning');
        } finally {
          if (submitButton) submitButton.disabled = false;
        }
      });
    }

    // Rollback Reason Form Submission
    const rollbackForm = document.getElementById('rollback-form');
    if (rollbackForm) {
      rollbackForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const orderId = document.getElementById('rollback-order-id').value;
        const targetStatus = document.getElementById('rollback-target-status').value;
        const reason = document.getElementById('rollback-reason-text').value.trim();
        const submitButton = rollbackForm.querySelector('button[type="submit"]');
        if (submitButton) submitButton.disabled = true;

        try {
          await store.rollbackOrderStatus(orderId, targetStatus, reason);
          document.getElementById('rollback-reason-modal').classList.remove('open');
          rollbackForm.reset();
        } catch (err) {
          showAppError(err);
        } finally {
          if (submitButton?.isConnected) submitButton.disabled = false;
        }
      });
    }

    // Add Service Modal Submission
    const addSvcForm = document.getElementById('add-service-form');
    if (addSvcForm) {
      addSvcForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const name = document.getElementById('svc-name-input').value.trim();
        const serviceId = document.getElementById('svc-id-input').value.trim();
        const unit = document.getElementById('svc-unit-select').value;
        const price = Number(document.getElementById('svc-price-input').value) || 0;
        const estHours = Number(document.getElementById('svc-hours-input').value);
        const desc = document.getElementById('svc-desc-input').value.trim();
        const expressSurchargePct = Number(document.getElementById('svc-express-input').value);
        const submitButton = addSvcForm.querySelector('button[type="submit"]');

        if (!name || price < 1000 || !Number.isFinite(estHours) || !Number.isInteger(estHours) || estHours < 1 || !Number.isFinite(expressSurchargePct) || expressSurchargePct < 0 || expressSurchargePct > 999.99) {
          showAppError('Harap isi nama, tarif, dan persentase tambahan Express yang valid.');
          return;
        }

        if (submitButton) submitButton.disabled = true;
        try {
          await store.saveService({ id: serviceId || undefined, name, unit, price, est_hours: estHours, description: desc, express_surcharge_pct: expressSurchargePct });
          document.getElementById('add-service-modal').classList.remove('open');
          addSvcForm.reset();
          document.getElementById('svc-id-input').value = '';
          document.getElementById('add-service-title').textContent = 'Tambah Layanan Baru';
          this.showToast(serviceId ? 'Layanan diperbarui' : 'Layanan ditambahkan', `${name} berhasil disimpan.`, 'success');
        } catch (error) {
          showAppError(error);
        } finally {
          if (submitButton?.isConnected) submitButton.disabled = false;
        }
      });
    }
  }
}

// Instantiate upon DOM ready
window.addEventListener('DOMContentLoaded', () => {
  window.klinApp = new App();
});

function roleForUser(role) {
  if (role === 'cashier') return 'cashier';
  if (role === 'admin') return 'owner';
  return 'customer';
}
