# KlinLaundry

KlinLaundry menyediakan aplikasi web dan APK Android yang menampilkan website yang sama. Gradle menyalin sumber web terbaru ke APK setiap kali dibangun, sehingga keduanya memakai tampilan, alur, Supabase Auth, dan database yang sama.

## Siapkan Supabase

1. Pelanggan web dapat masuk dengan Google atau email dan kata sandi. Untuk Google, aktifkan provider Google di Supabase Authentication → Sign In / Providers, isi OAuth Client ID/Secret dari Google Cloud, lalu tambahkan alamat aplikasi (localhost saat pengembangan dan domain produksi saat rilis) ke URL Configuration. Tambahkan halaman `reset-password.html` pada tiap origin yang dipakai agar tautan pemulihan dapat kembali ke aplikasi. Untuk pendaftaran email, pastikan pendaftaran pengguna diaktifkan pada pengaturan Auth Supabase. Agar email konfirmasi dan pemulihan dapat terkirim ke pelanggan, aktifkan SMTP khusus di Authentication → SMTP Settings; layanan email bawaan Supabase hanya untuk pengujian terbatas.
   Untuk konfirmasi pelanggan di dalam aplikasi, buka Authentication → Email Templates → Confirm signup dan sertakan kode `{{ .Token }}` dalam isi email. Pelanggan memasukkan kode tersebut pada layar verifikasi KlinLaundry. Tautan `{{ .ConfirmationURL }}` boleh tetap disertakan sebagai pilihan cadangan. Template contoh:

   ```html
   <h2>Konfirmasi email KlinLaundry</h2>
   <p>Masukkan kode ini di aplikasi:</p>
   <p style="font-size: 24px; font-weight: bold; letter-spacing: 4px">{{ .Token }}</p>
   <p>Atau konfirmasikan melalui tautan:</p>
   <p><a href="{{ .ConfirmationURL }}">Konfirmasi email</a></p>
   ```
2. Jalankan SQL melalui SQL Editor dengan urutan berikut:
   - `supabase/migrations/20261007000000_klinlaundry_schema.sql`
   - `supabase/seed.sql` (opsional, data awal katalog dan nota demo)
   - `supabase/migrations/20261009000000_android_mobile.sql`
   - `supabase/migrations/20261009001000_reporting_and_tracking.sql`
   - `supabase/migrations/20261009002000_access_and_payment_hardening.sql`
   - `supabase/migrations/20261019000000_google_customer_login.sql`
   - `supabase/migrations/20261019010000_workflow_hardening.sql`
   - `supabase/migrations/20261019020000_customer_owner_features.sql`
   - `supabase/migrations/20261019030000_customer_email_password.sql`
   - `supabase/migrations/20261019040000_staff_google_access_requests.sql`
   - `supabase/migrations/20261021000000_fix_staff_access_request_result_types.sql`
   - `supabase/migrations/20261024000000_order_multi_item_validation.sql`
   - `supabase/migrations/20261120000000_order_creation_idempotency.sql`
   - `supabase/migrations/20261127000000_restore_express_surcharge_column.sql` (repair for databases where the Express surcharge column is missing)
3. Buat akun pemilik pertama melalui Authentication. Tetapkan role `admin` secara manual sekali untuk akun tepercaya yang akan mengelola persetujuan staf:

   ```sql
   update public.profiles p
   set role = 'admin'
   from auth.users u
   where p.id = u.id and u.email = 'pemilik@contoh.id';
   ```

   Setelah pemilik pertama aktif, pendaftaran kasir/pemilik berikutnya dilakukan dari aplikasi dan harus disetujui pemilik.

4. Pasang Supabase CLI, link folder proyek ke project Supabase, lalu deploy endpoint pelacakan tamu:

   ```bash
   supabase link --project-ref pyrmohjcmvaujoyhelrl
   supabase functions deploy track-order
   ```

   Endpoint ini memakai `SUPABASE_SERVICE_ROLE_KEY` hanya di lingkungan Edge Function. Jangan masukkan secret/service-role key ke Android, JavaScript web, atau berkas yang disajikan ke browser.

## Jalankan web

1. Salin `js/supabase-config.js.example` menjadi `js/supabase-config.js`.
2. Isi URL proyek dan **publishable key** Supabase di berkas tersebut. Key ini memang dapat dilihat browser; keamanan data tetap bergantung pada Auth dan RLS.
3. Cara mudah di Windows: klik dua kali `jalankan-web.bat`. Terminal akan menampilkan alamat aplikasi dan browser akan terbuka otomatis. Biarkan jendela terminal tetap berjalan selama aplikasi dipakai; tekan `Ctrl+C` untuk menghentikan server.

   Atau, dari folder utama proyek, jalankan:

   ```bash
   python -m http.server 3000
   ```

4. Buka `http://localhost:3000`.

Untuk menyiapkan salinan situs statis terbaru di folder `dist/`, jalankan `npm.cmd run build:web` pada Windows atau `npm run build:web` pada macOS/Linux. Perintah ini menyalin halaman, aset, service worker, dan konfigurasi Supabase terbaru dari sumber utama.

Pelanggan web dapat masuk dengan Google atau email/kata sandi. Pelanggan baru dapat mendaftar dari halaman login; jika konfirmasi email aktif, konfirmasikan tautan yang dikirim sebelum masuk. Halaman login juga dapat mengirim tautan pemulihan kata sandi yang membuka `reset-password.html`. Kasir dan pemilik masuk menggunakan email/password Supabase. Aplikasi web menyesuaikan tata letak untuk desktop dan ponsel; tombol pratinjau bingkai ponsel hanya tersedia di layar besar. APK Android memakai website yang sama dan mendukung alur masuk yang sama dengan versi web. Data web disegarkan berkala setiap 30 detik; indikator koneksi menampilkan status dan waktu sinkron terakhir. Service worker menyimpan file antarmuka agar aplikasi dapat dibuka offline, sedangkan data Supabase dan transaksi tetap memerlukan internet. RPC transaksi kasir memakai ID permintaan untuk mencegah nota ganda saat pengiriman diulang; terapkan migrasi terbaru sebelum memakai build aplikasi ini. Pelacakan tanpa login memerlukan Edge Function yang dideploy di langkah sebelumnya. Pembayaran berikutnya dicatat melalui RPC dengan validasi sisa tagihan di database.

## Jalankan Android

1. Pastikan `js/supabase-config.js` berisi URL proyek dan publishable key Supabase.
2. Buka folder `android-app` di Android Studio.
3. Pilih **Gradle JDK 17** pada Settings → Build, Execution, Deployment → Build Tools → Gradle. Instal JDK 17 jika runtime Android Studio yang tersedia bukan versi 17.
4. Tunggu Gradle sync, pilih emulator atau perangkat Android, lalu tekan **Run**.

Android memakai WebView untuk menampilkan website yang disertakan di APK, `compileSdk 36`, dan minimum Android 8.0 (API 26). Setiap build APK menyalin sumber web terbaru secara otomatis. Setelah perubahan antarmuka/kode web, jalankan ulang dari Android Studio atau bangun dan pasang APK terbaru; perubahan data dibagikan lewat proyek Supabase yang sama. Untuk login Google dan pemulihan kata sandi dari APK, tambahkan `klinlaundry://auth/callback` dan `klinlaundry://reset-password` ke **Authentication → URL Configuration → Additional Redirect URLs** di Supabase. Petunjuk lebih lengkap ada di `android-app/README.md`.

## Alur penggunaan

1. Pemilik masuk dengan akun ber-role `admin`, lalu menambahkan sedikitnya satu layanan aktif. Kasir tidak dapat mengelola katalog.
2. Kasir masuk dengan email/password, pilih pelanggan atau masukkan pelanggan baru, tambahkan satu atau lebih layanan beserta jumlahnya, pilih Express bila diperlukan, diskon, pembayaran awal, dan foto kondisi (opsional). Simpan nota untuk melihat kode lacak dan mencetak bukti transaksi.
3. Dari daftar pesanan, kasir memajukan status sesuai tahapan cucian. Untuk mengoreksi status ke tahap sebelumnya, isi alasan. Sisa pembayaran harus diterima sebelum pesanan ditandai selesai.
4. Pelanggan web masuk dengan Google atau email/kata sandi untuk melihat pesanan, nota, riwayat, dan layanan aktif. Di halaman akun, pelanggan dapat mengubah nama, alamat, dan catatan khusus. Pelacakan tamu memakai kode lacak; bila memakai nomor nota, masukkan juga empat digit terakhir nomor HP. Pelacakan tamu memerlukan Edge Function `track-order` sudah di-deploy.
5. Pemilik melihat ringkasan dan laporan, mengelola katalog layanan, meninjau pendaftaran staf, serta mengatur nama, kontak, alamat, dan jam operasional usaha dari dashboard web. Aplikasi Android memakai alur kasir/pelanggan yang sama melalui Supabase.

Foto pesanan dapat diunggah dari web atau Android ke bucket Storage privat yang dibuat oleh migrasi terbaru; pelanggan dan staf yang berhak dapat melihatnya di timeline web maupun daftar pesanan Android. Pelacakan tamu tersedia di web dan Android, dan membutuhkan Edge Function `track-order` sudah di-deploy. Notifikasi perubahan status tersimpan dan tampil di akun pelanggan pada web serta Android. Tautan WhatsApp pelanggan memakai nomor yang disimpan pemilik pada Informasi Usaha; pengiriman pesan otomatis dan push tetap memerlukan provider serta kredensial bisnis. Login Google web memerlukan pengaturan OAuth pada Google Cloud dan Supabase sesuai langkah di atas. Halaman web mencetak melalui dialog cetak browser; printer Bluetooth khusus belum diintegrasikan.

## Jalankan pengujian

Gunakan Node.js 18 atau lebih baru, lalu jalankan `npm test` dari folder utama. Pengujian saat ini mencakup aturan kuantitas layanan pada nota.

