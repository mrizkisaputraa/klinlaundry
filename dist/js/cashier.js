/**
 * KlinLaundry v2.0 - Cashier POS & Order Management Portal
 * Under-60-second transaction creation, 1-click status advances, status rollback with mandatory reasons,
 * browser receipt printing and periodic Supabase refresh.
 */

import { store, realtimeBus, showAppError, escapeHtml, formatOrderStatus } from './store.js?v=20261209-realtime';
import { isValidServiceQuantity } from './order-rules.js';

export class CashierPortal {
  constructor(containerId) {
    this.container = document.getElementById(containerId);
    this.isActive = false;
    this.currentView = 'orders'; // 'orders' | 'new_order'
    this.activeFilter = 'all'; // 'all' | 'in_progress' | 'ready' | 'done'
    this.searchQuery = '';
    this.receiptModalActionsBound = false;
    
    // New Order Form state
    this.posState = {
      customerId: '',
      newCustomerName: '',
      newCustomerPhone: '',
      isNewCustomer: false,
      selectedItems: [],
      isExpress: false,
      discount: 0,
      paymentMethod: 'cash',
      paidAmount: 0,
      notes: '',
      photoPreview: null,
      requestId: null
    };

    realtimeBus.on('data_refreshed', () => {
      if (this.isActive && this.currentView === 'orders') this.render();
    });
  }

  render() {
    if (!this.container) return;

    const websiteLayout = document.documentElement.classList.contains('public-website');
    const currentUser = store.getCurrentUser();

    this.container.innerHTML = `
      ${websiteLayout ? `
        <div class="public-site web-cashier-site">
          <header class="public-site-header web-cashier-header">
            <a class="public-site-brand" href="#cashier-dashboard" aria-label="KlinLaundry, panel kasir">
              <img src="assets/logo.jpg" alt="">
              <span><strong>KlinLaundry</strong><small>Laundry untuk sehari-hari</small></span>
            </a>
            <nav class="public-site-nav web-cashier-nav" aria-label="Navigasi panel kasir">
              <button type="button" class="public-nav-link cashier-view-nav ${this.currentView === 'orders' ? 'cashier-view-active' : ''}" aria-pressed="${this.currentView === 'orders'}" aria-controls="cashier-content" data-cashier-view="orders">Pesanan</button>
              <button type="button" class="public-nav-link cashier-view-nav ${this.currentView === 'new_order' ? 'cashier-view-active' : ''}" aria-pressed="${this.currentView === 'new_order'}" aria-controls="cashier-content" data-cashier-view="new_order">Transaksi Baru</button>
            </nav>
            <div class="web-cashier-session">
              <span class="web-cashier-greeting">Halo, ${escapeHtml(currentUser?.full_name?.split(' ')[0] || 'Kasir')}</span>
              <button type="button" class="web-cashier-logout" id="btn-web-cashier-logout">Keluar</button>
            </div>
          </header>
      ` : ''}
      <div class="cashier-wrapper ${websiteLayout ? 'web-cashier-wrapper' : ''}">
        <!-- Top Cashier Header & Navigation Tabs -->
        <div class="cashier-dashboard-header" id="cashier-dashboard">
          <div>
            <h2 style="font-size: 1.15rem; font-weight: 800; color: var(--text-main); display: flex; align-items: center; gap: 8px;">
              <span style="font-size: 1.3rem;">🏷️</span> Panel Kasir / POS
            </h2>
            <p style="font-size: 0.78rem; color: var(--text-muted);">
              Input transaksi kilat, kelola antrean cuci & pembaruan status berkala.
            </p>
          </div>
          ${!websiteLayout ? `
            <div class="cashier-view-tabs" role="tablist" aria-label="Pilih tampilan kasir">
              <button type="button" class="cashier-view-tab ${this.currentView === 'orders' ? 'active' : ''}" role="tab" aria-selected="${this.currentView === 'orders'}" aria-controls="cashier-content" data-cashier-view="orders">Daftar Pesanan</button>
              <button type="button" class="cashier-view-tab ${this.currentView === 'new_order' ? 'active' : ''}" role="tab" aria-selected="${this.currentView === 'new_order'}" aria-controls="cashier-content" data-cashier-view="new_order">Transaksi Baru</button>
            </div>
          ` : ''}
        </div>

        <div class="main-viewport cashier-view-${this.currentView}" id="cashier-content" role="tabpanel" style="padding-top: 4px;">
          ${this.currentView === 'new_order' ? this.renderNewOrderView() : this.renderOrderListView()}
        </div>
      </div>
      ${websiteLayout ? `
        <footer class="public-site-footer web-cashier-footer">
          <a class="public-site-brand" href="#cashier-dashboard"><img src="assets/logo.jpg" alt=""><span><strong>KlinLaundry</strong><small>Laundry untuk sehari-hari</small></span></a>
          <p>Kelola pesanan dan pembaruan status cucian.</p>
          <span>© ${new Date().getFullYear()} KlinLaundry</span>
        </footer>
      </div>` : ''}
    `;

    this.attachEventListeners();
  }

  renderOrderListView() {
    let orders = store.getOrders();

    // Filter
    if (this.activeFilter === 'in_progress') {
      orders = orders.filter(o => ['received', 'weighed', 'washing', 'drying', 'ironing'].includes(o.status));
    } else if (this.activeFilter === 'ready') {
      orders = orders.filter(o => o.status === 'ready');
    } else if (this.activeFilter === 'done') {
      orders = orders.filter(o => o.status === 'done');
    }

    // Search
    if (this.searchQuery.trim()) {
      const q = this.searchQuery.toLowerCase();
      orders = orders.filter(o => {
        const cust = store.getCustomerById(o.customer_id);
        return (
          o.receipt_no.toLowerCase().includes(q) ||
          o.tracking_code.toLowerCase().includes(q) ||
          (cust && (cust.full_name.toLowerCase().includes(q) || String(cust.phone || '').includes(q)))
        );
      });
    }

    return `
      <!-- Filter and Search Bar -->
      <div class="cashier-list-controls">
        <div class="search-input-wrapper">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/></svg>
          <input type="text" id="cashier-search-input" value="${escapeHtml(this.searchQuery)}" placeholder="Cari No. Nota, Kode Lacak, Nama, atau No. HP...">
        </div>

        <div class="filter-pills">
          <button class="filter-pill ${this.activeFilter === 'all' ? 'active' : ''}" data-filter="all">Semua (${store.getOrders().length})</button>
          <button class="filter-pill ${this.activeFilter === 'in_progress' ? 'active' : ''}" data-filter="in_progress">Dalam Proses</button>
          <button class="filter-pill ${this.activeFilter === 'ready' ? 'active' : ''}" data-filter="ready">🎉 Siap Diambil</button>
          <button class="filter-pill ${this.activeFilter === 'done' ? 'active' : ''}" data-filter="done">Selesai</button>
        </div>
      </div>

      <!-- Order Cards List -->
      <div class="order-list-container" style="margin-top: 8px;">
        ${orders.length === 0 ? `
          <div style="text-align: center; padding: 40px 20px; color: var(--text-muted);">
            <p>Tidak ada pesanan yang sesuai dengan filter.</p>
          </div>
        ` : ''}

        ${orders.map(ord => this.renderCashierOrderCard(ord)).join('')}
      </div>
    `;
  }

  renderCashierOrderCard(order) {
    const cust = store.getCustomerById(order.customer_id);
    const nextStatusConfig = {
      received: { next: 'weighed', label: '⚖️ Timbang & Cek', cls: 'btn-primary' },
      weighed:  { next: 'washing', label: '🫧 Mulai Cuci', cls: 'btn-primary' },
      washing:  { next: 'drying',  label: '💨 Masuk Kering', cls: 'btn-primary' },
      drying:   { next: 'ironing', label: '👔 Mulai Setrika', cls: 'btn-primary' },
      ironing:  { next: 'ready',   label: '🎉 Set Siap Diambil', cls: 'btn-success' },
      ready:    { next: 'done',    label: '✅ Selesai & Diambil', cls: 'btn-primary' },
      done:     null,
      cancelled: null
    };

    const nextAction = nextStatusConfig[order.status];
    const isLocked = order.status === 'done' || order.status === 'cancelled';

    return `
      <div class="cashier-order-card">
        <div class="cashier-order-row-top">
          <div class="customer-info-block">
            <div class="customer-name">${cust?.full_name || 'Pelanggan Walk-in'}</div>
            <div class="customer-phone">${cust?.phone || '-'} • <strong>${order.receipt_no}</strong></div>
          </div>
          <div style="text-align: right;">
            <span class="status-badge ${order.status}">● ${formatOrderStatus(order.status)}</span>
            <div style="font-size: 0.72rem; color: var(--text-muted); margin-top: 2px;">
              Kode: <strong>${order.tracking_code}</strong>
            </div>
          </div>
        </div>

        <div class="order-items-snippet">
          <div>
            ${order.items.map(it => `${it.service_name} (${it.qty} ${it.unit})`).join(' + ')}
            ${order.is_express ? ' <span style="color:#d97706; font-weight:700;">[EXPRESS]</span>' : ''}
            ${order.notes ? `<div style="font-size:0.75rem; color:var(--text-subtle); margin-top:2px;">Catatan: "${order.notes}"</div>` : ''}
          </div>
          <div style="text-align: right; flex-shrink: 0; margin-left: 10px;">
            <div style="font-weight: 800; color: var(--primary);">Rp ${order.total.toLocaleString('id-ID')}</div>
            <div style="font-size: 0.7rem; font-weight: 700; color: ${order.payment_status === 'paid' ? 'var(--success)' : 'var(--danger)'};">
              ${order.payment_status === 'paid' ? '✓ LUNAS' : (order.payment_status === 'partial' ? 'DP' : 'BELUM BAYAR')}
            </div>
          </div>
        </div>

        <!-- Action Controls -->
        <div class="cashier-action-group">
          ${order.paid_amount < order.total ? `
            <button class="btn-secondary btn-record-payment" data-order-id="${order.id}" style="min-height: 36px; padding: 6px 12px; font-size: 0.78rem;">Terima Pembayaran</button>
          ` : ''}
          <button class="btn-secondary btn-print-receipt-modal" data-order-id="${order.id}" style="min-height: 36px; padding: 6px 12px; font-size: 0.78rem;">
            🖨️ Cetak Nota
          </button>

          ${!isLocked && nextAction ? `
            <button class="${nextAction.cls} advance-btn btn-advance-status" data-order-id="${order.id}" style="min-height: 36px; padding: 6px 14px; font-size: 0.8rem;">
              ${nextAction.label}
            </button>
          ` : ''}

          ${!isLocked && order.status !== 'received' ? `
            <button class="rollback-btn btn-rollback-dialog" data-order-id="${order.id}">
              ↩️ Mundurkan Status
            </button>
          ` : ''}
        </div>
      </div>
    `;
  }

  renderNewOrderView() {
    const customers = store.getCustomers();
    const services = store.getServices().filter(s => s.is_active);

    return `
      <div class="active-order-card" style="padding: 20px;">
        <h3 style="font-size: 1.15rem; font-weight: 800; color: var(--primary); margin-bottom: 4px;">
          ⚡ Form Transaksi Kilat Kasir (< 60 Detik)
        </h3>
        <p style="font-size: 0.8rem; color: var(--text-muted); margin-bottom: 16px;">
          Pilih pelanggan, input berat/layanan, pilih metode bayar, dan simpan nota otomatis.
        </p>

        <form id="pos-fast-form" class="pos-form-container">
          <!-- Step 1: Customer -->
          <div class="form-group">
            <label>1. Pilih Pelanggan (atau Tambah Baru):</label>
            <div style="display: flex; gap: 8px;">
              <select id="pos-customer-select" style="flex: 1;">
                <option value="">-- Pilih Pelanggan Terdaftar --</option>
                ${customers.map(c => `<option value="${c.id}">${c.full_name} (${c.phone || 'tanpa nomor telepon'})</option>`).join('')}
                <option value="new">+ Pelanggan Baru (Walk-in Cepat)</option>
              </select>
            </div>
          </div>

          <!-- New customer rapid input -->
          <div id="pos-new-cust-fields" style="display: none; background: var(--bg-card-subtle); padding: 12px; border-radius: var(--radius-sm); border: 1px dashed var(--border);">
            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px;">
              <div class="form-group">
                <label>Nama Lengkap:</label>
                <input type="text" id="pos-new-name" placeholder="Contoh: Dian Pratama">
              </div>
              <div class="form-group">
                <label>Nomor WhatsApp:</label>
                <input type="text" id="pos-new-phone" placeholder="08123456789">
              </div>
            </div>
          </div>

          <!-- Step 2: Service Selection -->
          <div class="form-group">
            <label>2. Pilih layanan:</label>
            <div class="pos-service-picker">
              ${services.length ? services.map((s, idx) => `
                <div class="pos-service-chip ${idx === 0 ? 'selected' : ''}" data-service-id="${s.id}" data-price="${s.price}" data-unit="${s.unit}">
                  <div style="font-weight: 800;">${s.name.split('(')[0]}</div>
                  <div>Rp ${s.price.toLocaleString('id-ID')} / ${s.unit}</div>
                </div>
              `).join('') : '<p class="form-hint">Belum ada layanan aktif. Minta pemilik menambahkan layanan sebelum membuat nota.</p>'}
            </div>
          </div>

          <!-- Step 3: Weight / Qty & Express -->
          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px;">
            <div class="form-group">
              <label>Berat / Jumlah (<span id="pos-unit-label">kg</span>):</label>
              <input type="number" id="pos-qty-input" value="3.5" min="0.5" step="0.5" required>
            </div>
            <div class="form-group">
              <label>Paket Kilat Express:</label>
              <div style="display: flex; align-items: center; height: 42px; gap: 8px;">
                <input type="checkbox" id="pos-express-chk" style="width: 20px; height: 20px; cursor: pointer;">
                <span style="font-size: 0.82rem; font-weight: 700; color: #d97706;">⚡ Kilat 24 Jam (tambahan sesuai layanan)</span>
              </div>
            </div>
          </div>

          <div class="form-group">
            <button type="button" class="btn-secondary" id="btn-add-service-to-cart">Tambahkan layanan ke nota</button>
            <div class="form-hint">Jumlah layanan harus diatur per item. Satu nota dapat memuat hingga 20 layanan.</div>
          </div>
          <div id="pos-cart-items" aria-live="polite"></div>

          <!-- Step 4: Notes and optional photo -->
          <div class="form-group">
            <label>Catatan Khusus (Noda, Kancing, dll):</label>
            <input type="text" id="pos-notes-input" maxlength="1000" placeholder="Misal: Noda kopi di kemeja putih...">
          </div>
          <div class="form-group">
            <label for="pos-order-photo">Foto kondisi pakaian (opsional, maksimal 5 MB):</label>
            <input type="file" id="pos-order-photo" accept="image/jpeg,image/png,image/webp">
          </div>

          <!-- Step 5: Payment -->
          <div class="form-group">
            <label>Metode Pembayaran:</label>
            <div class="payment-method-selector">
              <button type="button" class="payment-method-btn active" data-method="cash">
                <span>💵 Tunai</span>
              </button>
              <button type="button" class="payment-method-btn" data-method="qris">
                <span>📱 QRIS</span>
              </button>
              <button type="button" class="payment-method-btn" data-method="transfer">
                <span>🏦 Transfer</span>
              </button>
            </div>
          </div>

          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px;">
            <div class="form-group">
              <label>Diskon / Potongan (Rp):</label>
              <input type="number" id="pos-discount-input" value="0" min="0" step="1000">
            </div>
            <div class="form-group">
              <label>Nominal Dibayar (Rp):</label>
            <input type="number" id="pos-paid-input" value="0" min="0" step="1">
            </div>
          </div>

          <!-- Realtime Bill Summary Box -->
          <div style="background: var(--bg-card-subtle); padding: 14px; border-radius: var(--radius-sm); border: 1px solid var(--border); display: flex; justify-content: space-between; align-items: center;">
            <div>
              <div style="font-size: 0.78rem; color: var(--text-muted);">TOTAL TRANSAKSI</div>
              <div id="pos-calc-total-display" style="font-size: 1.4rem; font-weight: 800; color: var(--primary);">
                Rp 0
              </div>
            </div>
            <button type="submit" class="btn-success" id="pos-submit-btn" ${services.length ? '' : 'disabled'} style="min-height: 48px; padding: 10px 24px; font-size: 0.95rem;">
              💾 Simpan & Cetak Nota
            </button>
          </div>
        </form>
      </div>
    `;
  }

  attachEventListeners() {
    document.getElementById('btn-web-cashier-logout')?.addEventListener('click', () => window.klinApp?.logout());

    this.container.querySelectorAll('[data-cashier-view]').forEach(button => {
      button.addEventListener('click', () => {
        const view = button.dataset.cashierView;
        if (!['orders', 'new_order'].includes(view)) return;
        this.currentView = view;
        this.render();
        this.container.querySelector(`[data-cashier-view="${view}"]`)?.focus({ preventScroll: true });
      });
    });

    // Filter pills
    this.container.querySelectorAll('.filter-pill').forEach(btn => {
      btn.addEventListener('click', () => {
        this.activeFilter = btn.getAttribute('data-filter');
        this.render();
      });
    });

    // Search input
    const searchInput = document.getElementById('cashier-search-input');
    if (searchInput) {
      searchInput.addEventListener('input', (e) => {
        const cursorPosition = e.target.selectionStart;
        this.searchQuery = e.target.value;
        this.render();
        const updatedInput = document.getElementById('cashier-search-input');
        if (updatedInput) {
          updatedInput.focus({ preventScroll: true });
          if (cursorPosition !== null) updatedInput.setSelectionRange(cursorPosition, cursorPosition);
        }
      });
    }

    // 1-Click Advance Status
    this.container.querySelectorAll('.btn-advance-status').forEach(btn => {
      btn.addEventListener('click', async () => {
        const orderId = btn.getAttribute('data-order-id');
        btn.disabled = true;
        try {
          await store.advanceOrderStatus(orderId);
        } catch (error) {
          showAppError(error, 'Status gagal diperbarui');
        } finally {
          if (btn.isConnected) btn.disabled = false;
        }
      });
    });

    this.container.querySelectorAll('.btn-record-payment').forEach(btn => {
      btn.addEventListener('click', async () => {
        const order = store.getOrderById(btn.getAttribute('data-order-id'));
        if (!order) return;
        const balance = Math.max(0, order.total - order.paid_amount);
        const modal = document.getElementById('payment-modal');
        const amountInput = document.getElementById('payment-amount-input');
        const orderInput = document.getElementById('payment-order-id');
        const balanceLabel = document.getElementById('payment-balance-label');
        if (!modal || !amountInput || !orderInput || !balanceLabel) return;
        orderInput.value = order.id;
        amountInput.max = String(balance);
        amountInput.value = String(balance);
        balanceLabel.textContent = `Rp ${balance.toLocaleString('id-ID')}`;
        modal.classList.add('open');
        amountInput.focus();
      });
    });

    // Rollback status dialog
    this.container.querySelectorAll('.btn-rollback-dialog').forEach(btn => {
      btn.addEventListener('click', () => {
        const orderId = btn.getAttribute('data-order-id');
        this.openRollbackModal(orderId);
      });
    });

    // Print Receipt Modal
    this.container.querySelectorAll('.btn-print-receipt-modal').forEach(btn => {
      btn.addEventListener('click', () => {
        const orderId = btn.getAttribute('data-order-id');
        this.openThermalReceiptModal(orderId);
      });
    });

    if (!this.receiptModalActionsBound) {
      document.getElementById('thermal-receipt-modal')?.addEventListener('click', (event) => {
        const button = event.target instanceof Element ? event.target.closest('[data-receipt-action]') : null;
        if (!button) return;
        const orderId = button.dataset.orderId;
        if (button.dataset.receiptAction === 'pdf') this.openReceiptPrintWindow(orderId, 'a4');
        if (button.dataset.receiptAction === 'thermal') this.openReceiptPrintWindow(orderId, 'thermal');
        if (button.dataset.receiptAction === 'whatsapp') this.shareReceiptOnWhatsApp(orderId);
      });
      this.receiptModalActionsBound = true;
    }

    // POS Form Logic
    const posForm = document.getElementById('pos-fast-form');
    if (posForm) {
      const custSelect = document.getElementById('pos-customer-select');
      const newCustFields = document.getElementById('pos-new-cust-fields');
      const qtyInput = document.getElementById('pos-qty-input');
      const expressChk = document.getElementById('pos-express-chk');
      const discountInput = document.getElementById('pos-discount-input');
      const paidInput = document.getElementById('pos-paid-input');
      const totalDisplay = document.getElementById('pos-calc-total-display');
      const unitLabel = document.getElementById('pos-unit-label');
      const cartContainer = document.getElementById('pos-cart-items');
      const photoInput = document.getElementById('pos-order-photo');
      if (!Array.isArray(this.posState.selectedItems)) this.posState.selectedItems = [];
      let paymentAmountEdited = false;

      let currentService = store.getServices().find(s => s.is_active) || null;

      const configureQuantityInput = () => {
        if (!qtyInput || !currentService) return;
        const fractional = ['kg', 'm2'].includes(currentService.unit);
        qtyInput.min = fractional ? '0.5' : '1';
        qtyInput.step = fractional ? '0.5' : '1';
        const quantity = Number(qtyInput.value);
        if (!Number.isFinite(quantity) || quantity < Number(qtyInput.min)) {
          qtyInput.value = qtyInput.min;
        } else if (!fractional && !Number.isInteger(quantity)) {
          qtyInput.value = String(Math.max(1, Math.ceil(quantity)));
        }
        if (unitLabel) unitLabel.textContent = currentService.unit;
      };

      // Service chip selector
      this.container.querySelectorAll('.pos-service-chip').forEach(chip => {
        chip.addEventListener('click', () => {
          this.container.querySelectorAll('.pos-service-chip').forEach(c => c.classList.remove('selected'));
          chip.classList.add('selected');
          const svcId = chip.getAttribute('data-service-id');
          currentService = store.getServices().find(s => s.id === svcId);
          configureQuantityInput();
          updatePosTotal();
        });
      });

      // Customer select toggle new customer
      if (custSelect) {
        custSelect.addEventListener('change', () => {
          if (custSelect.value === 'new') {
            newCustFields.style.display = 'block';
          } else {
            newCustFields.style.display = 'none';
          }
        });
      }

      // Payment method buttons
      let selectedMethod = 'cash';
      this.container.querySelectorAll('.payment-method-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          this.container.querySelectorAll('.payment-method-btn').forEach(b => b.classList.remove('active'));
          btn.classList.add('active');
          selectedMethod = btn.getAttribute('data-method');
        });
      });

      const getCartTotals = () => this.posState.selectedItems.reduce((totals, item) => {
        const service = store.getServices().find(candidate => candidate.id === item.service_id);
        if (!service) return totals;
        const lineSubtotal = Math.round(Number(item.qty) * service.price * 100) / 100;
        const lineExpress = expressChk.checked
          ? Math.round(lineSubtotal * (Number(service.express_surcharge_pct) || 0)) / 100
          : 0;
        totals.subtotal += lineSubtotal;
        totals.expressSurcharge += lineExpress;
        return totals;
      }, { subtotal: 0, expressSurcharge: 0 });

      const updatePosTotal = () => {
        const { subtotal, expressSurcharge } = getCartTotals();
        const grossTotal = subtotal + expressSurcharge;
        const disc = Number(discountInput.value) || 0;
        const total = Math.max(0, grossTotal - disc);
        if (totalDisplay) totalDisplay.innerText = 'Rp ' + Math.round(total).toLocaleString('id-ID');
        if (discountInput) discountInput.max = String(grossTotal);
        if (paidInput) paidInput.max = String(total);
        if (paidInput && !paymentAmountEdited) paidInput.value = Math.round(total);
      };

      const renderCart = () => {
        if (cartContainer) {
          cartContainer.innerHTML = this.posState.selectedItems.length
            ? `<div class="pos-cart-list"><strong>Isi nota</strong>${this.posState.selectedItems.map((item, index) => {
                const service = store.getServices().find(candidate => candidate.id === item.service_id);
                if (!service) return '';
                const lineTotal = Math.round(Number(item.qty) * service.price * 100) / 100;
                return `<div class="pos-cart-row"><span>${service.name} · ${item.qty} ${service.unit} × Rp ${service.price.toLocaleString('id-ID')}</span><strong>Rp ${lineTotal.toLocaleString('id-ID')}</strong><button type="button" class="btn-remove-pos-item" data-cart-index="${index}" aria-label="Hapus ${service.name} dari nota">Hapus</button></div>`;
              }).join('')}</div>`
            : '<p class="form-hint">Belum ada layanan di nota. Tambahkan minimal satu layanan.</p>';
        }
        updatePosTotal();
      };

      cartContainer?.addEventListener('click', (event) => {
        const button = event.target.closest('.btn-remove-pos-item');
        if (!button) return;
        this.posState.selectedItems.splice(Number(button.dataset.cartIndex), 1);
        renderCart();
      });

      document.getElementById('btn-add-service-to-cart')?.addEventListener('click', () => {
        if (!currentService) {
          showAppError('Pilih layanan aktif terlebih dahulu.');
          return;
        }
        const qty = Number(qtyInput.value);
        const fractional = ['kg', 'm2'].includes(currentService.unit);
        const validQty = isValidServiceQuantity(currentService.unit, qty);
        if (!validQty) {
          showAppError(fractional
            ? 'Jumlah layanan kg atau m2 minimal 0,5 dan harus kelipatan 0,5.'
            : 'Jumlah layanan pcs atau pair minimal 1 dan harus bilangan bulat.');
          qtyInput.focus();
          return;
        }
        const existing = this.posState.selectedItems.find(item => item.service_id === currentService.id);
        if (!existing && this.posState.selectedItems.length >= 20) {
          showAppError('Satu nota maksimal berisi 20 layanan.');
          return;
        }
        if (existing) existing.qty = Number((existing.qty + qty).toFixed(2));
        else this.posState.selectedItems.push({ service_id: currentService.id, qty });
        renderCart();
      });

      if (qtyInput) qtyInput.addEventListener('input', updatePosTotal);
      if (expressChk) expressChk.addEventListener('change', updatePosTotal);
      if (discountInput) discountInput.addEventListener('input', updatePosTotal);
      if (paidInput) paidInput.addEventListener('input', () => { paymentAmountEdited = true; });
      configureQuantityInput();
      renderCart();

      // Submit POS Transaction
      posForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const submitButton = posForm.querySelector('button[type="submit"]');
        if (submitButton?.disabled) return;
        if (!currentService) {
          showAppError('Tambahkan layanan aktif di katalog sebelum membuat nota.');
          return;
        }
        if (!this.posState.selectedItems.length) {
          showAppError('Tambahkan minimal satu layanan ke nota.');
          return;
        }

        let custId = custSelect.value;
        let customerName = '';
        let customerPhone = '';
        if (custId === 'new') {
          const name = document.getElementById('pos-new-name').value.trim();
          const phone = document.getElementById('pos-new-phone').value.trim();
          if (!name || !phone) {
            showAppError('Harap isi Nama dan Nomor WhatsApp pelanggan baru.');
            return;
          }
          customerName = name;
          customerPhone = phone;
          custId = '';
        } else if (!custId) {
          showAppError('Pilih pelanggan terlebih dahulu.');
          return;
        }

        const items = this.posState.selectedItems.map(item => ({
          service_id: item.service_id,
          qty: Number(item.qty),
        }));
        const invalidItem = items.find(item => {
          const service = store.getServices().find(candidate => candidate.id === item.service_id);
          return !service || !isValidServiceQuantity(service.unit, item.qty);
        });
        if (invalidItem) {
          showAppError('Periksa kembali jumlah tiap layanan di nota.');
          return;
        }
        const { subtotal, expressSurcharge } = getCartTotals();
        const grossTotal = subtotal + expressSurcharge;
        const disc = Number(discountInput.value);
        const paid = Number(paidInput.value);
        if (!Number.isFinite(disc) || disc < 0 || disc > grossTotal) {
          showAppError('Diskon harus bernilai nol atau lebih dan tidak boleh melebihi total layanan.');
          discountInput.focus();
          return;
        }
        const total = Math.max(0, grossTotal - disc);
        if (!Number.isFinite(paid) || paid < 0 || paid > total) {
          showAppError('Nominal dibayar harus nol atau lebih dan tidak boleh melebihi total nota.');
          paidInput.focus();
          return;
        }

        const isExp = expressChk.checked;
        const notes = document.getElementById('pos-notes-input').value.trim();
        const photoFile = photoInput?.files?.[0] || null;
        if (photoFile && (!['image/jpeg', 'image/png', 'image/webp'].includes(photoFile.type) || photoFile.size > 5 * 1024 * 1024)) {
          showAppError('Foto harus berformat JPEG, PNG, atau WebP dan maksimal 5 MB.');
          return;
        }

        const originalLabel = submitButton?.textContent;
        const requestId = this.posState.requestId || createOrderRequestId();
        this.posState.requestId = requestId;
        if (submitButton) {
          submitButton.disabled = true;
          submitButton.textContent = 'Menyimpan nota…';
        }
        try {
          const createdOrder = await store.createOrder({
            requestId,
            customerId: custId,
            customerName,
            customerPhone,
            items,
            isExpress: isExp,
            discount: disc,
            paymentMethod: selectedMethod,
            paidAmount: paid,
            notes
          });
          this.posState.requestId = null;
          if (photoFile && createdOrder?.id) {
            try {
              await store.uploadOrderPhoto(createdOrder.id, photoFile, notes);
            } catch (photoError) {
              window.klinApp?.showToast('Nota tersimpan, foto gagal diunggah', photoError?.message || 'Coba unggah foto dari detail pesanan.', 'warning');
            }
          }
          this.posState.selectedItems = [];
          this.currentView = 'orders';
          this.render();
          if (createdOrder?.wasDeduplicated) {
            window.klinApp?.showToast('Nota sudah tersimpan', 'Transaksi sebelumnya ditemukan. Nota ganda tidak dibuat.', 'info');
          }
          if (createdOrder) this.openThermalReceiptModal(createdOrder.id);
        } catch (error) {
          if (/Permintaan ini sudah dipakai untuk transaksi lain/i.test(error?.message || '')) {
            this.posState.requestId = null;
          }
          showAppError(error, 'Transaksi gagal disimpan');
        } finally {
          if (submitButton?.isConnected) {
            submitButton.disabled = false;
            submitButton.textContent = originalLabel;
          }
        }
      });
    }
  }

  openThermalReceiptModal(orderId) {
    const order = store.getOrderById(orderId);
    if (!order) return;
    const cust = store.getCustomerById(order.customer_id);

    const modal = document.getElementById('thermal-receipt-modal');
    const container = document.getElementById('thermal-receipt-modal-body');
    if (!modal || !container) return;
    const title = document.getElementById('receipt-title');
    if (title) title.textContent = 'Nota Pesanan';
    const footer = modal.querySelector('.modal-footer');
    if (footer) {
      const printActions = document.documentElement.classList.contains('native-app') ? '' : `
        <button type="button" class="btn-primary" data-receipt-action="pdf" data-order-id="${escapeHtml(order.id)}">Simpan PDF</button>
        <button type="button" class="btn-secondary" data-receipt-action="thermal" data-order-id="${escapeHtml(order.id)}">Cetak Thermal (58mm)</button>
      `;
      footer.classList.add('receipt-modal-footer');
      footer.innerHTML = `
        <button type="button" class="btn-secondary" data-close-modal="true">Tutup</button>
        <button type="button" class="btn-success" data-receipt-action="whatsapp" data-order-id="${escapeHtml(order.id)}">Kirim WhatsApp</button>
        ${printActions}
      `;
    }
    container.innerHTML = `
      <div class="thermal-receipt">
        <div class="center bold" style="font-size: 13px;">KLINLAUNDRY EXPRESS POS</div>
        <div class="center" style="font-size: 10px;">Nota Pesanan KlinLaundry</div>
        <div class="center" style="font-size: 10px;">Kasir: ${store.getCurrentUser()?.full_name || 'Staf'}</div>
        <div class="double-divider"></div>
        <div class="item-row"><span>NOTA:</span><span class="bold">${order.receipt_no}</span></div>
        <div class="item-row"><span>KODE:</span><span class="bold">${order.tracking_code}</span></div>
        <div class="item-row"><span>TGL:</span><span>${new Date(order.created_at).toLocaleString('id-ID')}</span></div>
        <div class="item-row"><span>PELANGGAN:</span><span>${cust?.full_name || 'Walk-in'}</span></div>
        <div class="divider"></div>
        ${order.items.map(it => `
          <div class="item-row">
            <span>${it.service_name} (${it.qty} ${it.unit})</span>
            <span>Rp ${it.subtotal.toLocaleString('id-ID')}</span>
          </div>
        `).join('')}
        ${order.is_express ? `<div class="item-row bold"><span>Biaya Kilat Express:</span><span>Rp ${Number(order.express_surcharge || 0).toLocaleString('id-ID')}</span></div>` : ''}
        <div class="divider"></div>
        <div class="item-row bold"><span>TOTAL:</span><span>Rp ${order.total.toLocaleString('id-ID')}</span></div>
        <div class="item-row"><span>DIBAYAR:</span><span>Rp ${order.paid_amount.toLocaleString('id-ID')} (${order.payment_method.toUpperCase()})</span></div>
        <div class="item-row"><span>SISA:</span><span>Rp ${Math.max(0, order.total - order.paid_amount).toLocaleString('id-ID')}</span></div>
        <div class="double-divider"></div>
        <div class="center" style="font-size: 10px;">Simpan nota ini untuk pengambilan.</div>
        <div class="center" style="font-size: 10px;">Lacak langsung di web dengan kode: <strong>${order.tracking_code}</strong></div>
      </div>
    `;

    modal.classList.add('open');
  }

  openReceiptPrintWindow(orderId, paper = 'a4') {
    const order = store.getOrderById(orderId);
    if (!order) return;

    const settings = store.getBusinessSettings() || {};
    const customer = store.getCustomerById(order.customer_id);
    const plainText = (value) => {
      const textarea = document.createElement('textarea');
      textarea.innerHTML = String(value ?? '');
      return textarea.value;
    };
    const safeText = value => escapeHtml(plainText(value));
    const money = value => `Rp ${Number(value || 0).toLocaleString('id-ID')}`;
    const date = new Date(order.created_at).toLocaleString('id-ID', { dateStyle: 'long', timeStyle: 'short' });
    const itemRows = (order.items || []).map(item => `
      <tr>
        <td>${safeText(item.service_name)}<small>${Number(item.qty).toLocaleString('id-ID')} ${safeText(item.unit)} × ${money(item.unit_price)}</small></td>
        <td class="amount">${money(item.subtotal)}</td>
      </tr>
    `).join('');
    const summaryRows = `
      <tr><td>Subtotal</td><td class="amount">${money(order.subtotal)}</td></tr>
      ${order.is_express ? `<tr><td>Biaya Express</td><td class="amount">${money(order.express_surcharge)}</td></tr>` : ''}
      ${Number(order.discount) > 0 ? `<tr><td>Diskon</td><td class="amount">− ${money(order.discount)}</td></tr>` : ''}
      <tr class="grand-total"><td>Total</td><td class="amount">${money(order.total)}</td></tr>
      <tr><td>Dibayar (${safeText(order.payment_method.toUpperCase())})</td><td class="amount">${money(order.paid_amount)}</td></tr>
      <tr class="balance"><td>Sisa pembayaran</td><td class="amount">${money(Math.max(0, order.total - order.paid_amount))}</td></tr>
    `;
    const isThermal = paper === 'thermal';
    const pageRules = isThermal
      ? '@page { size: 58mm auto; margin: 3mm; } body { width: 52mm; font-size: 10px; }'
      : '@page { size: A4; margin: 16mm; } body { max-width: 760px; margin: 0 auto; font-size: 14px; }';
    const html = `<!doctype html>
      <html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
      <title>Nota ${safeText(order.receipt_no)}</title>
      <style>
        ${pageRules}
        * { box-sizing: border-box; }
        body { color: #183b3b; font-family: Arial, sans-serif; line-height: 1.5; }
        header { text-align: center; border-bottom: 2px solid #087f73; padding-bottom: 16px; margin-bottom: 20px; }
        h1 { margin: 0; color: #087f73; font-size: 1.65em; }
        header p, .muted { margin: 3px 0; color: #647575; }
        .receipt-title { margin: 20px 0 10px; font-size: 1.2em; }
        .meta { display: grid; grid-template-columns: 1fr 1fr; gap: 8px 24px; margin-bottom: 20px; }
        .meta div { overflow-wrap: anywhere; }
        table { width: 100%; border-collapse: collapse; }
        th { text-align: left; background: #eef7f5; }
        th, td { padding: 9px 7px; border-bottom: 1px solid #d8e5e2; vertical-align: top; }
        .amount { text-align: right; white-space: nowrap; }
        td small { display: block; color: #647575; }
        .summary { margin-top: 14px; }
        .summary td { border: 0; padding-top: 5px; padding-bottom: 5px; }
        .grand-total { font-size: 1.2em; font-weight: 700; color: #087f73; }
        .balance { font-weight: 700; }
        .notes { padding: 10px; border: 1px solid #d8e5e2; border-radius: 6px; }
        footer { text-align: center; border-top: 1px dashed #9aacab; margin-top: 22px; padding-top: 12px; color: #647575; }
        ${isThermal ? `header { padding-bottom: 8px; margin-bottom: 10px; } h1 { font-size: 1.25em; } .meta { display: block; margin-bottom: 10px; } .meta div { margin: 3px 0; } th, td { padding: 5px 2px; } footer { margin-top: 12px; }` : ''}
        @media print { body { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }
      </style></head><body>
      <header>
        <h1>${escapeHtml(settings.business_name || 'KlinLaundry')}</h1>
        ${settings.address ? `<p>${escapeHtml(settings.address)}</p>` : ''}
        ${settings.phone || settings.whatsapp ? `<p>${escapeHtml(settings.phone || settings.whatsapp)}</p>` : ''}
        <p>Nota transaksi laundry</p>
      </header>
      <h2 class="receipt-title">Nota ${safeText(order.receipt_no)}</h2>
      <section class="meta">
        <div><strong>Tanggal:</strong> ${escapeHtml(date)}</div>
        <div><strong>Pelanggan:</strong> ${safeText(customer?.full_name || 'Walk-in')}</div>
        <div><strong>Kode lacak:</strong> ${safeText(order.tracking_code)}</div>
        <div><strong>Kasir:</strong> ${safeText(store.getCurrentUser()?.full_name || 'Staf')}</div>
      </section>
      <table><thead><tr><th>Layanan</th><th class="amount">Jumlah</th></tr></thead><tbody>${itemRows}</tbody></table>
      <table class="summary"><tbody>${summaryRows}</tbody></table>
      ${order.notes ? `<p class="notes"><strong>Catatan:</strong> ${safeText(order.notes)}</p>` : ''}
      <footer><strong>Terima kasih telah menggunakan layanan kami.</strong><br>Simpan nomor nota dan kode lacak untuk memeriksa status pesanan.</footer>
      </body></html>`;

    const printWindow = window.open('', '_blank');
    if (!printWindow) {
      showAppError('Izinkan pop-up untuk membuka nota, lalu pilih “Simpan sebagai PDF” pada tujuan cetak.', 'Nota siap disimpan');
      return;
    }
    printWindow.document.open();
    printWindow.document.write(html);
    printWindow.document.close();
    printWindow.focus();
    printWindow.setTimeout(() => printWindow.print(), 350);
  }

  shareReceiptOnWhatsApp(orderId) {
    const order = store.getOrderById(orderId);
    if (!order) return;

    const settings = store.getBusinessSettings() || {};
    const customer = store.getCustomerById(order.customer_id);
    const plainText = (value) => {
      const textarea = document.createElement('textarea');
      textarea.innerHTML = String(value ?? '');
      return textarea.value;
    };
    const money = value => `Rp ${Number(value || 0).toLocaleString('id-ID')}`;
    const businessName = plainText(settings.business_name || 'KlinLaundry');
    const lines = [
      `*${businessName}*`,
      '*NOTA PESANAN*',
      `No. nota: ${plainText(order.receipt_no)}`,
      `Tanggal: ${new Date(order.created_at).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' })}`,
      `Pelanggan: ${plainText(customer?.full_name || 'Pelanggan')}`,
      '',
      '*Rincian layanan:*',
      ...(order.items || []).map(item => `• ${plainText(item.service_name)} (${Number(item.qty).toLocaleString('id-ID')} ${plainText(item.unit)}) — ${money(item.subtotal)}`),
      ...(order.is_express ? [`Biaya Express: ${money(order.express_surcharge)}`] : []),
      ...(Number(order.discount) > 0 ? [`Diskon: ${money(order.discount)}`] : []),
      `*Total: ${money(order.total)}*`,
      `Dibayar (${String(order.payment_method || 'cash').toUpperCase()}): ${money(order.paid_amount)}`,
      `Sisa: ${money(Math.max(0, order.total - order.paid_amount))}`,
      '',
      `Kode lacak: *${plainText(order.tracking_code)}*`,
      `Lacak pesanan di ${new URL('./', window.location.href).href} dengan kode di atas.`,
      'Terima kasih.'
    ];
    const message = encodeURIComponent(lines.join('\n'));
    let recipient = String(plainText(customer?.phone || '')).replace(/\D/g, '');
    if (recipient.startsWith('0')) recipient = `62${recipient.slice(1)}`;
    else if (recipient.startsWith('8')) recipient = `62${recipient}`;
    const url = recipient ? `https://wa.me/${recipient}?text=${message}` : `https://wa.me/?text=${message}`;
    if (document.documentElement.classList.contains('native-app')) {
      window.location.assign(url);
    } else {
      window.open(url, '_blank', 'noopener,noreferrer');
    }
  }

  openRollbackModal(orderId) {
    const order = store.getOrderById(orderId);
    if (!order) return;

    const modal = document.getElementById('rollback-reason-modal');
    if (!modal) return;

    const orderNoSpan = document.getElementById('rollback-order-receipt');
    const orderIdInput = document.getElementById('rollback-order-id');
    const reasonInput = document.getElementById('rollback-reason-text');
    const selectTarget = document.getElementById('rollback-target-status');

    if (orderNoSpan) orderNoSpan.innerText = order.receipt_no;
    if (orderIdInput) orderIdInput.value = order.id;
    if (reasonInput) reasonInput.value = '';

    // Populate possible rollback stages
    const allStatuses = ['received', 'weighed', 'washing', 'drying', 'ironing', 'ready'];
    const currentIdx = allStatuses.indexOf(order.status);
    const priorStatuses = allStatuses.slice(0, Math.max(1, currentIdx));

    if (selectTarget) {
      selectTarget.innerHTML = priorStatuses.map(s => `<option value="${s}">Mundur ke: ${s.toUpperCase()}</option>`).join('');
    }

    modal.classList.add('open');
  }
}

function createOrderRequestId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  const bytes = new Uint8Array(16);
  if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(bytes);
  else bytes.forEach((_, index) => { bytes[index] = Math.floor(Math.random() * 256); });
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
