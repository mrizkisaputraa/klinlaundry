import { supabase } from './supabase.js';

const status = document.getElementById('reset-status');
const form = document.getElementById('reset-password-form');
const loginLink = document.getElementById('reset-login-link');

try {
  if (!supabase.isConfigured()) {
    throw new Error('Konfigurasi Supabase belum diisi. Minta pengelola mengatur aplikasi terlebih dahulu.');
  }
  const isRecovery = await supabase.initializePasswordRecovery();
  if (!isRecovery) {
    throw new Error('Tautan pemulihan tidak valid atau sudah kedaluwarsa. Minta tautan baru dari halaman masuk.');
  }
  form.hidden = false;
  status.textContent = 'Tautan berlaku. Masukkan kata sandi baru minimal 8 karakter.';
} catch (error) {
  status.textContent = error?.message || 'Tautan pemulihan tidak dapat digunakan.';
  loginLink.hidden = false;
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const password = form.elements.password.value;
  const confirmation = form.elements.confirmPassword.value;
  const submit = form.querySelector('button[type="submit"]');
  if (password !== confirmation) {
    status.textContent = 'Konfirmasi kata sandi belum sama.';
    form.elements.confirmPassword.focus();
    return;
  }

  submit.disabled = true;
  status.textContent = 'Menyimpan kata sandi baru…';
  try {
    await supabase.updatePassword(password);
    await supabase.signOut();
    form.hidden = true;
    loginLink.hidden = false;
    status.textContent = 'Kata sandi berhasil diperbarui. Silakan kembali ke halaman masuk.';
  } catch (error) {
    status.textContent = error?.message || 'Kata sandi gagal diperbarui. Minta tautan baru dan coba lagi.';
  } finally {
    submit.disabled = false;
  }
});
