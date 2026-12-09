/**
 * KlinLaundry v2.0 - Owner / Admin Dashboard Portal
 * Daily turnover metrics, interactive SVG revenue chart, cash vs non-cash breakdown,
 * service catalog manager, and status audit trail.
 */

import { store, realtimeBus, showAppError, formatOrderStatus, escapeHtml } from './store.js?v=20261209-realtime';
import { forecastDailyOrders } from './order-forecast.js';

export class OwnerPortal {
  constructor(containerId) {
    this.container = document.getElementById(containerId);
    this.isActive = false;
    this.currentView = 'overview';
    this.aiQuestion = '';
    this.aiAnswer = '';
    this.aiError = '';
    this.aiBusy = false;

    realtimeBus.on('data_refreshed', () => {
      if (this.isActive) this.render();
    });
  }

  render() {
    if (!this.container) return;

    const metrics = store.getRevenueMetrics();
    const services = store.getServices();
    const orders = store.getOrders();
    const orderForecast = forecastDailyOrders(orders);
    const forecastBarMax = orderForecast.available
      ? orderForecast.daily.reduce((maximum, item) => Math.max(maximum, item.count), 0)
      : 0;
    const staffRequests = store.getStaffAccessRequests();
    const staffRequestError = store.hasStaffAccessRequestError();
    const businessSettings = store.getBusinessSettings() || {};
    const websiteLayout = document.documentElement.classList.contains('public-website');
    const currentUser = store.getCurrentUser();

    const paymentTotal = metrics.cashTotal + metrics.nonCashTotal;
    const cashRatio = paymentTotal > 0 ? Math.round((metrics.cashTotal / paymentTotal) * 100) : 0;
    const nonCashRatio = paymentTotal > 0 ? 100 - cashRatio : 0;

    this.container.innerHTML = `
      ${websiteLayout ? `
        <div class="public-site web-owner-site">
          <header class="public-site-header web-owner-header">
            <a class="public-site-brand" href="#owner-page-top" aria-label="KlinLaundry, dashboard pemilik">
              <img src="assets/logo.jpg" alt="">
              <span><strong>KlinLaundry</strong><small>Laundry untuk sehari-hari</small></span>
            </a>
            <nav class="public-site-nav web-owner-nav" aria-label="Navigasi dashboard pemilik">
              ${[
                ['overview', 'Ringkasan'],
                ['staff', 'Akun staf'],
                ['services', 'Layanan'],
                ['business', 'Informasi usaha'],
                ['history', 'Riwayat'],
              ].map(([view, label]) => `<button type="button" class="public-nav-link owner-view-nav ${this.currentView === view ? 'owner-view-active' : ''}" aria-pressed="${this.currentView === view}" data-owner-view="${view}">${label}</button>`).join('')}
            </nav>
            <div class="web-owner-session">
              <span class="web-owner-greeting">Halo, ${escapeHtml(currentUser?.full_name?.split(' ')[0] || 'Pemilik')}</span>
              <button type="button" class="web-owner-logout" id="btn-web-owner-logout">Keluar</button>
            </div>
          </header>
      ` : ''}
      <div class="owner-wrapper owner-sectioned ${websiteLayout ? 'web-owner-wrapper' : ''}">
        <!-- Header -->
        <div class="cashier-dashboard-header" id="owner-page-top">
          <div>
            <h2 style="font-size: 1.15rem; font-weight: 800; color: var(--text-main); display: flex; align-items: center; gap: 8px;">
              <span style="font-size: 1.3rem;">📊</span> ${({ overview: 'Ringkasan Usaha', staff: 'Akun Staf', services: 'Layanan', business: 'Informasi Usaha', history: 'Riwayat Pesanan' }[this.currentView] || 'Dashboard Pemilik Usaha')}
            </h2>
            <p style="font-size: 0.78rem; color: var(--text-muted);">
              ${({ overview: 'Pantau omzet, pesanan, dan pembayaran.', staff: 'Tinjau permintaan akses akun staf.', services: 'Atur layanan dan harga laundry.', business: 'Perbarui kontak dan jam operasional usaha.', history: 'Lihat perubahan status pesanan terbaru.' }[this.currentView] || '')}
            </p>
          </div>
          <div style="display: flex; gap: 8px;">
            ${this.currentView === 'services' ? '<button class="btn-primary" id="btn-add-service-modal">Tambah Layanan</button>' : ''}
            ${this.currentView === 'overview' ? '<button class="btn-secondary" id="btn-export-report">Ekspor Laporan</button>' : ''}
          </div>
        </div>

        ${!websiteLayout ? `
          <nav class="owner-view-tabs" role="tablist" aria-label="Bagian dashboard pemilik">
            ${[
              ['overview', 'Ringkasan'],
              ['staff', 'Akun Staf'],
              ['services', 'Layanan'],
              ['business', 'Informasi Usaha'],
              ['history', 'Riwayat'],
            ].map(([view, label]) => `<button type="button" class="owner-view-tab ${this.currentView === view ? 'active' : ''}" role="tab" aria-selected="${this.currentView === view}" data-owner-view="${view}">${label}</button>`).join('')}
          </nav>
        ` : ''}

        <section class="active-order-card staff-access-requests-card owner-section-panel" id="owner-staff" ${this.currentView !== 'staff' ? 'hidden' : ''}>
          <div class="staff-requests-heading">
            <div>
              <h3>Akun kasir & pemilik</h3>
              <p>Tinjau pendaftaran dan setujui jenis akun sebelum staf dapat masuk.</p>
            </div>
            <span class="staff-request-count">${staffRequestError ? 'Gagal dimuat' : `${staffRequests.length} menunggu`}</span>
          </div>
          ${staffRequests.length ? `
            <div class="staff-request-list">
              ${staffRequests.map(request => {
                const roleLabel = request.requested_role === 'admin' ? 'Pemilik' : 'Kasir';
                const createdAt = request.created_at
                  ? new Date(request.created_at).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' })
                  : 'Baru saja';
                return `
                  <div class="staff-request-row">
                    <div class="staff-request-identity">
                      <strong>${escapeHtml(request.full_name || 'Pengguna Google')}</strong>
                      <span>${escapeHtml(request.email || '')}</span>
                      <small>Meminta akses ${roleLabel} · ${escapeHtml(createdAt)}</small>
                    </div>
                    <div class="staff-request-actions">
                      <button type="button" class="btn-secondary btn-review-staff-access" data-request-id="${escapeHtml(request.request_id)}" data-approve="false">Tolak</button>
                      <button type="button" class="btn-primary btn-review-staff-access" data-request-id="${escapeHtml(request.request_id)}" data-approve="true">Setujui ${roleLabel}</button>
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          ` : `<p class="staff-requests-empty">${staffRequestError ? `Tidak dapat memuat permintaan. Pastikan migrasi 20261019040000 sudah dijalankan. Detail: ${escapeHtml(staffRequestError)}` : 'Belum ada permintaan akun staf yang menunggu.'}</p>`}
        </section>

        <section class="active-order-card owner-business-settings-card owner-section-panel" id="owner-business" ${this.currentView !== 'business' ? 'hidden' : ''}>
          <div style="margin-bottom: 12px;">
            <h3 style="font-size: 1.05rem; font-weight: 800;">Informasi usaha</h3>
            <p style="font-size: 0.78rem; color: var(--text-muted);">Kontak WhatsApp ini dipakai pada tautan bantuan di halaman pelanggan. Gunakan nomor Indonesia, misalnya 081234567890.</p>
          </div>
          <form id="form-business-settings" class="pos-form-container">
            <div class="form-group">
              <label for="business-name-input">Nama usaha</label>
              <input id="business-name-input" name="businessName" maxlength="120" required value="${escapeHtml(businessSettings.business_name || '')}">
            </div>
            <div class="form-group">
              <label for="business-phone-input">Nomor telepon</label>
              <input id="business-phone-input" name="phone" type="tel" maxlength="30" value="${escapeHtml(businessSettings.phone || '')}">
            </div>
            <div class="form-group">
              <label for="business-whatsapp-input">Nomor WhatsApp</label>
              <input id="business-whatsapp-input" name="whatsapp" type="tel" maxlength="30" value="${escapeHtml(businessSettings.whatsapp || '')}">
            </div>
            <div class="form-group">
              <label for="business-address-input">Alamat</label>
              <input id="business-address-input" name="address" maxlength="500" value="${escapeHtml(businessSettings.address || '')}">
            </div>
            <div class="form-group">
              <label for="business-hours-input">Jam operasional</label>
              <input id="business-hours-input" name="openHours" maxlength="120" value="${escapeHtml(businessSettings.open_hours || '')}">
            </div>
            <button type="submit" class="btn-primary" id="btn-save-business-settings">Simpan informasi usaha</button>
          </form>
        </section>

        <div class="main-viewport owner-dashboard-content owner-section-panel" id="owner-dashboard" style="padding-top: 4px;" ${['staff', 'business'].includes(this.currentView) ? 'hidden' : ''}>
          <!-- KPI Summary Cards -->
          <div class="stats-cards-grid" data-owner-panel="overview" ${this.currentView !== 'overview' ? 'hidden' : ''}>
            <div class="stat-card">
              <div class="stat-card-title">Pembayaran Masuk Hari Ini</div>
              <div class="stat-card-val" style="color: var(--primary);">
                Rp ${metrics.todayRevenue.toLocaleString('id-ID')}
              </div>
              <div class="stat-card-trend">
                <span>Pembayaran tercatat di Supabase</span>
              </div>
            </div>

            <div class="stat-card">
              <div class="stat-card-title">Pesanan Hari Ini</div>
              <div class="stat-card-val">
                ${metrics.totalOrdersToday} Nota
              </div>
              <div style="font-size: 0.72rem; color: var(--text-muted);">
                Tidak termasuk pesanan yang dibatalkan
              </div>
            </div>

            <div class="stat-card">
              <div class="stat-card-title">Cucian Dalam Proses</div>
              <div class="stat-card-val" style="color: #d97706;">
                ${metrics.inProgressCount} Cucian
              </div>
              <div style="font-size: 0.72rem; color: var(--text-muted);">
                Antrean, dicuci, dikeringkan, disetrika
              </div>
            </div>

            <div class="stat-card">
              <div class="stat-card-title">Siap Diambil</div>
              <div class="stat-card-val" style="color: var(--success);">
                ${metrics.readyCount} Selesai
              </div>
              <div style="font-size: 0.72rem; color: var(--success); font-weight: 600;">
                Menunggu pelanggan
              </div>
            </div>
          </div>

          <!-- Revenue Trend Chart (SVG) -->
          <div class="chart-container-card" data-owner-panel="overview" ${this.currentView !== 'overview' ? 'hidden' : ''}>
            <div class="chart-header">
              <div>
                <h3>Grafik Tren Pendapatan 7 Hari Terakhir</h3>
                <p style="font-size: 0.78rem; color: var(--text-muted);">Nilai nota berdasarkan tanggal pesanan</p>
              </div>
              <div style="font-weight: 800; font-size: 0.95rem; color: var(--primary);">
                Minggu Berjalan
              </div>
            </div>

            <div class="svg-chart-box">
              ${this.renderSvgChart(metrics.days, metrics.revenueTrend)}
            </div>
          </div>

          <!-- Cash vs Non-Cash Recap -->
          <div class="cash-recap-box" data-owner-panel="overview" ${this.currentView !== 'overview' ? 'hidden' : ''}>
            <div style="display: flex; justify-content: space-between; align-items: center;">
              <span style="font-weight: 800; font-size: 0.88rem;">Rekap Kas & Pembayaran</span>
              <span style="font-size: 0.8rem; font-weight: 700; color: var(--primary);">
                Total: Rp ${(metrics.cashTotal + metrics.nonCashTotal).toLocaleString('id-ID')}
              </span>
            </div>
            <div class="cash-recap-bar-track">
              <div class="cash-fill" style="width: ${cashRatio}%;"></div>
              <div class="non-cash-fill" style="width: ${nonCashRatio}%;"></div>
            </div>
            <div class="cash-recap-legend">
              <div>
                <span style="display:inline-block; width:10px; height:10px; background:var(--primary); border-radius:2px; margin-right:4px;"></span>
                Tunai: <strong>Rp ${metrics.cashTotal.toLocaleString('id-ID')} (${cashRatio}%)</strong>
              </div>
              <div>
                <span style="display:inline-block; width:10px; height:10px; background:var(--brand-teal); border-radius:2px; margin-right:4px;"></span>
                Non-Tunai (QRIS/Transfer): <strong>Rp ${metrics.nonCashTotal.toLocaleString('id-ID')} (${nonCashRatio}%)</strong>
              </div>
            </div>
          </div>

          <section class="ml-forecast-card" data-owner-panel="overview" aria-labelledby="ml-forecast-title" ${this.currentView !== 'overview' ? 'hidden' : ''}>
            <div class="ml-forecast-heading">
              <div>
                <span class="ml-forecast-eyebrow">MACHINE LEARNING · REGRESI RIDGE</span>
                <h3 id="ml-forecast-title">Prediksi Pesanan 7 Hari</h3>
                <p>Regresi ridge belajar dari jumlah pesanan harian selama 56 hari terakhir.</p>
              </div>
              ${orderForecast.available ? `
                <div class="ml-forecast-total">
                  <span>Perkiraan total</span>
                  <strong>${orderForecast.total} pesanan</strong>
                </div>
              ` : ''}
            </div>
            ${orderForecast.available ? `
              <div class="ml-forecast-list">
                ${orderForecast.daily.map(day => {
                  const width = forecastBarMax ? Math.round((day.count / forecastBarMax) * 100) : 0;
                  return `
                    <div class="ml-forecast-row">
                      <span class="ml-forecast-day">${day.label}</span>
                      <span class="ml-forecast-track" aria-hidden="true"><span style="width: ${width}%;"></span></span>
                      <strong class="ml-forecast-count">${day.count}</strong>
                    </div>
                  `;
                }).join('')}
              </div>
              <div class="ml-forecast-footnote">
                Model dilatih dari ${orderForecast.orderCount} pesanan aktif pada ${orderForecast.activeDays} hari. MAE data latih: ${orderForecast.mae.toFixed(1)} pesanan/hari; hasil ini perkiraan, bukan jaminan.
              </div>
            ` : `
              <div class="ml-forecast-empty">
                <strong>Riwayat belum cukup untuk melatih model.</strong>
                <span>${orderForecast.reason} Pesanan yang dibatalkan tidak dihitung.</span>
                <small>Data pesanan diproses di perangkat ini; informasi pelanggan tidak digunakan.</small>
              </div>
            `}
          </section>

          <section class="owner-ai-card" data-owner-panel="overview" aria-labelledby="owner-ai-title" ${this.currentView !== 'overview' ? 'hidden' : ''}>
            <div class="owner-ai-heading">
              <div>
                <span class="owner-ai-eyebrow">ASISTEN AI</span>
                <h3 id="owner-ai-title">Tanya tentang usaha laundry</h3>
                <p>Tanyakan ide promosi atau cara membaca ringkasan operasional usaha.</p>
              </div>
            </div>
            <form id="form-owner-ai" class="owner-ai-form">
              <label for="owner-ai-question">Pertanyaan</label>
              <textarea id="owner-ai-question" name="question" rows="3" maxlength="1000" required placeholder="Contoh: Apa yang bisa saya lakukan untuk meningkatkan pesanan minggu ini?" ${this.aiBusy ? 'disabled' : ''}>${escapeHtml(this.aiQuestion)}</textarea>
              <div class="owner-ai-form-footer">
                <small>Angka ringkasan dashboard dan pertanyaan dikirim ke OpenAI. Jangan masukkan nama, nomor HP, alamat, atau catatan pelanggan.</small>
                <button class="btn-primary" type="submit" ${this.aiBusy ? 'disabled' : ''}>${this.aiBusy ? 'Menyiapkan jawaban…' : 'Tanya Asisten AI'}</button>
              </div>
            </form>
            ${this.aiBusy ? '<p class="owner-ai-status" role="status">Asisten sedang menyiapkan jawaban…</p>' : ''}
            ${this.aiError ? `<div class="owner-ai-error" role="alert">${escapeHtml(this.aiError)}</div>` : ''}
            ${this.aiAnswer ? `<div class="owner-ai-answer" aria-live="polite"><strong>Jawaban Asisten</strong><p>${escapeHtml(this.aiAnswer)}</p></div>` : ''}
          </section>

          <!-- Service Catalog Management Table -->
          <div class="active-order-card owner-service-catalog" id="owner-services" data-owner-panel="services" ${this.currentView !== 'services' ? 'hidden' : ''}>
            <div style="display: flex; justify-content: space-between; align-items: center;">
              <div>
                <h3 style="font-size: 1.05rem; font-weight: 800;">Kelola Katalog Layanan & Harga</h3>
                <p style="font-size: 0.78rem; color: var(--text-muted);">
                  Perubahan harga langsung diterapkan pada pesanan baru tanpa mengubah riwayat lama.
                </p>
              </div>
            </div>

            <div style="overflow-x: auto;">
              <table style="width: 100%; border-collapse: collapse; font-size: 0.84rem; text-align: left;">
                <thead>
                  <tr style="border-bottom: 2px solid var(--border); color: var(--text-muted);">
                    <th style="padding: 10px 8px;">Nama Layanan</th>
                    <th style="padding: 10px 8px;">Satuan</th>
                    <th style="padding: 10px 8px;">Tarif (Rp)</th>
                    <th style="padding: 10px 8px;">Durasi Est.</th>
                    <th style="padding: 10px 8px;">Status</th>
                    <th style="padding: 10px 8px; text-align: right;">Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  ${services.length ? services.map(s => `
                    <tr style="border-bottom: 1px solid var(--border);">
                      <td style="padding: 12px 8px; font-weight: 700;">${s.name}</td>
                      <td style="padding: 12px 8px; text-transform: uppercase;">${s.unit}</td>
                      <td style="padding: 12px 8px; font-weight: 800; color: var(--primary);">
                        Rp ${s.price.toLocaleString('id-ID')}
                      </td>
                      <td style="padding: 12px 8px;">${s.est_hours} Jam</td>
                      <td style="padding: 12px 8px;">
                        <span style="padding: 3px 8px; border-radius: 99px; font-size: 0.72rem; font-weight: 700; background: ${s.is_active ? 'var(--success-light)' : '#f1f5f9'}; color: ${s.is_active ? 'var(--success)' : '#64748b'};">
                          ${s.is_active ? 'AKTIF' : 'NONAKTIF'}
                        </span>
                      </td>
                      <td style="padding: 12px 8px; text-align: right;">
                        <button class="btn-outline btn-edit-service" data-service-id="${s.id}" style="min-height: 28px; padding: 2px 10px; font-size: 0.72rem; margin-right: 4px;">
                          Edit
                        </button>
                        <button class="btn-outline btn-toggle-service" data-service-id="${s.id}" style="min-height: 28px; padding: 2px 10px; font-size: 0.72rem;">
                          ${s.is_active ? 'Nonaktifkan' : 'Aktifkan'}
                        </button>
                      </td>
                    </tr>
                  `).join('') : '<tr><td colspan="6" style="padding:16px;text-align:center;color:var(--text-muted);">Belum ada layanan. Gunakan tombol Tambah Layanan untuk membuat layanan pertama.</td></tr>'}
                </tbody>
              </table>
            </div>
          </div>

          <!-- Recent Audit Trail Snippet -->
          <div class="active-order-card owner-audit-trail" id="owner-history" data-owner-panel="history" ${this.currentView !== 'history' ? 'hidden' : ''}>
            <h4 style="font-size: 0.95rem; font-weight: 800; margin-bottom: 6px;">
              🔍 Jejak Audit Perubahan Status Terakhir (Supabase RLS Protected)
            </h4>
            <div style="display: flex; flex-direction: column; gap: 8px;">
              ${orders.slice(0, 4).map(o => {
                const latestHistory = o.history[o.history.length - 1];
                return `
                  <div style="font-size: 0.78rem; padding: 8px 12px; background: var(--bg-card-subtle); border-radius: var(--radius-sm); display: flex; justify-content: space-between; align-items: center;">
                    <div>
                      <strong>${o.receipt_no}</strong> → <span style="font-weight:700;">${formatOrderStatus(o.status)}</span>: ${latestHistory?.note || '-'}
                    </div>
                    <div style="color: var(--text-muted); font-size: 0.72rem;">
                      ${new Date(latestHistory?.at || o.created_at).toLocaleTimeString('id-ID')} WIB
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          </div>
        </div>
      </div>
      ${websiteLayout ? `
        <footer class="public-site-footer web-owner-footer">
          <a class="public-site-brand" href="#owner-page-top"><img src="assets/logo.jpg" alt=""><span><strong>KlinLaundry</strong><small>Laundry untuk sehari-hari</small></span></a>
          <p>Kelola layanan dan pantau operasional laundry Anda.</p>
          <span>© ${new Date().getFullYear()} KlinLaundry</span>
        </footer>
      </div>` : ''}
    `;

    this.attachEventListeners();
  }

  renderSvgChart(labels, values) {
    const maxVal = Math.max(...values, 600000);
    const chartHeight = 150;
    const chartWidth = 500;
    const barWidth = 40;
    const gap = (chartWidth - barWidth * values.length) / (values.length + 1);

    const bars = values.map((val, idx) => {
      const h = Math.round((val / maxVal) * chartHeight);
      const x = gap + idx * (barWidth + gap);
      const y = chartHeight - h;
      const isToday = idx === values.length - 1;

      return `
        <g>
          <rect class="chart-bar" x="${x}" y="${y}" width="${barWidth}" height="${h}" rx="6" fill="${isToday ? 'var(--primary)' : 'rgba(2, 132, 199, 0.45)'}">
            <title>${labels[idx]}: Rp ${val.toLocaleString('id-ID')}</title>
          </rect>
          <text x="${x + barWidth / 2}" y="${chartHeight + 18}" text-anchor="middle" font-size="11" font-weight="600" fill="var(--text-muted)">
            ${labels[idx]}
          </text>
          <text x="${x + barWidth / 2}" y="${Math.max(14, y - 6)}" text-anchor="middle" font-size="9.5" font-weight="700" fill="var(--text-main)">
            ${Math.round(val / 1000)}k
          </text>
        </g>
      `;
    }).join('');

    return `
      <svg viewBox="0 0 ${chartWidth} ${chartHeight + 30}" style="width: 100%; height: 100%;">
        <!-- Background grid lines -->
        <line x1="0" y1="0" x2="${chartWidth}" y2="0" stroke="var(--border)" stroke-dasharray="3,3"/>
        <line x1="0" y1="${chartHeight / 2}" x2="${chartWidth}" y2="${chartHeight / 2}" stroke="var(--border)" stroke-dasharray="3,3"/>
        <line x1="0" y1="${chartHeight}" x2="${chartWidth}" y2="${chartHeight}" stroke="var(--border)"/>
        ${bars}
      </svg>
    `;
  }

  attachEventListeners() {
    document.getElementById('btn-web-owner-logout')?.addEventListener('click', () => window.klinApp?.logout());

    this.container.querySelectorAll('[data-owner-view]').forEach(button => {
      button.addEventListener('click', () => {
        const view = button.dataset.ownerView;
        if (!['overview', 'staff', 'services', 'business', 'history'].includes(view)) return;
        this.currentView = view;
        this.render();
        this.container.querySelector(`[data-owner-view="${view}"]`)?.focus({ preventScroll: true });
      });
    });

    const businessSettingsForm = document.getElementById('form-business-settings');
    businessSettingsForm?.addEventListener('submit', async (event) => {
      event.preventDefault();
      const button = businessSettingsForm.querySelector('button[type="submit"]');
      if (button) {
        button.disabled = true;
        button.textContent = 'Menyimpan…';
      }
      try {
        await store.saveBusinessSettings(Object.fromEntries(new FormData(businessSettingsForm)));
        window.klinApp?.showToast('Informasi usaha disimpan', 'Kontak dan jam operasional berhasil diperbarui.', 'success');
      } catch (error) {
        showAppError(error, 'Informasi usaha gagal disimpan');
      } finally {
        if (button?.isConnected) {
          button.disabled = false;
          button.textContent = 'Simpan informasi usaha';
        }
      }
    });

    this.container.querySelectorAll('.btn-review-staff-access').forEach(button => {
      button.addEventListener('click', async () => {
        const approved = button.dataset.approve === 'true';
        button.disabled = true;
        try {
          await store.reviewStaffAccessRequest(button.dataset.requestId, approved);
        } catch (error) {
          showAppError(error, 'Permintaan akun gagal diproses');
        } finally {
          if (button.isConnected) button.disabled = false;
        }
      });
    });

    // Add Service Modal trigger
    const addSvcBtn = document.getElementById('btn-add-service-modal');
    if (addSvcBtn) {
      addSvcBtn.addEventListener('click', () => {
        const form = document.getElementById('add-service-form');
        form?.reset();
        document.getElementById('svc-id-input').value = '';
        document.getElementById('add-service-title').textContent = 'Tambah Layanan Baru';
        const saveButton = form?.querySelector('button[type="submit"]');
        if (saveButton) saveButton.textContent = 'Simpan Layanan';
        const modal = document.getElementById('add-service-modal');
        if (modal) modal.classList.add('open');
      });
    }

    this.container.querySelectorAll('.btn-edit-service').forEach(btn => {
      btn.addEventListener('click', () => {
        const service = store.getServices().find(item => item.id === btn.getAttribute('data-service-id'));
        if (!service) return;
        const form = document.getElementById('add-service-form');
        document.getElementById('svc-id-input').value = service.id;
        document.getElementById('svc-name-input').value = service.name;
        document.getElementById('svc-unit-select').value = service.unit;
        document.getElementById('svc-price-input').value = service.price;
        document.getElementById('svc-hours-input').value = service.est_hours;
        document.getElementById('svc-express-input').value = service.express_surcharge_pct;
        document.getElementById('svc-desc-input').value = service.description;
        document.getElementById('add-service-title').textContent = `Edit Layanan: ${service.name}`;
        const saveButton = form?.querySelector('button[type="submit"]');
        if (saveButton) saveButton.textContent = 'Simpan Perubahan';
        document.getElementById('add-service-modal')?.classList.add('open');
      });
    });

    // Toggle service active
    this.container.querySelectorAll('.btn-toggle-service').forEach(btn => {
      btn.addEventListener('click', async () => {
        const svcId = btn.getAttribute('data-service-id');
        btn.disabled = true;
        try {
          await store.toggleService(svcId);
        } catch (error) {
          showAppError(error, 'Layanan gagal diperbarui');
        } finally {
          if (btn.isConnected) btn.disabled = false;
        }
      });
    });

    const aiForm = this.container.querySelector('#form-owner-ai');
    aiForm?.addEventListener('submit', async event => {
      event.preventDefault();
      if (this.aiBusy) return;
      const question = String(new FormData(aiForm).get('question') || '').trim();
      if (!question) return;

      const metrics = store.getRevenueMetrics();
      const forecast = forecastDailyOrders(store.getOrders());
      const context = {
        todayRevenue: metrics.todayRevenue,
        ordersToday: metrics.totalOrdersToday,
        inProgressCount: metrics.inProgressCount,
        readyCount: metrics.readyCount,
        cashTotal: metrics.cashTotal,
        nonCashTotal: metrics.nonCashTotal,
        ordersLast7Days: metrics.orderCountsByDay,
        revenueLast7Days: metrics.revenueTrend,
        forecastNext7Days: forecast.available
          ? forecast.daily.map(day => ({ day: day.label, orders: day.count }))
          : null,
      };

      this.aiQuestion = question;
      this.aiAnswer = '';
      this.aiError = '';
      this.aiBusy = true;
      this.render();

      try {
        const result = await store.askLaundryAssistant(question, context);
        this.aiAnswer = String(result?.answer || '').trim();
        if (!this.aiAnswer) this.aiError = 'Jawaban AI kosong. Coba ajukan pertanyaan yang lebih spesifik.';
      } catch (error) {
        this.aiError = error?.message || 'Asisten AI belum dapat menjawab. Periksa konfigurasi Supabase lalu coba lagi.';
      } finally {
        this.aiBusy = false;
        this.render();
      }
    });

    // Export report
    const exportBtn = document.getElementById('btn-export-report');
    if (exportBtn) {
      exportBtn.addEventListener('click', () => {
        const metrics = store.getRevenueMetrics();
        const rows = [
          ['Tanggal', 'Hari', 'Jumlah Nota', 'Nilai Nota (Rp)', 'Pembayaran Tunai (Rp)', 'Pembayaran Non-tunai (Rp)'],
          ...metrics.dates.map((date, index) => [
            date,
            metrics.days[index],
            metrics.orderCountsByDay[index],
            metrics.revenueTrend[index],
            metrics.cashByDay[index],
            metrics.nonCashByDay[index],
          ]),
        ];
        const csv = rows
          .map(row => row.map(value => `"${String(value ?? '').replace(/"/g, '""')}"`).join(','))
          .join('\r\n');
        const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `klinlaundry-laporan-${metrics.dates.at(-1) || 'terbaru'}.csv`;
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      });
    }
  }
}
