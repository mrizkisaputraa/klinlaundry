/**
 * KlinLaundry v2.0 - Login & Authentication Portal
 * Supabase Auth flows: Google/email-password for customers and email/password for staff.
 */

import { store, showAppError } from './store.js';

export class LoginPortal {
  constructor(containerId, onLoginSuccess) {
    this.container = document.getElementById(containerId);
    this.onLoginSuccess = onLoginSuccess;
    this.activeTab = 'customer'; // 'customer' | 'staff'
    this.customerMode = 'login'; // 'login' | 'signup'
    this.customerRecoveryMode = false;
    this.staffMode = 'login'; // 'login' | 'signup'
    this.staffRecoveryMode = false;
  }

  render() {
    if (!this.container) return;

    this.container.innerHTML = `
      <div class="login-wrapper ${this.activeTab === 'customer' ? 'login-wrapper-customer' : ''}">
        <div class="login-card ${this.activeTab === 'customer' ? 'login-card-customer' : ''}">
          <!-- Brand Header -->
          <div class="login-header">
            <img src="assets/logo.jpg" alt="Logo KlinLaundry" class="login-logo-img">
            <h2>Masuk ke KlinLaundry</h2>
            <p>Aplikasi laundry untuk pelanggan, kasir, dan pemilik usaha</p>
          </div>

          <!-- Tab Selector: Pelanggan vs Staf -->
          <div class="login-tab-switcher">
            <button type="button" class="login-tab-btn ${this.activeTab === 'customer' ? 'active' : ''}" id="tab-login-customer">
              📱 Pelanggan
            </button>
            <button type="button" class="login-tab-btn ${this.activeTab === 'staff' ? 'active' : ''}" id="tab-login-staff">
              🔐 Kasir & Pemilik
            </button>
          </div>

          <!-- Main Form Area -->
          <div class="login-body">
            ${this.activeTab === 'customer' ? this.renderCustomerLoginForm() : this.renderStaffLoginForm()}
          </div>
        </div>
      </div>
    `;

    this.attachEventListeners();
  }

  renderCustomerLoginForm() {
    if (this.customerRecoveryMode) {
      return `
        <div class="login-form-inner customer-google-login">
          <div class="customer-auth-heading">
            <span class="customer-auth-eyebrow">PEMULIHAN AKUN</span>
            <h3>Lupa kata sandi?</h3>
            <p class="customer-google-help">Masukkan email akun pelanggan. Kami akan mengirim tautan untuk membuat kata sandi baru.</p>
          </div>
          <form id="form-customer-recovery" class="customer-password-form">
            <div class="form-group">
              <label for="customer-recovery-email">Email:</label>
              <input type="email" id="customer-recovery-email" name="email" autocomplete="email" required placeholder="nama@email.com">
            </div>
            <button type="submit" class="btn-primary customer-password-submit">Kirim tautan pemulihan</button>
          </form>
          <button type="button" class="customer-mode-toggle" id="btn-customer-recovery-back">Kembali ke masuk</button>
        </div>
      `;
    }
    return `
      <div class="login-form-inner customer-google-login">
        <div class="customer-auth-heading">
          <span class="customer-auth-eyebrow">AKUN PELANGGAN</span>
          <h3>${this.customerMode === 'signup' ? 'Mulai dengan akun baru' : 'Senang bertemu kembali'}</h3>
          <p class="customer-google-help">Lihat pesanan, pantau status cucian, dan simpan riwayat layanan Anda.</p>
        </div>
        <button type="button" id="btn-login-google" class="btn-google-login">
          <svg class="google-mark" viewBox="0 0 48 48" aria-hidden="true">
            <path fill="#4285F4" d="M43.6 24.5c0-1.4-.1-2.8-.4-4.1H24v7.8h11a9.4 9.4 0 0 1-4.1 6.2v5.1h6.6c3.9-3.6 6.1-8.8 6.1-15z"/>
            <path fill="#34A853" d="M24 44c5.5 0 10.1-1.8 13.5-4.8l-6.6-5.1c-1.8 1.2-4.1 2-6.9 2-5.3 0-9.8-3.6-11.4-8.4H5.8v5.2A20 20 0 0 0 24 44z"/>
            <path fill="#FBBC05" d="M12.6 27.7a12 12 0 0 1 0-7.4v-5.2H5.8a20 20 0 0 0 0 17.8l6.8-5.2z"/>
            <path fill="#EA4335" d="M24 11.9c3 0 5.7 1 7.8 3.1l5.8-5.8C34.1 5.9 29.5 4 24 4A20 20 0 0 0 5.8 15.1l6.8 5.2c1.6-4.8 6.1-8.4 11.4-8.4z"/>
          </svg>
          <span>${this.customerMode === 'signup' ? 'Daftar dengan Google' : 'Masuk dengan Google'}</span>
        </button>
        <div class="customer-login-divider"><span>atau lanjutkan dengan email</span></div>
        <form id="form-customer-login" class="customer-password-form">
          ${this.customerMode === 'signup' ? `
            <div class="form-group">
              <label for="customer-name-input">Nama lengkap:</label>
              <input type="text" id="customer-name-input" name="fullName" autocomplete="name" maxlength="120" required placeholder="Nama Anda">
            </div>
          ` : ''}
          <div class="form-group">
            <label for="customer-email-input">Email:</label>
            <input type="email" id="customer-email-input" name="email" autocomplete="email" required placeholder="nama@email.com">
          </div>
          <div class="form-group">
            <label for="customer-password-input">Kata sandi:</label>
            <input type="password" id="customer-password-input" name="password" autocomplete="${this.customerMode === 'signup' ? 'new-password' : 'current-password'}" ${this.customerMode === 'signup' ? 'minlength="8"' : ''} required placeholder="${this.customerMode === 'signup' ? 'Minimal 8 karakter' : 'Kata sandi'}">
          </div>
          <button type="submit" class="btn-primary customer-password-submit">
            ${this.customerMode === 'signup' ? 'Buat akun pelanggan' : 'Masuk ke akun pelanggan'}
          </button>
        </form>
        ${this.customerMode === 'login' ? '<button type="button" class="customer-mode-toggle" id="btn-customer-forgot-password">Lupa kata sandi?</button>' : ''}
        <button type="button" class="customer-mode-toggle" id="btn-customer-mode-toggle">
          ${this.customerMode === 'signup' ? 'Sudah punya akun? Masuk' : 'Belum punya akun? Daftar'}
        </button>
        <small class="customer-google-note">${this.customerMode === 'signup' ? 'Jika konfirmasi email aktif, buka email Anda untuk mengaktifkan akun.' : 'Pelanggan baru dapat membuat akun melalui tombol Daftar.'}</small>
        <div class="guest-shortcut-box guest-shortcut-box-customer">
          <span>Ingin cek cucian tanpa masuk?</span>
          <button type="button" class="btn-guest-track-link" id="btn-login-guest-track">
            Lacak status cucian
          </button>
        </div>
      </div>
    `;
  }

  renderStaffLoginForm() {
    if (this.staffRecoveryMode) {
      return `
        <div class="login-form-inner staff-google-access">
          <div class="customer-auth-heading">
            <span class="customer-auth-eyebrow">PEMULIHAN AKUN</span>
            <h3>Lupa kata sandi?</h3>
            <p class="customer-google-help">Masukkan email akun staf. Jika email terdaftar, tautan pemulihan akan dikirim.</p>
          </div>
          <form id="form-staff-recovery" class="staff-password-form">
            <div class="form-group">
              <label for="staff-recovery-email">Email:</label>
              <input type="email" id="staff-recovery-email" name="email" autocomplete="email" required placeholder="nama@email.com">
            </div>
            <button type="submit" class="btn-primary" style="width: 100%; min-height: 48px;">Kirim tautan pemulihan</button>
          </form>
          <button type="button" class="customer-mode-toggle" id="btn-staff-recovery-back">Kembali ke masuk</button>
        </div>
      `;
    }

    if (this.staffMode === 'signup') {
      return `
        <div class="login-form-inner staff-google-access">
          <div class="customer-auth-heading">
            <span class="customer-auth-eyebrow">DAFTAR AKUN</span>
            <h3>Daftar sebagai kasir atau pemilik</h3>
            <p class="customer-google-help">Pilih jenis akun, lalu daftar dengan Google atau email dan kata sandi.</p>
          </div>
          <div class="form-group">
            <label for="staff-register-role">Daftar sebagai:</label>
            <select id="staff-register-role" required>
              <option value="cashier">Kasir</option>
              <option value="admin">Pemilik</option>
            </select>
          </div>
          <button type="button" id="btn-staff-google" class="btn-google-login">
            ${googleMark()}<span>Daftar dengan Google</span>
          </button>
          <div class="customer-login-divider"><span>atau daftar dengan email</span></div>
          <form id="form-staff-register" class="staff-password-form">
            <div class="form-group">
              <label for="staff-register-name">Nama lengkap:</label>
              <input type="text" id="staff-register-name" name="fullName" autocomplete="name" maxlength="120" required placeholder="Nama Anda">
            </div>
            <div class="form-group">
              <label for="staff-register-email">Email:</label>
              <input type="email" id="staff-register-email" name="email" autocomplete="email" required placeholder="nama@email.com">
            </div>
            <div class="form-group">
              <label for="staff-register-password">Kata sandi:</label>
              <input type="password" id="staff-register-password" name="password" autocomplete="new-password" minlength="8" required placeholder="Minimal 8 karakter">
            </div>
            <button type="submit" class="btn-primary" style="width: 100%; min-height: 48px;">Daftar dengan email</button>
          </form>
          <small class="customer-google-note">Jika diminta, verifikasi email Anda. Pemilik laundry harus menyetujui permintaan sebelum akun bisa digunakan.</small>
          <button type="button" class="customer-mode-toggle" id="btn-staff-mode-toggle">Sudah punya akun? Masuk</button>
        </div>
      `;
    }

    return `
      <div class="login-form-inner staff-google-access">
        <div class="customer-auth-heading">
          <span class="customer-auth-eyebrow">AKUN KASIR & PEMILIK</span>
          <h3>Masuk sebagai kasir atau pemilik</h3>
          <p class="customer-google-help">Pilih Google, atau masukkan email dan kata sandi yang terdaftar.</p>
        </div>
        <button type="button" id="btn-staff-google" class="btn-google-login">
          ${googleMark()}<span>Masuk dengan Google</span>
        </button>
        <div class="customer-login-divider"><span>atau masuk dengan email</span></div>
        <form id="form-staff-login" class="staff-password-form">
        <div class="form-group">
          <label for="staff-email-input">Email:</label>
          <input type="email" id="staff-email-input" autocomplete="username" required placeholder="pemilik@klinlaundry.id">
        </div>

        <div class="form-group">
          <label for="staff-password-input">Kata sandi:</label>
          <input type="password" id="staff-password-input" autocomplete="current-password" placeholder="Kata sandi" required>
        </div>

        <button type="submit" class="btn-primary" style="width: 100%; min-height: 48px; margin-top: 6px;">
            Masuk
        </button>
        </form>
        <button type="button" class="customer-mode-toggle" id="btn-staff-forgot-password">Lupa kata sandi?</button>
        <button type="button" class="customer-mode-toggle" id="btn-staff-mode-toggle">Belum punya akun? Daftar</button>
      </div>
    `;
  }

  attachEventListeners() {
    // Tab switching
    const tabCust = document.getElementById('tab-login-customer');
    const tabStaff = document.getElementById('tab-login-staff');

    if (tabCust) {
      tabCust.addEventListener('click', () => {
        this.activeTab = 'customer';
        this.otpStep = false;
        this.render();
      });
    }

    if (tabStaff) {
      tabStaff.addEventListener('click', () => {
        this.activeTab = 'staff';
        this.render();
      });
    }

    const googleLoginButton = document.getElementById('btn-login-google');
    if (googleLoginButton) {
      googleLoginButton.addEventListener('click', async () => {
        googleLoginButton.disabled = true;
        googleLoginButton.setAttribute('aria-busy', 'true');
        try {
          await store.loginWithGoogle();
        } catch (error) {
          googleLoginButton.disabled = false;
          googleLoginButton.removeAttribute('aria-busy');
          showAppError(error, 'Login Google gagal');
        }
      });
    }

    const staffGoogleButton = document.getElementById('btn-staff-google');
    staffGoogleButton?.addEventListener('click', async () => {
      staffGoogleButton.disabled = true;
      staffGoogleButton.setAttribute('aria-busy', 'true');
      try {
        const options = this.staffMode === 'signup'
          ? { intent: 'staff-register', requestedRole: document.getElementById('staff-register-role')?.value }
          : { intent: 'staff-login' };
        await store.loginWithGoogle(options);
      } catch (error) {
        staffGoogleButton.disabled = false;
        staffGoogleButton.removeAttribute('aria-busy');
        showAppError(error, this.staffMode === 'signup' ? 'Pendaftaran staf gagal' : 'Login Google gagal');
      }
    });

    const staffRegisterForm = document.getElementById('form-staff-register');
    staffRegisterForm?.addEventListener('submit', async (event) => {
      event.preventDefault();
      const submitButton = staffRegisterForm.querySelector('button[type="submit"]');
      const originalLabel = submitButton?.textContent;
      if (submitButton) {
        submitButton.disabled = true;
        submitButton.textContent = 'Membuat akun…';
      }

      try {
        const result = await store.registerStaffWithPassword(
          staffRegisterForm.elements.email.value.trim(),
          staffRegisterForm.elements.password.value,
          staffRegisterForm.elements.fullName.value.trim(),
          document.getElementById('staff-register-role')?.value,
        );
        if (result.requiresEmailConfirmation) {
          window.klinApp?.showToast(
            'Periksa email Anda',
            'Konfirmasi email terlebih dahulu. Setelah itu, masuk dengan email dan kata sandi ini untuk mengirim permintaan akses.',
            'info',
          );
        } else {
          const roleName = result.requestedRole === 'admin' ? 'pemilik' : 'kasir';
          window.klinApp?.showToast(
            'Permintaan akses terkirim',
            `Permintaan akun ${roleName} sudah dikirim. Pemilik laundry perlu menyetujuinya sebelum Anda bisa masuk.`,
            'info',
          );
        }
        this.staffMode = 'login';
        this.render();
      } catch (error) {
        showAppError(error, 'Pendaftaran staf gagal');
      } finally {
        if (submitButton?.isConnected) {
          submitButton.disabled = false;
          submitButton.textContent = originalLabel;
        }
      }
    });

    const staffModeToggle = document.getElementById('btn-staff-mode-toggle');
    staffModeToggle?.addEventListener('click', () => {
      this.staffMode = this.staffMode === 'signup' ? 'login' : 'signup';
      this.render();
    });

    document.getElementById('btn-staff-forgot-password')?.addEventListener('click', () => {
      this.staffRecoveryMode = true;
      this.render();
    });
    document.getElementById('btn-staff-recovery-back')?.addEventListener('click', () => {
      this.staffRecoveryMode = false;
      this.render();
    });

    const staffRecoveryForm = document.getElementById('form-staff-recovery');
    staffRecoveryForm?.addEventListener('submit', async (event) => {
      event.preventDefault();
      const submitButton = staffRecoveryForm.querySelector('button[type="submit"]');
      const originalLabel = submitButton?.textContent;
      if (submitButton) {
        submitButton.disabled = true;
        submitButton.textContent = 'Mengirim tautan…';
      }
      try {
        await store.requestPasswordRecovery(staffRecoveryForm.elements.email.value);
        this.staffRecoveryMode = false;
        this.render();
        window.klinApp?.showToast('Periksa email Anda', 'Jika email terdaftar, tautan pemulihan akan segera dikirim.', 'info');
      } catch (error) {
        showAppError(error, 'Tautan pemulihan gagal dikirim');
      } finally {
        if (submitButton?.isConnected) {
          submitButton.disabled = false;
          submitButton.textContent = originalLabel;
        }
      }
    });

    const customerModeToggle = document.getElementById('btn-customer-mode-toggle');
    customerModeToggle?.addEventListener('click', () => {
      this.customerMode = this.customerMode === 'signup' ? 'login' : 'signup';
      this.customerRecoveryMode = false;
      this.render();
    });

    document.getElementById('btn-customer-forgot-password')?.addEventListener('click', () => {
      this.customerRecoveryMode = true;
      this.render();
    });
    document.getElementById('btn-customer-recovery-back')?.addEventListener('click', () => {
      this.customerRecoveryMode = false;
      this.render();
    });

    const recoveryForm = document.getElementById('form-customer-recovery');
    recoveryForm?.addEventListener('submit', async (event) => {
      event.preventDefault();
      const submitButton = recoveryForm.querySelector('button[type="submit"]');
      const originalLabel = submitButton?.textContent;
      if (submitButton) {
        submitButton.disabled = true;
        submitButton.textContent = 'Mengirim tautan…';
      }
      try {
        await store.requestPasswordRecovery(recoveryForm.elements.email.value);
        this.customerRecoveryMode = false;
        this.render();
        window.klinApp?.showToast('Periksa email Anda', 'Jika email terdaftar, tautan pemulihan akan segera dikirim.', 'info');
      } catch (error) {
        showAppError(error, 'Tautan pemulihan gagal dikirim');
      } finally {
        if (submitButton?.isConnected) {
          submitButton.disabled = false;
          submitButton.textContent = originalLabel;
        }
      }
    });

    const customerForm = document.getElementById('form-customer-login');
    customerForm?.addEventListener('submit', async (event) => {
      event.preventDefault();
      const email = customerForm.elements.email.value.trim();
      const password = customerForm.elements.password.value;
      const submitButton = customerForm.querySelector('button[type="submit"]');
      const originalLabel = submitButton?.textContent;
      if (submitButton) {
        submitButton.disabled = true;
        submitButton.textContent = this.customerMode === 'signup' ? 'Membuat akun…' : 'Memeriksa akun…';
      }
      try {
        if (this.customerMode === 'signup') {
          const fullName = customerForm.elements.fullName.value.trim();
          const result = await store.registerCustomerWithPassword(email, password, fullName);
          if (result.requiresEmailConfirmation) {
            window.klinApp?.showToast('Periksa email Anda', 'Kami mengirim tautan konfirmasi. Setelah dikonfirmasi, masuk dengan email dan kata sandi Anda.', 'info');
            this.customerMode = 'login';
            this.render();
            return;
          }
          if (this.onLoginSuccess) this.onLoginSuccess(result.user);
          return;
        }

        const user = await store.loginWithCustomerPassword(email, password);
        if (this.onLoginSuccess) this.onLoginSuccess(user);
      } catch (error) {
        showAppError(error, this.customerMode === 'signup' ? 'Pendaftaran pelanggan gagal' : 'Login pelanggan gagal');
      } finally {
        if (submitButton?.isConnected) {
          submitButton.disabled = false;
          submitButton.textContent = originalLabel;
        }
      }
    });

    // Staff form submit
    const formStaff = document.getElementById('form-staff-login');
    if (formStaff) {
      formStaff.addEventListener('submit', async (e) => {
        e.preventDefault();
        const email = document.getElementById('staff-email-input').value.trim();
        const password = document.getElementById('staff-password-input').value;
        const submitButton = formStaff.querySelector('button[type="submit"]');
        const originalLabel = submitButton?.textContent;
        if (submitButton) {
          submitButton.disabled = true;
          submitButton.textContent = 'Memeriksa akun…';
        }
        try {
          const user = await store.loginWithStaff(email, password);
          if (user?.requestSubmitted) {
            const roleName = user.requestedRole === 'admin' ? 'pemilik' : 'kasir';
            window.klinApp?.showToast(
              'Permintaan akses terkirim',
              `Permintaan akun ${roleName} sudah dikirim. Pemilik laundry perlu menyetujuinya sebelum Anda bisa masuk.`,
              'info',
            );
            this.render();
            return;
          }
          if (this.onLoginSuccess) this.onLoginSuccess(user);
        } catch (err) {
          showAppError(err, 'Login staf gagal');
        } finally {
          if (submitButton?.isConnected) {
            submitButton.disabled = false;
            submitButton.textContent = originalLabel;
          }
        }
      });
    }

    // Guest track link
    const guestLink = document.getElementById('btn-login-guest-track');
    if (guestLink) {
      guestLink.addEventListener('click', () => {
        const modal = document.getElementById('guest-track-modal');
        if (modal) modal.classList.add('open');
      });
    }

  }
}

function googleMark() {
  return `
    <svg class="google-mark" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#4285F4" d="M43.6 24.5c0-1.4-.1-2.8-.4-4.1H24v7.8h11a9.4 9.4 0 0 1-4.1 6.2v5.1h6.6c3.9-3.6 6.1-8.8 6.1-15z"/>
      <path fill="#34A853" d="M24 44c5.5 0 10.1-1.8 13.5-4.8l-6.6-5.1c-1.8 1.2-4.1 2-6.9 2-5.3 0-9.8-3.6-11.4-8.4H5.8v5.2A20 20 0 0 0 24 44z"/>
      <path fill="#FBBC05" d="M12.6 27.7a12 12 0 0 1 0-7.4v-5.2H5.8a20 20 0 0 0 0 17.8l6.8-5.2z"/>
      <path fill="#EA4335" d="M24 11.9c3 0 5.7 1 7.8 3.1l5.8-5.8C34.1 5.9 29.5 4 24 4A20 20 0 0 0 5.8 15.1l6.8 5.2c1.6-4.8 6.1-8.4 11.4-8.4z"/>
    </svg>
  `;
}


