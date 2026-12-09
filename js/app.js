/**
 * KlinLaundry v2.0 - Main Application Orchestrator
 * Integrates Login, Customer, Cashier, Owner portals, theme toggling, view modes, and toast alerts.
 */

// Keep the same module URL used by the portal modules so they share one store
// instance and one realtime event bus.
import { store, realtimeBus, escapeHtml, showAppError } from './store.js?v=20261209-realtime';
import { supabase } from './supabase.js?v=20261209-realtime';
import { CustomerPortal } from './customer.js?v=20261209-realtime';
import { CashierPortal } from './cashier.js?v=20261209-realtime';
import { OwnerPortal } from './owner.js?v=20261209-realtime';
import { LoginPortal } from './login.js?v=20261209-realtime';

class App {
  constructor() {
    this.activeRole = 'login'; // 'login' | 'customer' | 'cashier' | 'owner'
    this.isMobileFrame = false;
    this.isNativeApp = false;
    this.isDarkMode = false;
    this.syncTimer = null;
    this.realtimeRefreshTimer = null;
    this.realtimeConnectPromise = null;
    this.realtimeActive = false;
    this.realtimeConnected = false;
    this.pendingRealtimeRefresh = false;
    this.isLoggingOut = false;
    this.syncPromise = null;
    this.lastSyncedAt = null;
    this.connectionState = 'connecting';
    this.modalFocusReturn = new WeakMap();

    this.loginPortal = new LoginPortal('portal-content-slot', (user) => {
      this.handleLoginSuccess(user);
    });
    this.customerPortal = new CustomerPortal('portal-content-slot');
    this.cashierPortal = new CashierPortal('portal-content-slot');
    this.ownerPortal = new OwnerPortal('portal-content-slot');

    this.init();
  }

  async init() {
    this.setupClientLayout();
    this.setupTheme();
    this.setupEventListeners();
    this.setupModalAccessibility();
    this.setupRealtimeAlerts();
    this.setupConnectivity();
    this.registerServiceWorker();
    this.updateClock();
    setInterval(() => this.updateClock(), 30000);
    document.getElementById('portal-content-slot').innerHTML = '<p style="padding:24px;text-align:center">Menghubungkan ke Supabase…</p>';
    try {
      if (!store.isConfigured()) {
        throw new Error('Supabase belum dikonfigurasi. Isi URL dan publishable key di js/supabase-config.js, lalu muat ulang halaman.');
      }
      const currentUser = await store.initialize();
      this.renderUserSessionBar();
      this.switchRole(currentUser ? roleForUser(currentUser.role) : 'login');
      const authNotice = store.takeAuthNotice();
      if (authNotice) this.showToast('Info akun staf', authNotice, 'info');
      if (currentUser) this.startSync();
    } catch (error) {
      this.updateConnectionStatus(navigator.onLine === false ? 'offline' : 'error');
      this.renderUserSessionBar();
      this.switchRole('login');
      this.showToast('Aplikasi gagal dimuat', error.message, 'warning');
    }
  }

  async handleLoginSuccess(user) {
    this.startSync();
    this.renderUserSessionBar();

    let targetRole = 'customer';
    if (user.role === 'cashier') {
      targetRole = 'cashier';
    } else if (user.role === 'admin') {
      targetRole = 'owner';
    }

    const transition = this.switchRole(targetRole);
    if (transition?.finished) await transition.finished.catch(() => {});
    this.showToast('Berhasil Masuk', `Selamat datang, ${user.full_name}!`, 'success');
  }

  renderUserSessionBar() {
    const slot = document.getElementById('user-session-slot');
    if (!slot) return;

    const user = store.getCurrentUser();
    slot.hidden = !user;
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
    this.stopSync();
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

  setupClientLayout() {
    // The Android app serves the same responsive website through its WebView.
    this.isNativeApp = location.protocol === 'https:'
      && location.hostname === 'appassets.androidplatform.net';
    document.documentElement.classList.toggle('native-app', this.isNativeApp);
    document.documentElement.classList.toggle('public-website', !this.isNativeApp);

    const container = document.getElementById('main-app-container');
    const frameButton = document.getElementById('btn-toggle-frame');
    if (this.isNativeApp) {
      container?.classList.remove('mode-mobile-frame');
      container?.classList.add('mode-full-width');
      if (frameButton) frameButton.hidden = true;
    } else if (frameButton) {
      frameButton.textContent = '📱 Pratinjau Ponsel';
      frameButton.setAttribute('aria-label', 'Pratinjau tampilan ponsel');
      frameButton.title = 'Pratinjau tampilan ponsel';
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
    if (toggleBtn) {
      toggleBtn.textContent = this.isMobileFrame ? '🖥️ Layar Penuh' : '📱 Pratinjau Ponsel';
      toggleBtn.setAttribute('aria-label', this.isMobileFrame
        ? 'Kembali ke tampilan website penuh'
        : 'Pratinjau tampilan ponsel');
      toggleBtn.title = this.isMobileFrame ? 'Kembali ke tampilan website penuh' : 'Pratinjau tampilan ponsel';
      toggleBtn.setAttribute('aria-pressed', String(this.isMobileFrame));
    }
  }

  switchRole(role, allowGuest = false) {
    const previousRole = this.activeRole;
    const user = store.getCurrentUser();
    const permittedRole = user ? roleForUser(user.role) : 'login';
    if (user && role !== permittedRole) {
      this.showToast('Akses dibatasi', 'Akun ini tidak memiliki hak untuk membuka halaman tersebut.', 'warning');
      role = permittedRole;
    } else if (!user && role !== 'login' && !(allowGuest && role === 'customer')) {
      role = permittedRole;
    }
    const renderRole = () => {
      this.activeRole = role;
      if (this.isNativeApp) document.documentElement.dataset.nativeRole = role;
      document.documentElement.classList.toggle(
        'public-website',
        !this.isNativeApp && ['login', 'customer', 'cashier', 'owner'].includes(role),
      );
      this.loginPortal.isActive = role === 'login';
      this.customerPortal.isActive = role === 'customer';
      this.cashierPortal.isActive = role === 'cashier';
      this.ownerPortal.isActive = role === 'owner';

      document.querySelectorAll('.role-btn').forEach(btn => {
        btn.classList.toggle('active', btn.getAttribute('data-role') === role);
      });

      if (role === 'login') {
        this.loginPortal.render();
      } else if (role === 'customer') {
        const currentUser = store.getCurrentUser();
        if (currentUser && currentUser.customerId) {
          this.customerPortal.setCustomer(currentUser.customerId);
        }
        this.customerPortal.render();
      } else if (role === 'cashier') {
        this.cashierPortal.render();
      } else if (role === 'owner') {
        this.ownerPortal.render();
      }
    };

    const portalSlot = document.getElementById('portal-content-slot');
    const canTransition = typeof document.startViewTransition === 'function';
    if (canTransition) portalSlot?.classList.add('portal-native-view-transitions');
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (canTransition && !reduceMotion && previousRole !== role) {
      try {
        return document.startViewTransition(renderRole);
      } catch {
        renderRole();
        return null;
      }
    }

    renderRole();
    return null;
  }

  showToast(title, message, type = 'info') {
    const container = document.getElementById('toast-container');
    if (!container) return;

    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    toast.setAttribute('role', type === 'warning' || type === 'danger' ? 'alert' : 'status');
    toast.setAttribute('aria-live', type === 'warning' || type === 'danger' ? 'assertive' : 'polite');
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
    realtimeBus.on('data_refreshed', () => {
      this.lastSyncedAt = new Date();
      if (navigator.onLine !== false) this.updateConnectionStatus(this.realtimeConnected ? 'realtime' : 'fallback');
    });
    realtimeBus.on('user_logged_in', () => this.startSync());
    realtimeBus.on('user_logged_out', () => this.stopSync());
  }

  startSync() {
    if (!store.getCurrentUser() || this.realtimeActive) return;
    this.realtimeActive = true;
    this.setSyncInterval(30000);
    this.startRealtimeSync();
  }

  stopSync() {
    this.realtimeActive = false;
    this.realtimeConnected = false;
    this.pendingRealtimeRefresh = false;
    if (this.syncTimer) clearInterval(this.syncTimer);
    if (this.realtimeRefreshTimer) clearTimeout(this.realtimeRefreshTimer);
    this.syncTimer = null;
    this.realtimeRefreshTimer = null;
  }

  setSyncInterval(interval) {
    if (this.syncTimer) clearInterval(this.syncTimer);
    this.syncTimer = setInterval(() => {
      if (document.hidden) return;
      this.refreshWorkspace();
      if (!this.realtimeConnected) this.startRealtimeSync();
    }, interval);
  }

  startRealtimeSync() {
    if (!this.realtimeActive || !store.getCurrentUser() || this.realtimeConnectPromise) return;
    const tables = [
      'profiles', 'customers', 'services', 'orders', 'order_items',
      'payments', 'order_status_history', 'notifications', 'business_settings',
    ];
    this.realtimeConnectPromise = supabase.subscribeToChanges(tables, {
      onChange: () => this.scheduleRealtimeRefresh(),
      onStatus: (status, error) => {
        if (!this.realtimeActive) return;
        if (status === 'SUBSCRIBED') {
          this.realtimeConnected = true;
          this.setSyncInterval(120000);
          this.updateConnectionStatus('realtime');
        } else if (['CHANNEL_ERROR', 'TIMED_OUT', 'CLOSED'].includes(status)) {
          this.realtimeConnected = false;
          this.setSyncInterval(30000);
          if (navigator.onLine !== false) this.updateConnectionStatus('fallback');
          if (error) console.warn('Supabase Realtime terputus; sinkronisasi berkala tetap berjalan.', error);
        }
      },
    }).catch(error => {
      this.realtimeConnected = false;
      this.setSyncInterval(30000);
      if (this.realtimeActive && navigator.onLine !== false) this.updateConnectionStatus('fallback');
      console.warn('Supabase Realtime tidak tersedia; sinkronisasi berkala tetap berjalan.', error);
    }).finally(() => {
      this.realtimeConnectPromise = null;
    });
  }

  scheduleRealtimeRefresh() {
    if (!this.realtimeActive) return;
    if (this.realtimeRefreshTimer) clearTimeout(this.realtimeRefreshTimer);
    this.realtimeRefreshTimer = setTimeout(() => {
      this.realtimeRefreshTimer = null;
      if (!this.realtimeActive || !store.getCurrentUser()) return;
      if (this.syncPromise) {
        this.pendingRealtimeRefresh = true;
        return;
      }
      this.refreshWorkspace();
    }, 300);
  }

  async refreshWorkspace({ notify = false } = {}) {
    if (navigator.onLine === false) {
      this.updateConnectionStatus('offline');
      if (notify) this.showToast('Tidak ada koneksi', 'Sambungkan internet sebelum memuat ulang data.', 'warning');
      return false;
    }
    if (this.syncPromise) return this.syncPromise;

    this.updateConnectionStatus('syncing');
    this.syncPromise = (async () => {
      try {
        await store.refreshWorkspace();
        this.lastSyncedAt = new Date();
        this.updateConnectionStatus(this.realtimeConnected ? 'realtime' : 'fallback');
        return true;
      } catch (error) {
        this.updateConnectionStatus(navigator.onLine === false ? 'offline' : 'error');
        if (notify) this.showToast('Sinkronisasi gagal', error.message, 'warning');
        return false;
      } finally {
        this.syncPromise = null;
        if (this.pendingRealtimeRefresh) {
          this.pendingRealtimeRefresh = false;
          setTimeout(() => {
            if (this.realtimeActive) this.refreshWorkspace();
          }, 50);
        }
      }
    })();
    return this.syncPromise;
  }

  updateConnectionStatus(state) {
    if (navigator.onLine === false) state = 'offline';
    const states = {
      connecting: { label: 'Menghubungkan', title: 'Menghubungkan ke Supabase.' },
      syncing: { label: 'Sinkronisasi…', title: 'Sedang memuat data terbaru.' },
      online: { label: 'Online', title: 'Koneksi aktif dan data tersinkron.' },
      realtime: { label: 'Realtime', title: 'Perubahan database diterima langsung melalui Supabase Realtime.' },
      fallback: { label: 'Sinkronisasi berkala', title: 'Realtime belum tersambung. Data diperbarui berkala sebagai cadangan.' },
      offline: { label: 'Offline', title: 'Koneksi internet terputus. Perubahan belum dikirim.' },
      error: { label: 'Sinkronisasi gagal', title: 'Tidak dapat memuat data dari Supabase. Coba muat ulang.' },
    };
    const view = states[state] || states.error;
    this.connectionState = state;

    const badge = document.getElementById('connection-status');
    const label = document.getElementById('connection-status-label');
    const lastSync = document.getElementById('connection-sync-time');
    if (badge) {
      badge.dataset.state = state;
      badge.title = view.title;
    }
    if (label) label.textContent = view.label;
    if (lastSync) {
      lastSync.textContent = this.lastSyncedAt
        ? `· ${this.lastSyncedAt.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}`
        : '';
      lastSync.title = this.lastSyncedAt
        ? `Terakhir berhasil diperbarui ${this.lastSyncedAt.toLocaleString('id-ID')}`
        : 'Belum ada sinkronisasi berhasil.';
    }
  }

  setupConnectivity() {
    this.updateConnectionStatus(navigator.onLine === false ? 'offline' : 'connecting');
    window.addEventListener('offline', () => {
      this.updateConnectionStatus('offline');
      this.showToast('Koneksi terputus', 'Aplikasi tetap terbuka. Perubahan baru akan dikirim setelah internet kembali.', 'warning');
    });
    window.addEventListener('online', async () => {
      this.updateConnectionStatus('syncing');
      if (store.getCurrentUser()) this.startRealtimeSync();
      const refreshed = await this.refreshWorkspace();
      if (refreshed) this.showToast('Koneksi pulih', 'Data berhasil disinkronkan kembali.', 'success');
    });
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && store.getCurrentUser()
        && (!this.lastSyncedAt || Date.now() - this.lastSyncedAt.getTime() > 30000)) {
        this.refreshWorkspace();
      }
    });
  }

  registerServiceWorker() {
    if (!('serviceWorker' in navigator) || !window.isSecureContext
      || window.location.hostname === 'appassets.androidplatform.net') return;
    const hadController = Boolean(navigator.serviceWorker.controller);
    if (hadController) {
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        const hasUnsavedForm = Array.from(document.forms).some(form => Array.from(form.elements).some(element => {
          if (element.disabled || ['button', 'submit', 'reset', 'hidden'].includes(element.type)) return false;
          if (element.type === 'file') return Boolean(element.files?.length);
          if (element.type === 'checkbox' || element.type === 'radio') return element.checked !== element.defaultChecked;
          if (element instanceof HTMLSelectElement) {
            const selected = Array.from(element.options).map(option => option.selected);
            const defaults = Array.from(element.options).map(option => option.defaultSelected);
            if (!element.multiple && !defaults.some(Boolean) && defaults.length) defaults[0] = true;
            return selected.some((value, index) => value !== defaults[index]);
          }
          return 'defaultValue' in element && element.value !== element.defaultValue;
        }));
        const hasOpenModal = document.querySelector('.modal-overlay.open');
        const hasCartItems = document.querySelector('#pos-cart-items .pos-cart-row');
        if (hasUnsavedForm || hasOpenModal || hasCartItems) {
          this.showToast('Pembaruan siap', 'Selesaikan pekerjaan ini, lalu muat ulang halaman untuk memakai versi terbaru.', 'info');
          return;
        }
        window.location.reload();
      }, { once: true });
    }
    navigator.serviceWorker.register('./sw.js', { scope: './' })
      .then(registration => registration.update())
      .catch(error => console.warn('KlinLaundry offline shell could not be registered.', error));
  }

  setupModalAccessibility() {
    const modals = new Set();
    this.lastExternalFocus = document.activeElement;
    document.addEventListener('focusin', event => {
      const target = event.target;
      if (target instanceof HTMLElement && !target.closest('.modal-overlay')) this.lastExternalFocus = target;
    });
    const focusableElements = modal => Array.from(modal.querySelectorAll(
      'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
    )).filter(element => element.getClientRects().length > 0);

    const restoreFocus = modal => {
      const previous = this.modalFocusReturn.get(modal);
      this.modalFocusReturn.delete(modal);
      if (previous?.isConnected) previous.focus({ preventScroll: true });
    };

    const syncModalState = modal => {
      const isOpen = modal.classList.contains('open');
      if (!modal.hasAttribute('role')) modal.setAttribute('role', 'dialog');
      modal.setAttribute('aria-modal', 'true');
      modal.setAttribute('aria-hidden', String(!isOpen));
      const wasOpen = this.modalFocusReturn.has(modal);
      if (isOpen && !wasOpen) {
        const currentFocus = document.activeElement;
        this.modalFocusReturn.set(modal, modal.contains(currentFocus) ? this.lastExternalFocus : currentFocus);
        requestAnimationFrame(() => {
          if (!modal.classList.contains('open')) return;
          const first = focusableElements(modal)[0];
          if (first) first.focus({ preventScroll: true });
          else {
            modal.tabIndex = -1;
            modal.focus({ preventScroll: true });
          }
        });
      } else if (!isOpen && wasOpen) {
        restoreFocus(modal);
      }
    };

    if ('MutationObserver' in window) {
      this.modalObserver = new MutationObserver(records => {
        records.forEach(record => {
          if (record.type === 'attributes') {
            if (record.target.matches('.modal-overlay')) syncModalState(record.target);
            return;
          }
          record.addedNodes.forEach(node => {
            if (!(node instanceof HTMLElement)) return;
            if (node.matches('.modal-overlay')) {
              modals.add(node);
              syncModalState(node);
            }
            node.querySelectorAll('.modal-overlay').forEach(modal => {
              modals.add(modal);
              syncModalState(modal);
            });
          });
        });
      });
      this.modalObserver.observe(document.body, { attributes: true, attributeFilter: ['class'], childList: true, subtree: true });
      document.querySelectorAll('.modal-overlay').forEach(modal => {
        modals.add(modal);
        syncModalState(modal);
      });
    } else {
      document.querySelectorAll('.modal-overlay').forEach(modal => modals.add(modal));
    }

    document.addEventListener('keydown', event => {
      const openModals = Array.from(modals).filter(modal => modal.classList.contains('open'));
      const activeModal = openModals[openModals.length - 1];
      if (!activeModal) return;

      if (event.key === 'Escape') {
        event.preventDefault();
        activeModal.classList.remove('open');
        restoreFocus(activeModal);
        return;
      }

      if (event.key !== 'Tab') return;
      const focusables = focusableElements(activeModal);
      if (!focusables.length) {
        event.preventDefault();
        activeModal.tabIndex = -1;
        activeModal.focus();
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (event.shiftKey && (document.activeElement === first || !activeModal.contains(document.activeElement))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !activeModal.contains(document.activeElement))) {
        event.preventDefault();
        first.focus();
      }
    });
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
          const refreshed = await this.refreshWorkspace({ notify: true });
          if (refreshed) this.showToast('Data diperbarui', 'Data terbaru berhasil dimuat dari Supabase.', 'success');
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
