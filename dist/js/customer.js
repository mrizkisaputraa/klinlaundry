/**
 * KlinLaundry v2.0 - Customer Portal & Guest Order Tracker
 * Provides active order tracking, visual timeline, digital receipt, service calculator,
 * and accessibility mode for senior users.
 */

import { store, realtimeBus, showAppError, formatOrderStatus, escapeHtml } from './store.js?v=20261209-realtime';

export class CustomerPortal {
  constructor(containerId) {
    this.container = document.getElementById(containerId);
    this.activeCustomer = null;
    this.currentTab = 'home'; // 'home' | 'timeline' | 'services' | 'history' | 'receipt'
    this.selectedOrderId = null;
    this.orderPhotos = [];
    this.isActive = false;

    realtimeBus.on('data_refreshed', () => {
      if (!this.isActive) return;
      const customerId = store.getCurrentUser()?.customerId;
      if (customerId) this.activeCustomer = store.getCustomerById(customerId) || this.activeCustomer;
      this.renderPreservingInputs();
    });
  }

  setCustomer(customerId) {
    if (customerId === 'guest') {
      this.activeCustomer = null;
    } else {
      this.activeCustomer = store.getCustomerById(customerId);
    }
    this.render();
  }

  showOrderReceipt(orderId) {
    this.selectedOrderId = orderId;
    this.currentTab = 'receipt';
    this.render();
  }

  showOrderTimeline(orderId) {
    this.selectedOrderId = orderId;
    this.currentTab = 'timeline';
    this.render();
  }

  render() {
    if (!this.container) return;

    let contentHtml = '';
    switch (this.currentTab) {
      case 'timeline':
        contentHtml = this.renderTimelineView();
        break;
      case 'receipt':
        contentHtml = this.renderReceiptView();
        break;
      case 'services':
        contentHtml = this.renderServicesView();
        break;
      case 'history':
        contentHtml = this.renderHistoryView();
        break;
      case 'account':
        contentHtml = this.renderAccountView();
        break;
      case 'home':
      default:
        contentHtml = this.renderHomeView();
        break;
    }

    const websiteLayout = document.documentElement.classList.contains('public-website');
    const currentUser = store.getCurrentUser();

    this.container.innerHTML = `
      ${websiteLayout ? `
        <div class="public-site web-customer-site">
          <header class="public-site-header web-customer-header">
            <a class="public-site-brand" href="#customer-home" aria-label="KlinLaundry, beranda">
              <img src="assets/logo.jpg" alt="">
              <span><strong>KlinLaundry</strong><small>Laundry untuk sehari-hari</small></span>
            </a>
            <nav class="public-site-nav web-customer-nav" aria-label="Navigasi pelanggan">
              <button type="button" class="public-nav-link ${this.currentTab === 'home' ? 'web-customer-nav-active' : ''}" data-nav="home">Beranda</button>
              <button type="button" class="public-nav-link ${['history', 'timeline', 'receipt'].includes(this.currentTab) ? 'web-customer-nav-active' : ''}" data-nav="history">Pesanan</button>
              <button type="button" class="public-nav-link ${this.currentTab === 'services' ? 'web-customer-nav-active' : ''}" data-nav="services">Layanan</button>
              <button type="button" class="public-nav-link ${this.currentTab === 'account' ? 'web-customer-nav-active' : ''}" data-nav="account">Akun</button>
            </nav>
            <div class="web-customer-session">
              <span class="web-customer-greeting">${currentUser ? `Halo, ${escapeHtml(currentUser.full_name?.split(' ')[0] || 'Pelanggan')}` : 'Mode tamu'}</span>
              ${currentUser
                ? '<button type="button" class="web-customer-logout" id="btn-web-customer-logout">Keluar</button>'
                : '<button type="button" class="public-nav-cta" id="btn-web-customer-login">Masuk</button>'}
            </div>
          </header>
      ` : ''}
      <div class="customer-wrapper ${websiteLayout ? 'web-customer-wrapper' : ''}" id="customer-home">
        <!-- Persona Quick Selector -->
        <div class="persona-ribbon">
          <div class="persona-tag"><span>Akun: ${store.getCurrentUser()?.full_name || 'Pelanggan'}</span></div>
          <label class="senior-toggle-label">
            <input type="checkbox" id="senior-mode-chk" ${document.documentElement.getAttribute('data-senior') === 'true' ? 'checked' : ''}>
            <span>Mode Huruf Besar (Senior)</span>
          </label>
        </div>

        <div class="main-viewport customer-view-${this.currentTab}">
          ${contentHtml}
        </div>

        <!-- Mobile Bottom Tab Navigation -->
        <nav class="mobile-bottom-nav">
          <button class="nav-tab-btn ${this.currentTab === 'home' ? 'active' : ''}" data-nav="home">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>
            <span>Beranda</span>
          </button>
          <button class="nav-tab-btn ${this.currentTab === 'history' ? 'active' : ''}" data-nav="history">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><rect x="2" y="7" width="20" height="14" rx="2" ry="2"/><path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/></svg>
            <span>Pesanan</span>
          </button>
          <button class="nav-tab-btn ${this.currentTab === 'services' ? 'active' : ''}" data-nav="services">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/></svg>
            <span>Layanan</span>
          </button>
          <button class="nav-tab-btn ${this.currentTab === 'account' ? 'active' : ''}" data-nav="account">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
            <span>Akun</span>
          </button>
          <button class="nav-tab-btn" id="btn-quick-track-modal">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"/></svg>
            <span>Lacak Tamu</span>
          </button>
        </nav>
      </div>
      ${websiteLayout ? `
        <footer class="public-site-footer web-customer-footer">
          <a class="public-site-brand" href="#customer-home"><img src="assets/logo.jpg" alt=""><span><strong>KlinLaundry</strong><small>Laundry untuk sehari-hari</small></span></a>
          <p>Kelola cucian dan pantau pesanan dengan lebih praktis.</p>
          <span>© ${new Date().getFullYear()} KlinLaundry</span>
        </footer>
      </div>` : ''}
    `;

    this.attachEventListeners();
    if (this.currentTab === 'timeline' && this.selectedOrderId) this.loadOrderPhotos(this.selectedOrderId);
  }

  async loadOrderPhotos(orderId) {
    const slot = document.getElementById('customer-order-photos');
    if (!slot) return;
    if (!store.getCurrentUser()) {
      slot.textContent = 'Masuk ke akun pelanggan yang terhubung untuk melihat foto pesanan.';
      return;
    }
    slot.textContent = 'Memuat foto pesanan…';
    try {
      const photos = await store.getSignedOrderPhotos(orderId);
      if (this.currentTab !== 'timeline' || this.selectedOrderId !== orderId) return;
      this.orderPhotos = photos;
      slot.innerHTML = photos.length
        ? photos.map(photo => `
            <figure class="order-photo-card">
              <img src="${escapeHtml(photo.url)}" alt="Foto kondisi pesanan" loading="lazy">
              ${photo.caption ? `<figcaption>${photo.caption}</figcaption>` : ''}
            </figure>
          `).join('')
        : '<p class="form-hint">Belum ada foto untuk pesanan ini.</p>';
    } catch (error) {
      if (this.currentTab === 'timeline' && this.selectedOrderId === orderId) {
        slot.textContent = error?.message || 'Foto pesanan tidak dapat dimuat.';
      }
    }
  }

  renderPreservingInputs() {
    const fields = Array.from(this.container.querySelectorAll('input[id], select[id], textarea[id]'))
      .map(field => ({
        id: field.id,
        value: field.value,
        checked: 'checked' in field ? field.checked : undefined,
      }));
    const focusedField = this.container.contains(document.activeElement) ? document.activeElement : null;
    const focusedId = focusedField?.id;
    const selectionStart = typeof focusedField?.selectionStart === 'number' ? focusedField.selectionStart : null;
    const selectionEnd = typeof focusedField?.selectionEnd === 'number' ? focusedField.selectionEnd : null;

    this.render();

    fields.forEach(state => {
      const field = document.getElementById(state.id);
      if (!field || !this.container.contains(field)) return;
      field.value = state.value;
      if (state.checked !== undefined) field.checked = state.checked;
    });

    if (focusedId) {
      const field = document.getElementById(focusedId);
      if (field && this.container.contains(field)) {
        field.focus({ preventScroll: true });
        if (selectionStart !== null && typeof field.setSelectionRange === 'function') {
          field.setSelectionRange(selectionStart, selectionEnd ?? selectionStart);
        }
      }
    }
  }

  renderHomeView() {
    const custName = this.activeCustomer ? this.activeCustomer.full_name : 'Pelanggan';
    const allOrders = store.getOrders();
    const activeServices = store.getServices().filter(service => service.is_active);
    const customerOrders = this.activeCustomer
      ? allOrders.filter(o => o.customer_id === this.activeCustomer.id)
      : [];

    const activeOrder = customerOrders.find(o => o.status !== 'done' && o.status !== 'cancelled') || customerOrders[0];

    return `
      <div class="customer-home-grid">
      <!-- Hero Header Card -->
      <section class="customer-hero-card">
        <img class="hero-banner-art" src="assets/banner.jpg" alt="Laundry Illustration">
        <div class="hero-greeting">
          <h2>Halo, ${escapeHtml(custName.split(' ')[0])}! ✨</h2>
          <p>Pakaian Anda kami rawat higienis & wangi sepanjang hari.</p>
        </div>
        
        <!-- Fast Guest Track Search -->
        <div class="quick-guest-track-bar">
          <form id="quick-track-form" style="display:flex;align-items:center;gap:8px;flex:1;min-width:0;">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/></svg>
            <input type="text" id="quick-track-input" required placeholder="Kode lacak atau nomor nota...">
            <button type="submit" id="btn-quick-track-submit">Lacak Cucian</button>
          </form>
        </div>
      </section>

      <!-- Active Order Card -->
      <section class="customer-home-order">
        ${activeOrder ? this.renderActiveOrderCard(activeOrder) : this.renderEmptyOrderCard()}
      </section>

      <!-- Service Highlights / Shortcuts -->
      <section class="customer-home-services">
        <div class="customer-section-heading">
          <div>
            <span class="customer-section-kicker">PILIHAN UNTUK ANDA</span>
            <h3>Layanan Populer</h3>
          </div>
          <button class="btn-outline" data-nav="services">Lihat Semua</button>
        </div>

      <div class="services-grid customer-home-services-grid">
        ${activeServices.slice(0, 3).map(svc => `
          <div class="service-card">
            <div class="service-icon-box">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/></svg>
            </div>
            <div class="service-details">
              <h4>${svc.name}</h4>
              <p>${svc.description}</p>
            </div>
            <div class="service-price-tag">
              <div class="service-price">Rp ${svc.price.toLocaleString('id-ID')}</div>
              <div class="service-unit">per ${svc.unit}</div>
            </div>
          </div>
        `).join('') || `
          <div class="customer-empty-service">
            <span class="customer-empty-service-icon" aria-hidden="true">✦</span>
            <div>
              <strong>Layanan sedang disiapkan</strong>
              <p>Silakan tanyakan pilihan layanan langsung di outlet KlinLaundry.</p>
            </div>
          </div>
        `}
      </div>
      </section>
      </div>
    `;
  }

  renderActiveOrderCard(order) {
    const isReady = order.status === 'ready';
    const humanStatusMap = {
      received: 'Cucian Anda telah diterima kasir dan masuk antrean proses.',
      weighed: 'Cucian telah ditimbang & dicek kondisinya dengan seksama.',
      washing: 'Cucian sedang dalam tahap pencucian higienis.',
      drying: 'Cucian sedang dalam tahap pengeringan suhu terkontrol.',
      ironing: 'Cucian sedang disetrika uap halus dan dikemas rapi.',
      ready: '🎉 Cucian Anda SIAP DIAMBIL! Silakan ambil di outlet kami.',
      done: 'Cucian telah diambil. Terima kasih telah mempercayai KlinLaundry!',
      cancelled: 'Pesanan ini telah dibatalkan.'
    };

    const steps = [
      { id: 'received', label: 'Diterima' },
      { id: 'washing', label: 'Dicuci' },
      { id: 'drying', label: 'Kering' },
      { id: 'ironing', label: 'Setrika' },
      { id: 'ready', label: 'Siap' }
    ];

    const currentStepIdx = ['received', 'weighed', 'washing', 'drying', 'ironing', 'ready', 'done'].indexOf(order.status);
    const progressWidth = Math.min(100, Math.max(0, (currentStepIdx / 5) * 100));

    return `
      <div class="active-order-card">
        <div class="order-card-header">
          <div>
            <div class="receipt-chip">${order.receipt_no}</div>
            <div class="tracking-chip">Kode Lacak: <strong>${order.tracking_code}</strong> ${order.is_express ? '⚡ <span style="color:#d97706; font-weight:700;">EXPRESS</span>' : ''}</div>
          </div>
          <span class="status-badge ${order.status}">
            ● ${formatOrderStatus(order.status)}
          </span>
        </div>

        <!-- Human Status Banner -->
        <div class="status-human-banner ${isReady ? 'ready' : ''}">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="flex-shrink: 0;"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/></svg>
          <div>
            ${humanStatusMap[order.status]}
            <div style="font-size: 0.78rem; opacity: 0.85; margin-top: 3px;">
              Estimasi Selesai: <strong>${new Date(order.est_done_at).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' })} WIB</strong>
            </div>
          </div>
        </div>

        <!-- Micro Stepper -->
        <div class="stepper-horizontal">
          <div class="stepper-line">
            <div class="stepper-line-fill" style="width: ${progressWidth}%"></div>
          </div>
          ${steps.map((st, i) => {
            const stepOrderIdx = ['received', 'weighed', 'washing', 'drying', 'ironing', 'ready', 'done'].indexOf(st.id);
            const isCompleted = currentStepIdx > stepOrderIdx;
            const isActive = order.status === st.id;
            return `
              <div class="step-node ${isCompleted ? 'completed' : ''} ${isActive ? 'active' : ''} ${isActive && isReady ? 'ready-active' : ''}">
                <div class="step-circle">${isCompleted ? '✓' : (i + 1)}</div>
                <div class="step-label">${st.label}</div>
              </div>
            `;
          }).join('')}
        </div>

        <!-- Actions -->
        <div class="order-card-actions">
          <button class="btn-primary btn-view-timeline" data-order-id="${order.id}">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/></svg>
            Detail Timeline
          </button>
          <button class="btn-secondary btn-view-receipt" data-order-id="${order.id}">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>
            Nota Digital
          </button>
        </div>
      </div>
    `;
  }

  renderEmptyOrderCard() {
    return `
      <div class="active-order-card customer-empty-order-card">
        <div class="customer-empty-order-icon" aria-hidden="true">
          <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M7 3h10l2 4v14H5V7l2-4Z"/><path d="M5 7h14M9 11h6M9 15h6"/><path d="m9 3 3 4 3-4"/></svg>
        </div>
        <div class="customer-empty-order-copy">
          <span class="customer-section-kicker">PESANAN ANDA</span>
          <h3>Belum ada cucian aktif</h3>
          <p>Pesanan yang terhubung dengan akun Anda akan muncul di sini. Anda juga bisa melacak pesanan dengan nomor nota.</p>
        </div>
        <button class="btn-primary" id="btn-empty-track">Lacak dengan nomor nota <span aria-hidden="true">→</span></button>
      </div>
    `;
  }

  renderTimelineView() {
    const order = store.getOrderById(this.selectedOrderId) || store.getOrders()[0];
    if (!order) return '<p>Pesanan tidak ditemukan.</p>';

    const cust = store.getCustomerById(order.customer_id);
    const whatsappDigits = String(store.getBusinessSettings()?.whatsapp || '').replace(/\D/g, '');
    const whatsappUrl = whatsappDigits
      ? `https://wa.me/${whatsappDigits}?text=${encodeURIComponent(`Halo, saya ingin menanyakan status pesanan ${order.receipt_no}.`)}`
      : '';

    return `
      <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px;">
        <button class="btn-secondary" style="min-height: 36px; padding: 6px 14px;" data-nav="home">
          ← Kembali
        </button>
        <span class="status-badge ${order.status}">● ${formatOrderStatus(order.status)}</span>
      </div>

      <div class="active-order-card">
        <div>
          <h3 style="font-size: 1.15rem; font-weight: 800;">${order.receipt_no}</h3>
          <p style="font-size: 0.8rem; color: var(--text-muted);">Pelanggan: <strong>${cust?.full_name || order.guest_customer_name || 'Pelanggan'}</strong> | Telp: ${cust?.phone || '-'}</p>
        </div>

        <div style="border-top: 1px dashed var(--border); padding-top: 14px;">
          <h4 style="font-size: 0.95rem; font-weight: 700; margin-bottom: 14px;">Riwayat Perjalanan Cucian</h4>
          
          <div style="display: flex; flex-direction: column; gap: 16px; position: relative; padding-left: 28px;">
            <div style="position: absolute; left: 10px; top: 8px; bottom: 8px; width: 2px; background: var(--border);"></div>

            ${order.history.map((h, i) => `
              <div style="position: relative;">
                <div style="position: absolute; left: -24px; top: 2px; width: 14px; height: 14px; border-radius: 50%; background: ${i === order.history.length - 1 ? 'var(--primary)' : '#94a3b8'}; border: 2px solid var(--bg-card); box-shadow: 0 0 0 2px var(--border);"></div>
                <div style="font-weight: 700; font-size: 0.88rem; text-transform: capitalize; color: var(--text-main);">
                  Tahap: ${formatOrderStatus(h.status)}
                </div>
                <div style="font-size: 0.78rem; color: var(--text-muted); margin-top: 2px;">
                  ${h.note}
                </div>
                <div style="font-size: 0.72rem; color: var(--text-subtle); margin-top: 2px;">
                  ${new Date(h.at).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' })} WIB
                </div>
              </div>
            `).join('')}
          </div>
        </div>

        <div style="margin-top: 10px; display: flex; gap: 10px;">
          <button class="btn-primary btn-view-receipt" style="flex: 1;" data-order-id="${order.id}">Lihat Nota Digital</button>
          ${whatsappUrl ? `<a class="btn-outline" style="flex: 1; text-align: center;" href="${escapeHtml(whatsappUrl)}" target="_blank" rel="noopener noreferrer">Chat WhatsApp</a>` : ''}
        </div>
        <div class="order-photo-section">
          <h4>Foto kondisi cucian</h4>
          <div id="customer-order-photos" class="order-photo-grid" aria-live="polite">Memuat foto pesanan…</div>
        </div>
      </div>
    `;
  }

  renderReceiptView() {
    const order = store.getOrderById(this.selectedOrderId) || store.getOrders()[0];
    if (!order) return '<p>Pesanan tidak ditemukan.</p>';
    const cust = store.getCustomerById(order.customer_id);

    return `
      <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px;">
        <button class="btn-secondary" style="min-height: 36px; padding: 6px 14px;" data-nav="home">
          ← Kembali
        </button>
        <button class="btn-primary" id="btn-print-receipt" style="min-height: 36px; padding: 6px 14px;">
          🖨️ Cetak Nota
        </button>
      </div>

      <div class="thermal-receipt" id="printable-receipt">
        <div class="center bold" style="font-size: 14px;">KLINLAUNDRY EXPRESS</div>
        <div class="center">Bersih, Wangi & Tepat Waktu</div>
        <div class="center" style="font-size: 10px;">Layanan cuci dan perawatan pakaian</div>
        <div class="double-divider"></div>

        <div class="item-row">
          <span>No. Nota:</span>
          <span class="bold">${order.receipt_no}</span>
        </div>
        <div class="item-row">
          <span>Kode Lacak:</span>
          <span class="bold">${order.tracking_code}</span>
        </div>
        <div class="item-row">
          <span>Tanggal:</span>
          <span>${new Date(order.created_at).toLocaleString('id-ID', { dateStyle: 'short', timeStyle: 'short' })}</span>
        </div>
        <div class="item-row">
          <span>Pelanggan:</span>
          <span>${cust?.full_name || 'Pelanggan'} (${cust?.phone || '-'})</span>
        </div>
        ${order.is_express ? '<div class="item-row bold" style="color:#d97706;"><span>Layanan:</span><span>⚡ KILAT EXPRESS</span></div>' : ''}
        <div class="divider"></div>

        <div class="bold" style="margin-bottom: 4px;">RINCIAN LAYANAN:</div>
        ${order.items.map(it => `
          <div class="item-row">
            <span>${it.service_name} (${it.qty} ${it.unit})</span>
            <span>Rp ${it.subtotal.toLocaleString('id-ID')}</span>
          </div>
        `).join('')}

        <div class="divider"></div>
        <div class="item-row">
          <span>Subtotal:</span>
          <span>Rp ${order.subtotal.toLocaleString('id-ID')}</span>
        </div>
        ${Number(order.express_surcharge) > 0 ? `
          <div class="item-row">
            <span>Biaya Express:</span>
            <span>Rp ${Number(order.express_surcharge).toLocaleString('id-ID')}</span>
          </div>
        ` : ''}
        ${order.discount > 0 ? `
          <div class="item-row">
            <span>Diskon:</span>
            <span>-Rp ${order.discount.toLocaleString('id-ID')}</span>
          </div>
        ` : ''}
        <div class="item-row bold" style="font-size: 13px;">
          <span>TOTAL:</span>
          <span>Rp ${order.total.toLocaleString('id-ID')}</span>
        </div>
        <div class="item-row">
          <span>Dibayar:</span>
          <span>Rp ${order.paid_amount.toLocaleString('id-ID')}</span>
        </div>
        <div class="item-row bold">
          <span>Sisa Tagihan:</span>
          <span>Rp ${Math.max(0, order.total - order.paid_amount).toLocaleString('id-ID')}</span>
        </div>
        <div class="item-row">
          <span>Status Pembayaran:</span>
          <span class="bold" style="text-transform: uppercase;">${order.payment_status === 'paid' ? 'LUNAS' : (order.payment_status === 'partial' ? 'DP (SEBAGIAN)' : 'BELUM LUNAS')}</span>
        </div>

        <div class="divider"></div>
        <div class="center" style="font-size: 11px;">Estimasi Selesai:</div>
        <div class="center bold">${new Date(order.est_done_at).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' })} WIB</div>
        
        <div class="receipt-qr-sim">
          <!-- Inline QR simulation vector -->
          <svg width="110" height="110" viewBox="0 0 100 100" fill="#000">
            <rect width="100" height="100" fill="#fff"/>
            <rect x="10" y="10" width="25" height="25" fill="#000"/>
            <rect x="15" y="15" width="15" height="15" fill="#fff"/>
            <rect x="19" y="19" width="7" height="7" fill="#000"/>
            <rect x="65" y="10" width="25" height="25" fill="#000"/>
            <rect x="70" y="15" width="15" height="15" fill="#fff"/>
            <rect x="74" y="19" width="7" height="7" fill="#000"/>
            <rect x="10" y="65" width="25" height="25" fill="#000"/>
            <rect x="15" y="70" width="15" height="15" fill="#fff"/>
            <rect x="19" y="74" width="7" height="7" fill="#000"/>
            <rect x="42" y="20" width="6" height="6" fill="#000"/>
            <rect x="48" y="42" width="14" height="14" fill="#000"/>
            <rect x="68" y="68" width="12" height="12" fill="#000"/>
            <rect x="40" y="75" width="8" height="8" fill="#000"/>
          </svg>
        </div>
        <div class="center" style="font-size: 10px;">Pindai QR ini untuk melacak status cucian</div>
        <div class="divider"></div>
        <div class="center" style="font-size: 10px;">Terima kasih atas kunjungan Anda!</div>
      </div>
    `;
  }

  renderServicesView() {
    const services = store.getServices().filter(s => s.is_active);

    return `
      <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 4px;">
        <h3 style="font-size: 1.1rem; font-weight: 800;">Katalog Layanan & Tarif</h3>
      </div>

      ${services.length ? `<!-- Cost Calculator Widget -->
      <section class="calc-widget" aria-labelledby="calc-widget-title">
        <header class="calc-widget-header">
          <h4 id="calc-widget-title">🧮 Estimasi Biaya Cucian</h4>
          <p>Pilih layanan dan masukkan jumlah cucian. Tarif dikalikan jumlah; Express menambahkan biaya sesuai layanan.</p>
        </header>
        <div class="calc-field">
          <label for="calc-service-select">Pilih layanan</label>
          <select id="calc-service-select">
            ${services.map(s => `<option value="${escapeHtml(s.id)}" data-price="${Number(s.price) || 0}" data-express="${Number(s.express_surcharge_pct) || 0}" data-unit="${escapeHtml(s.unit)}">${escapeHtml(s.name)} (Rp ${Number(s.price || 0).toLocaleString('id-ID')}/${escapeHtml(s.unit)})</option>`).join('')}
          </select>
        </div>
        <div class="calc-fields-grid">
          <div class="calc-field calc-quantity-field">
            <label for="calc-qty-input">Jumlah cucian (<span id="calc-qty-unit" class="calc-qty-unit">kg</span>)</label>
            <input type="number" id="calc-qty-input" value="1" min="1" step="1" inputmode="decimal" aria-describedby="calc-qty-help">
            <small id="calc-qty-help" class="calc-field-help">Masukkan perkiraan jumlah cucian.</small>
          </div>
          <div class="calc-express-card" id="calc-express-card">
            <label class="calc-express-choice" for="calc-express-chk">
              <input type="checkbox" id="calc-express-chk" aria-describedby="calc-express-help">
              <span class="calc-express-copy">
                <strong>Paket Express</strong>
                <small id="calc-express-help">Pilih jika ingin menggunakan layanan Express.</small>
              </span>
            </label>
            <span class="calc-express-rate" id="calc-express-rate">+0%</span>
          </div>
        </div>
        <div class="calc-breakdown" aria-label="Rincian estimasi biaya">
          <div class="calc-breakdown-row">
            <div><strong>Biaya layanan</strong><small id="calc-base-detail"></small></div>
            <strong id="calc-base-result">—</strong>
          </div>
          <div class="calc-breakdown-row">
            <div><strong id="calc-express-breakdown-label">Tambahan Express</strong><small id="calc-express-breakdown-detail">Belum dipilih</small></div>
            <strong id="calc-express-result">—</strong>
          </div>
        </div>
        <div class="calc-total-box" aria-live="polite" aria-atomic="true">
          <div class="calc-total-copy">
            <strong>Perkiraan total</strong>
            <small>Total akhir mengikuti hasil penimbangan atau pemeriksaan cucian.</small>
          </div>
          <span class="calc-total-val" id="calc-total-result">—</span>
        </div>
      </section>` : '<div class="active-order-card"><strong>Belum ada layanan aktif.</strong><span>Daftar layanan akan muncul setelah pemilik menambahkannya.</span></div>'}

      <!-- Full Services List -->
      <div class="services-grid" style="margin-top: 10px;">
        ${services.map(svc => `
          <div class="service-card">
            <div class="service-icon-box">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20.38 3.46L16 2a4 4 0 0 1-8 0L3.62 3.46a2 2 0 0 0-1.34 2.23l.58 3.47a1 1 0 0 0 .99.84H6v10c0 1.1.9 2 2 2h8a2 2 0 0 0 2-2V10h2.15a1 1 0 0 0 .99-.84l.58-3.47a2 2 0 0 0-1.34-2.23z"/></svg>
            </div>
            <div class="service-details">
              <h4>${svc.name}</h4>
              <p>${svc.description}</p>
              <div style="font-size: 0.72rem; color: var(--primary); font-weight: 700; margin-top: 4px;">
                ⏱️ Estimasi: ${svc.est_hours} Jam
              </div>
            </div>
            <div class="service-price-tag">
              <div class="service-price">Rp ${svc.price.toLocaleString('id-ID')}</div>
              <div class="service-unit">per ${svc.unit}</div>
            </div>
          </div>
        `).join('')}
      </div>
    `;
  }

  renderHistoryView() {
    const allOrders = store.getOrders();
    const customerOrders = this.activeCustomer
      ? allOrders.filter(o => o.customer_id === this.activeCustomer.id)
      : (store.guestOrder ? [store.guestOrder] : []);

    return `
      <div class="customer-history-heading">
        <div>
          <span class="customer-section-kicker">AKTIVITAS AKUN</span>
          <h3>Riwayat Pesanan Anda</h3>
        </div>
        <span class="customer-order-count">${customerOrders.length} pesanan</span>
      </div>

      ${customerOrders.length === 0 ? `
        <section class="customer-empty-state customer-history-empty">
          <div class="customer-history-empty-art" aria-hidden="true">
            <svg viewBox="0 0 48 48" fill="none"><rect x="10" y="7" width="28" height="35" rx="7"/><path d="M18 17h12M18 24h12M18 31h7"/><circle cx="34" cy="34" r="8"/><path d="m32 34 1.5 1.5L36.5 32"/></svg>
          </div>
          <span class="customer-section-kicker">RIWAYAT MASIH KOSONG</span>
          <h3>Pesanan Anda akan tampil di sini</h3>
          <p>Setelah Anda menggunakan layanan KlinLaundry, status dan detail pesanan dapat dilihat dari halaman ini.</p>
          <button class="btn-primary" data-nav="home">Kembali ke beranda <span aria-hidden="true">→</span></button>
        </section>
      ` : `
      <div class="order-list-container">
        ${customerOrders.map(ord => `
          <div class="cashier-order-card">
            <div class="cashier-order-row-top">
              <div>
                <div style="font-weight: 800; font-size: 0.95rem;">${ord.receipt_no}</div>
                <div style="font-size: 0.75rem; color: var(--text-muted);">
                  ${new Date(ord.created_at).toLocaleDateString('id-ID', { dateStyle: 'medium' })}
                </div>
              </div>
              <span class="status-badge ${ord.status}">● ${formatOrderStatus(ord.status)}</span>
            </div>

            <div class="order-items-snippet">
              <span>${ord.items.map(i => `${i.service_name} (${i.qty} ${i.unit})`).join(', ')}</span>
              <strong>Rp ${ord.total.toLocaleString('id-ID')}</strong>
            </div>

            <div style="display: flex; gap: 8px; justify-content: flex-end;">
              <button class="btn-secondary btn-view-receipt" style="min-height: 32px; padding: 4px 10px; font-size: 0.78rem;" data-order-id="${ord.id}">Nota</button>
              <button class="btn-primary btn-view-timeline" style="min-height: 32px; padding: 4px 10px; font-size: 0.78rem;" data-order-id="${ord.id}">Lacak</button>
            </div>
          </div>
        `).join('')}
      </div>
      `}
    `;
  }

  renderAccountView() {
    const user = store.getCurrentUser();
    const cust = this.activeCustomer || {
      full_name: user?.full_name || 'Pelanggan',
      phone: user?.phone || '-',
      address: '',
      notes: ''
    };

    return `
      <div class="customer-account-heading">
        <h3 style="font-size: 1.1rem; font-weight: 800;">Profil & Pengaturan Akun</h3>
      </div>

      <div class="active-order-card customer-account-card" style="align-items: center; text-align: center; padding: 24px;">
        <div style="width: 64px; height: 64px; border-radius: 50%; background: var(--primary-light); color: var(--primary); display: flex; align-items: center; justify-content: center; font-size: 2rem; margin-bottom: 8px;">
          ${user?.avatar || '👤'}
        </div>
        <h3 style="font-size: 1.15rem; font-weight: 800;">${cust.full_name}</h3>
        <p style="font-size: 0.82rem; color: var(--text-muted);">${user?.email || 'Email tidak tersedia'}</p>
        <p style="font-size: 0.78rem; color: var(--text-muted);">${cust.phone || 'Nomor telepon belum ditambahkan'}</p>
        <span style="display: inline-block; margin-top: 6px; padding: 3px 10px; border-radius: 99px; background: var(--success-light); color: var(--success); font-size: 0.72rem; font-weight: 700;">
          ✓ Akun Terverifikasi Supabase Auth
        </span>
      </div>

      ${user?.customerId && this.activeCustomer ? `
        <form class="active-order-card customer-account-profile-form" id="customer-profile-form">
          <h4 style="font-size: 0.92rem; font-weight: 800; margin-bottom: 8px;">Ubah Profil Pelanggan</h4>
          <div class="form-group">
            <label for="customer-profile-name">Nama lengkap</label>
            <input id="customer-profile-name" name="full_name" type="text" maxlength="120" required value="${cust.full_name || ''}">
          </div>
          <div class="form-group">
            <label for="customer-profile-address">Alamat</label>
            <textarea id="customer-profile-address" name="address" maxlength="500" rows="2" placeholder="Alamat penjemputan atau pengantaran">${cust.address || ''}</textarea>
          </div>
          <div class="form-group">
            <label for="customer-profile-notes">Catatan khusus</label>
            <textarea id="customer-profile-notes" name="notes" maxlength="1000" rows="2" placeholder="Contoh: hindari pewangi tertentu">${cust.notes || ''}</textarea>
          </div>
          <button type="submit" class="btn-primary" id="btn-save-customer-profile">Simpan Profil</button>
        </form>
      ` : `
        <div class="active-order-card customer-account-profile-form">
          <h4 style="font-size: 0.92rem; font-weight: 800; margin-bottom: 8px;">Profil pelanggan</h4>
          <p style="font-size: 0.82rem; color: var(--text-muted);">${user ? 'Akun ini belum terhubung ke profil pelanggan. Hubungi pemilik laundry agar profil Anda dapat digunakan.' : 'Masuk dengan akun Google untuk menyimpan nama, alamat, dan catatan khusus Anda.'}</p>
        </div>
      `}

      <div class="active-order-card customer-account-notifications">
        <h4 style="font-size: 0.92rem; font-weight: 800; margin-bottom: 8px;">Notifikasi Status Pesanan</h4>
        <div class="customer-notification-list">
          ${store.getNotifications().length ? store.getNotifications().map(notification => `
            <article class="customer-notification ${notification.is_read ? '' : 'unread'}">
              <div><strong>${notification.title}</strong><p>${notification.body}</p><time>${new Date(notification.created_at).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' })}</time></div>
              ${notification.is_read ? '<span class="notification-read-label">Dibaca</span>' : `<button type="button" class="btn-mark-notification-read" data-notification-id="${escapeHtml(notification.id)}">Tandai dibaca</button>`}
            </article>
          `).join('') : '<p style="font-size:0.82rem;color:var(--text-muted);">Belum ada notifikasi status pesanan.</p>'}
        </div>
        <div style="display: flex; justify-content: space-between; align-items: center; padding: 8px 0; border-bottom: 1px solid var(--border);">
          <span style="font-size: 0.84rem;">Mode Ramah Senior (Huruf Besar)</span>
          <input type="checkbox" id="account-senior-chk" ${document.documentElement.getAttribute('data-senior') === 'true' ? 'checked' : ''} style="width: 18px; height: 18px; cursor: pointer;">
        </div>
        <div style="display: flex; justify-content: space-between; align-items: center; padding: 8px 0; border-bottom: 1px solid var(--border);">
          <span style="font-size: 0.84rem;">Notifikasi WhatsApp</span>
          <span style="font-size: 0.76rem; color: var(--text-muted);">Perlu provider bisnis</span>
        </div>
        <div style="display: flex; justify-content: space-between; align-items: center; padding: 8px 0;">
          <span style="font-size: 0.84rem;">Notifikasi push</span>
          <span style="font-size: 0.76rem; color: var(--text-muted);">Perlu konfigurasi FCM</span>
        </div>
      </div>

      <button type="button" class="btn-danger customer-account-logout" id="btn-account-logout" style="width: 100%; min-height: 46px; cursor: pointer;">
        🚪 Keluar / Ganti Akun Lain
      </button>
    `;
  }

  attachEventListeners() {
    // Persona dropdown
    const personaSelect = document.getElementById('customer-persona-select');
    if (personaSelect) {
      personaSelect.addEventListener('change', (e) => {
        this.setCustomer(e.target.value);
      });
    }

    // Senior mode toggle
    const seniorChk = document.getElementById('senior-mode-chk');
    if (seniorChk) {
      seniorChk.addEventListener('change', (e) => {
        if (e.target.checked) {
          document.documentElement.setAttribute('data-senior', 'true');
        } else {
          document.documentElement.removeAttribute('data-senior');
        }
      });
    }

    // Bottom Navigation tabs
    this.container.querySelectorAll('[data-nav]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const navTarget = btn.getAttribute('data-nav');
        this.currentTab = navTarget;
        this.render();
      });
    });

    // View Timeline buttons
    this.container.querySelectorAll('.btn-view-timeline').forEach(btn => {
      btn.addEventListener('click', () => {
        const orderId = btn.getAttribute('data-order-id');
        this.showOrderTimeline(orderId);
      });
    });

    // View Receipt buttons
    this.container.querySelectorAll('.btn-view-receipt').forEach(btn => {
      btn.addEventListener('click', () => {
        const orderId = btn.getAttribute('data-order-id');
        this.showOrderReceipt(orderId);
      });
    });

    // Quick track input on hero card
    const quickTrackForm = document.getElementById('quick-track-form');
    const trackInput = document.getElementById('quick-track-input');
    if (quickTrackForm && trackInput) {
      quickTrackForm.addEventListener('submit', async (event) => {
        event.preventDefault();
        const q = trackInput.value.trim();
        if (!q) return;
        if (/^KL-/i.test(q)) {
          const modal = document.getElementById('guest-track-modal');
          const codeInput = document.getElementById('modal-track-code');
          const phoneInput = document.getElementById('modal-track-phone');
          if (codeInput) codeInput.value = q;
          if (modal) modal.classList.add('open');
          phoneInput?.focus();
          return;
        }
        const submitButton = quickTrackForm.querySelector('button[type="submit"]');
        if (submitButton) submitButton.disabled = true;
        try {
          const found = await store.trackGuestOrder(q);
          if (!found) throw new Error(`Pesanan dengan kode/nota "${q}" tidak ditemukan.`);
          this.showOrderTimeline(found.id);
        } catch (error) {
          showAppError(error, 'Pelacakan gagal');
        } finally {
          if (submitButton?.isConnected) submitButton.disabled = false;
        }
      });
    }

    // Empty order track button
    const emptyTrackBtn = document.getElementById('btn-empty-track');
    if (emptyTrackBtn) {
      emptyTrackBtn.addEventListener('click', () => {
        const modal = document.getElementById('guest-track-modal');
        if (modal) modal.classList.add('open');
      });
    }

    // Modal track button on bottom nav
    const quickTrackModalBtn = document.getElementById('btn-quick-track-modal');
    if (quickTrackModalBtn) {
      quickTrackModalBtn.addEventListener('click', () => {
        const modal = document.getElementById('guest-track-modal');
        if (modal) modal.classList.add('open');
      });
    }

    // Print receipt
    const printBtn = document.getElementById('btn-print-receipt');
    if (printBtn) {
      printBtn.addEventListener('click', () => {
        window.print();
      });
    }

    // Calculator updates
    const calcSelect = document.getElementById('calc-service-select');
    const calcQty = document.getElementById('calc-qty-input');
    const calcExp = document.getElementById('calc-express-chk');
    const calcQtyUnit = document.getElementById('calc-qty-unit');
    const calcQtyHelp = document.getElementById('calc-qty-help');
    const calcExpressCard = document.getElementById('calc-express-card');
    const calcExpressHelp = document.getElementById('calc-express-help');
    const calcExpressRate = document.getElementById('calc-express-rate');
    const calcBaseDetail = document.getElementById('calc-base-detail');
    const calcBaseResult = document.getElementById('calc-base-result');
    const calcExpressBreakdownLabel = document.getElementById('calc-express-breakdown-label');
    const calcExpressBreakdownDetail = document.getElementById('calc-express-breakdown-detail');
    const calcExpressResult = document.getElementById('calc-express-result');
    const calcTotal = document.getElementById('calc-total-result');

    const updateCalc = () => {
      if (!calcSelect || !calcQty || !calcTotal) return;
      const opt = calcSelect.selectedOptions[0];
      if (!opt) return;
      const fractional = ['kg', 'm2'].includes(opt.dataset.unit);
      const minimum = fractional ? 0.5 : 1;
      const unit = opt.dataset.unit;
      const unitLabel = ({ kg: 'kg', m2: 'm²', pcs: 'pcs', pair: 'pasang' })[unit] || unit;
      calcQty.min = String(minimum);
      calcQty.step = fractional ? '0.5' : '1';
      const enteredQty = Number(calcQty.value);
      if (!Number.isFinite(enteredQty) || enteredQty < minimum) {
        calcQty.value = calcQty.min;
      } else if (!fractional && !Number.isInteger(enteredQty)) {
        calcQty.value = String(Math.max(1, Math.ceil(enteredQty)));
      }

      if (calcQtyUnit) calcQtyUnit.textContent = unitLabel;
      if (calcQtyHelp) {
        const quantityHelp = {
          kg: 'Masukkan perkiraan berat. Contoh: 2,5 kg.',
          m2: 'Masukkan perkiraan luas dalam m².',
          pcs: 'Masukkan jumlah barang.',
          pair: 'Masukkan jumlah pasang.',
        };
        calcQtyHelp.textContent = quantityHelp[unit] || `Masukkan jumlah dalam ${unitLabel}.`;
      }

      const unitPrice = Number(opt.getAttribute('data-price')) || 0;
      const qty = Number(calcQty.value) || 0;
      const baseTotal = unitPrice * qty;
      const expressPercent = Math.max(0, Number(opt.getAttribute('data-express')) || 0);
      const expressAvailable = expressPercent > 0;
      if (calcExp) {
        calcExp.disabled = !expressAvailable;
        if (!expressAvailable) calcExp.checked = false;
      }
      const expressSelected = Boolean(calcExp?.checked && expressAvailable);
      const expressTotal = expressSelected ? baseTotal * expressPercent / 100 : 0;
      const formatMoney = value => `Rp ${Math.round(value).toLocaleString('id-ID')}`;
      const formatQuantity = value => value.toLocaleString('id-ID', { maximumFractionDigits: 2 });

      if (calcBaseDetail) calcBaseDetail.textContent = `${formatQuantity(qty)} ${unitLabel} × ${formatMoney(unitPrice)}/${unitLabel}`;
      if (calcBaseResult) calcBaseResult.textContent = formatMoney(baseTotal);
      if (calcExpressCard) calcExpressCard.classList.toggle('is-unavailable', !expressAvailable);
      if (calcExpressRate) calcExpressRate.textContent = expressAvailable ? `+${formatQuantity(expressPercent)}%` : 'Tidak tersedia';
      if (calcExpressHelp) {
        calcExpressHelp.textContent = expressAvailable
          ? `Tambahan ${formatQuantity(expressPercent)}% dari biaya layanan.`
          : 'Express tidak tersedia untuk layanan ini.';
      }
      if (calcExpressBreakdownLabel) {
        calcExpressBreakdownLabel.textContent = expressSelected
          ? `Tambahan Express (${formatQuantity(expressPercent)}%)`
          : 'Tambahan Express';
      }
      if (calcExpressBreakdownDetail) {
        calcExpressBreakdownDetail.textContent = !expressAvailable
          ? 'Tidak tersedia untuk layanan ini'
          : expressSelected ? `${formatQuantity(expressPercent)}% dari biaya layanan` : 'Tidak dipilih';
      }
      if (calcExpressResult) calcExpressResult.textContent = expressSelected ? formatMoney(expressTotal) : '—';
      calcTotal.textContent = formatMoney(baseTotal + expressTotal);
    };

    if (calcSelect) calcSelect.addEventListener('change', updateCalc);
    if (calcQty) calcQty.addEventListener('input', updateCalc);
    if (calcExp) calcExp.addEventListener('change', updateCalc);
    updateCalc();
    // Senior mode toggle in account
    const accSeniorChk = document.getElementById('account-senior-chk');
    if (accSeniorChk) {
      accSeniorChk.addEventListener('change', (e) => {
        if (e.target.checked) {
          document.documentElement.setAttribute('data-senior', 'true');
        } else {
          document.documentElement.removeAttribute('data-senior');
        }
      });
    }

    this.container.querySelectorAll('.btn-mark-notification-read').forEach(button => {
      button.addEventListener('click', async () => {
        button.disabled = true;
        try {
          await store.markNotificationRead(button.dataset.notificationId);
        } catch (error) {
          showAppError(error, 'Notifikasi gagal diperbarui');
          if (button.isConnected) button.disabled = false;
        }
      });
    });

    // Account logout button
    const accLogoutBtn = document.getElementById('btn-account-logout');
    if (accLogoutBtn) {
      accLogoutBtn.addEventListener('click', () => window.klinApp?.logout());
    }

    document.getElementById('btn-web-customer-logout')?.addEventListener('click', () => window.klinApp?.logout());
    document.getElementById('btn-web-customer-login')?.addEventListener('click', () => window.klinApp?.switchRole('login'));

    const profileForm = document.getElementById('customer-profile-form');
    if (profileForm) {
      profileForm.addEventListener('submit', async (event) => {
        event.preventDefault();
        const submitButton = document.getElementById('btn-save-customer-profile');
        const fullName = document.getElementById('customer-profile-name').value.trim();
        const address = document.getElementById('customer-profile-address').value.trim();
        const notes = document.getElementById('customer-profile-notes').value.trim();
        if (submitButton) submitButton.disabled = true;
        try {
          const updatedCustomer = await store.updateCustomerProfile({ fullName, address, notes });
          this.activeCustomer = updatedCustomer;
          this.render();
          window.klinApp?.renderUserSessionBar();
          window.klinApp?.showToast('Profil tersimpan', 'Nama, alamat, dan catatan pelanggan berhasil diperbarui.', 'success');
        } catch (error) {
          showAppError(error, 'Profil gagal disimpan');
        } finally {
          if (submitButton?.isConnected) submitButton.disabled = false;
        }
      });
    }
  }
}


