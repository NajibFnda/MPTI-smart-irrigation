# Irigasi Cerdas — Smart Irrigation Web Dashboard

Aplikasi web full-stack untuk pemantauan kelembapan lahan, penjadwalan penyiraman harian, otomatisasi irigasi berbasis data cuaca real-time, pelaporan air & listrik, serta manajemen pengguna (Panel Admin). Proyek ini dikembangkan untuk mata kuliah **Manajemen Proyek Teknologi Informasi (MPTI)**.

- **Demo Live (Produksi):** https://irigasi-cerdas-app.netlify.app
- **Repository GitHub:** https://github.com/NajibFnda/MPTI-smart-irrigation

---

## Fitur Utama

1. **Autentikasi Aman & Verifikasi OTP Email (Brevo)**
   - Registrasi akun baru dengan verifikasi kode OTP 6 digit yang dikirim langsung ke email pengguna melalui **Brevo Transactional Email API**.
   - Alur **Lupa Kata Sandi** berbasis OTP (berlaku 10 menit, maksimal 5 percobaan).
   - Hashing password & OTP menggunakan `scrypt` + salt acak, serta autentikasi sesi menggunakan **HMAC-SHA256 Bearer Token** (berlaku 7 hari).

2. **Dashboard Pemantauan Lahan Real-Time**
   - **Kondisi Tanah (Rata-rata Petak):** Menampilkan rata-rata kelembapan seluruh petak lahan + tombol **Reset** ke kondisi normal (`65%`).
   - **Sisa Air Tandon:** Menghitung persentase dan volume liter sesuai kapasitas tandon + tombol **Isi** (`100%`).
   - **Pemakaian Listrik:** Menghitung akumulasi `kWh` & estimasi biaya Rupiah sesuai tarif PLN + tombol **Reset** (`0,0 kWh`).
   - **Kontrol Pompa:** Pilihan mode **Otomatis** / **Manual** dan sakelar ON/OFF interaktif.

3. **Cuaca Live & Otomatisasi Hemat Air (Open-Meteo API)**
   - Integrasi langsung dengan **Open-Meteo Forecast & Geocoding API** (suhu, kelembapan udara, kecepatan angin, peluang hujan, dan prakiraan 4 hari).
   - Mendukung pencarian dan penyimpanan lokasi lahan (kota/kecamatan) per akun.
   - Mode Otomatis mempertimbangkan `weather_code` (Hujan / Gerimis) dan peluang hujan: menunda penyiraman otomatis saat sedang hujan atau peluang hujan ≥ 60%, serta memperingatkan saat gerimis ringan.

4. **Manajemen Petak Lahan, Rekomendasi Tanaman & Grafik 14 Hari**
   - CRUD petak lahan lengkap + tombol siram per petak.
   - **Rekomendasi kelembapan ideal per jenis tanaman** (Cabai, Tomat, Melon, Selada, Padi, Jagung, Stroberi, Bawang Merah, dll.) lengkap dengan tombol *Pakai Ideal* dan indikator status (`Kering` / `Ideal` / `Basah`).
   - **Grafik Kelembapan 14 Hari** (*Minggu Ini* / *Minggu Lalu*) dari database dengan pemilih dua petak untuk dibandingkan.

5. **Jadwal Penyiraman Harian & Pengaturan Sistem**
   - Tambah, aktifkan/nonaktifkan, hapus, dan **Jalankan** jadwal penyiraman harian (otomatis terpicu sesuai jam WIB dan menunda jika hujan).
   - Edit profil, ganti kata sandi, serta ubah **Kapasitas Tandon (Liter)** dan **Tarif Listrik PLN (Rp/kWh)** lengkap dengan preset golongan daya PLN.

6. **Laporan Lengkap (CSV & Cetak PDF) dan Panel Admin (RBAC)**
   - Pencarian riwayat aktivitas, ekspor file **CSV**, dan **Cetak / Simpan PDF** dengan tata letak cetak khusus.
   - **Panel Admin** khusus peran `admin` (terproteksi `requireAdmin` di server) untuk memantau statistik pendaftar, mencari/memfilter akun, verifikasi manual, ubah peran Admin, hapus pengguna, dan ekspor daftar pengguna ke CSV.

---

## Teknologi & Arsitektur

| Lapisan | Teknologi |
| :--- | :--- |
| **Frontend** | HTML5, Tailwind CSS, Vanilla JavaScript (`index.html`, `login.html`, `app.js`, `login.js`, `styles.css`) |
| **Backend Produksi** | Netlify Functions (13 Serverless REST Endpoints di `netlify/functions/`) |
| **Database Produksi** | Netlify Database (PostgreSQL) dengan migrasi SQL di `netlify/database/migrations/` |
| **Backend & DB Lokal** | Node.js Built-in HTTP + SQLite (`server.js` → `database/irigasi.db`, tanpa dependency eksternal) |
| **API Eksternal** | Open-Meteo Forecast & Geocoding API, Brevo Transactional Email API |

---

## Cara Menjalankan di Lokal

### Prasyarat
- **Node.js versi 22.5 atau lebih baru** (disarankan **Node.js 24 LTS**, karena server lokal memakai modul bawaan `node:sqlite`).

### Langkah Instalasi & Menjalankan
1. **Clone repository:**
   ```bash
   git clone https://github.com/NajibFnda/MPTI-smart-irrigation.git
   cd MPTI-smart-irrigation
   ```
2. **Buat file `.env` dari contoh `.env.example`:**
   ```bash
   cp .env.example .env
   ```
   Lalu isi `BREVO_API_KEY`, `BREVO_SENDER_EMAIL`, dan `SESSION_SECRET` di dalam `.env` agar fitur pendaftaran dan reset sandi via email OTP dapat berjalan.
3. **Jalankan server lokal:**
   ```bash
   node server.js
   ```
   *(Tidak wajib menjalankan `npm install` untuk sekadar mencoba di lokal karena `server.js` zero-dependency).*
4. **Buka aplikasi di browser:**
   - http://localhost:3000

> **Catatan:** Database lokal (`database/irigasi.db`) dibuat otomatis saat server pertama kali dijalankan dan terpisah dari database produksi Netlify. Silakan buat akun baru terlebih dahulu di halaman awal.

---

## Daftar Endpoint API

| Method | Endpoint | Keterangan | Akses |
| :---: | :--- | :--- | :--- |
| `POST` | `/api/register` | Registrasi akun & kirim OTP email via Brevo | Publik |
| `POST` | `/api/verify-otp` | Verifikasi OTP 6 digit & buat sesi login | Publik |
| `POST` | `/api/resend-otp` | Kirim ulang kode OTP verifikasi | Publik |
| `POST` | `/api/login` | Masuk dengan Email / Username / WhatsApp | Publik |
| `POST` | `/api/forgot-password` | Kirim OTP reset kata sandi | Publik |
| `POST` | `/api/reset-password` | Verifikasi OTP & simpan kata sandi baru | Publik |
| `GET` | `/api/me` | Ambil profil pengguna aktif | User Token |
| `PATCH` | `/api/profile` | Ubah profil, nama kebun, dan kata sandi | User Token |
| `GET` | `/api/dashboard` | Ambil seluruh snapshot dashboard (pengaturan, petak, jadwal, grafik 14 hari, log) | User Token |
| `POST` | `/api/pump` | Simpan kontrol pompa, mode, lokasi cuaca, batas kelembapan, kapasitas tandon, tarif PLN, reset | User Token |
| `POST/PATCH/DELETE` | `/api/plots` | Tambah, edit/siram, dan hapus petak lahan | User Token |
| `POST/PATCH/DELETE` | `/api/schedules` | Tambah, aktif/nonaktifkan, dan hapus jadwal penyiraman | User Token |
| `GET/PATCH/DELETE` | `/api/users` | Daftar seluruh pengguna, statistik, ubah peran/verifikasi, hapus akun | **Admin Only** |

---

## Ruang Lingkup Proyek MPTI

Sesuai batasan ruang lingkup proyek, sistem berfokus pada aplikasi web full-stack, integrasi cuaca & email OTP nyata, manajemen data persisten, dan simulasi sensor/otomatisasi tanpa ketergantungan perangkat keras IoT fisik. Struktur REST API dirancang modular sehingga siap menerima data sensor mikrokontroler (seperti ESP32) di tahap pengembangan berikutnya.
