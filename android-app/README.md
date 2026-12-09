# KlinLaundry Android

APK Android memakai alur, akun, dan data yang sama dengan versi browser, dengan tata letak khusus ponsel seperti bilah aplikasi ringkas, navigasi bawah, dan kartu yang nyaman disentuh. Saat APK dibangun, Gradle otomatis menyalin `index.html`, `reset-password.html`, `manifest.webmanifest`, `sw.js`, `css/`, `js/`, dan `assets/` terbaru dari folder proyek utama. Tampilan APK mengikuti sumber web pada saat build; setelah mengubah berkas web, bangun dan pasang APK terbaru.

Versi web dan APK memakai URL proyek serta publishable key Supabase yang sama dari `../js/supabase-config.js`. Perubahan data pesanan, layanan, dan profil tersimpan di Supabase sehingga muncul di kedua platform setelah data dimuat ulang (sinkronisasi otomatis aplikasi berjalan berkala). Memperbarui tampilan atau kode antarmuka memerlukan build dan pemasangan APK baru.

## Pengaturan Supabase

1. Pastikan `../js/supabase-config.js` berisi URL proyek dan **publishable key** Supabase. Jangan pernah memakai `secret` atau `service_role` key di aplikasi.
2. Di Supabase Dashboard, buka **Authentication → URL Configuration → Additional Redirect URLs**, lalu tambahkan:

   ```text
   klinlaundry://auth/callback
   klinlaundry://reset-password
   ```

   Kedua alamat ini dipakai untuk kembali ke APK setelah login Google dan pemulihan kata sandi.
3. Jika menggunakan Google, aktifkan provider Google di **Authentication → Sign In / Providers** dan isi OAuth Client ID/Secret dari Google Cloud.
4. Terapkan migrasi database yang dicantumkan di `../README.md` jika belum diterapkan.

## Jalankan atau bangun APK

1. Buka folder `android-app` di Android Studio.
2. Pilih JDK 17 pada pengaturan Gradle, lalu tunggu Gradle Sync.
3. Pilih ponsel atau emulator Android, lalu tekan **Run**.

Untuk membuat APK debug, jalankan tugas Gradle `assembleDebug`. File APK dihasilkan di `app/build/outputs/apk/debug/app-debug.apk`. Nomor versi aplikasi dinaikkan setiap kali ada APK pembaruan agar dapat dipasang di atas versi sebelumnya.

Versi minimum Android adalah 8.0 (API 26). APK memerlukan internet untuk mengakses Supabase. Halaman HTML/CSS/JavaScript dibundel ke APK agar tampilan website tetap tersedia di dalam aplikasi; data dan login tetap memerlukan koneksi internet.
