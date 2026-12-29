# AgroCare — Smart Farm Monitoring & Care Web Dashboard

Aplikasi web full-stack untuk pemantauan kelembapan lahan, prakiraan cuaca lokal real-time, penjadwalan penyiraman harian, pelaporan air & listrik, serta manajemen pengguna (Panel Admin). Proyek ini dikembangkan untuk mata kuliah **Manajemen Proyek Teknologi Informasi (MPTI)**.

- **Demo Live (Produksi):** https://agrocare.my.id
- **Repository GitHub:** https://github.com/NajibFnda/MPTI-smart-irrigation

---

## Peta Halaman & Isi Web

AgroCare menggunakan **Clean URL** (tanpa `.html`) dengan dukungan *refresh* halaman dan navigasi *Back/Forward* browser:

| Rute URL | Halaman | Isi & Fungsi Utama | Akses |
| :--- | :--- | :--- | :--- |
| `/` & `/login` | **Masuk & Daftar** | Form Masuk (Email / WhatsApp / Username), Buat Akun baru, indikator kekuatan kata sandi, verifikasi **OTP 6 digit via email (Brevo)**, dan alur **Lupa Kata Sandi**. | Publik |
| `/dashboard` | **Dashboard Utama** | 4 kartu ringkasan real-time (**Kondisi Tanah rata-rata** + Reset 65%, **Sisa Air Tandon** + Isi 100%, **Pemakaian Listrik** kWh/Rp + Reset 0 kWh, **Status Pompa** Otomatis/Manual), **Grafik Kelembapan 14 Hari** (dengan pemilih 2 petak), **Jadwal & Aktivitas Terkini**, **Tabel Status Petak Lahan** (CRUD + status ideal tanaman), dan **Widget Cuaca Live Open-Meteo** (prakiraan 4 hari + Ubah Lokasi). | User & Admin |
| `/petak-lahan` | **Petak Lahan** | Daftar kartu seluruh petak lahan lengkap dengan rentang kelembapan ideal per jenis tanaman (`Kering` / `Ideal` / `Basah`), tombol **Siram Petak**, tambah petak (dengan preset tanaman & rekomendasi otomatis), edit, dan hapus petak. | User & Admin |
| `/cuaca` | **Prakiraan Cuaca** | Detail cuaca lokal live (suhu, kondisi, kelembapan udara, kecepatan angin, peluang hujan & status gerimis/hujan), prakiraan 4 hari ke depan, serta tombol **Ubah Lokasi Lahan** (Open-Meteo Geocoding). | User & Admin |
| `/jadwal-siram` | **Jadwal & Siram** | Kontrol pompa utama (Otomatis/Manual & ON/OFF), tombol **Simulasi Tanah Kering (Uji Otomatis)**, slider batas kelembapan otomatis (minimum & maksimum), serta CRUD **Jadwal Penyiraman Harian** (tambah, aktif/nonaktifkan, hapus, dan tombol **Jalankan** langsung). | User & Admin |
| `/laporan` | **Laporan & Riwayat** | Ringkasan air dihemat (tunda hujan), pemakaian air & estimasi biaya listrik aktual, ringkasan kondisi petak, pencarian riwayat aktivitas lengkap, tombol **Unduh CSV**, dan **Cetak / Simpan PDF** dengan format kop laporan resmi. | User & Admin |
| `/pengaturan-alat` | **Pengaturan Alat** | Edit profil & ganti kata sandi (dengan indikator kekuatan sandi), konfigurasi **Kapasitas Tandon (Liter)** & **Tarif Listrik PLN (Rp/kWh)** lengkap dengan preset golongan daya PLN, ubah lokasi cuaca, serta tombol reset cepat listrik & kelembapan. | User & Admin |
| `/bantuan` | **Bantuan** | Panduan singkat cara menggunakan otomatisasi, tandon, jadwal harian, petak lahan, dan pengaturan di AgroCare. | User & Admin |
| `/admin` | **Panel Admin** | 4 kartu statistik pendaftar (Total Pengguna, Terverifikasi, Belum Verifikasi, Total Admin), tabel seluruh akun terdaftar dengan pencarian & filter, aksi **Verifikasi manual**, **Jadikan/Cabut Admin**, **Hapus akun**, dan **Unduh CSV** daftar pengguna. | **Admin Only** |

---

## Peran Pengguna (Role-Based Access Control)

1. **Pengguna / Pemilik Lahan (`user`)**
   - Mendaftar melalui `/login` dan wajib memverifikasi email dengan kode OTP 6 digit dari Brevo.
   - Mengelola petak lahan, lokasi cuaca, jadwal penyiraman, pengaturan tandon/PLN, profil, serta laporan miliknya sendiri secara terisolasi.
   - Tidak melihat menu Panel Admin dan ditolak (`403 Forbidden`) jika mengakses API `/api/users`.
2. **Admin (`admin`)**
   - Memiliki seluruh fitur Pemilik Lahan ditambah badge **Admin** dan menu khusus **Panel Admin** (`/admin`).
   - Hak akses diverifikasi langsung terhadap kolom `role` di database server (`requireAdmin`) pada setiap request `/api/users`.

---

## Fitur Utama

1. **Autentikasi Aman & Verifikasi OTP Email (Brevo)**
   - Registrasi akun baru dengan verifikasi kode OTP 6 digit yang dikirim ke email melalui **Brevo Transactional Email API**.
   - Validasi & meteran kekuatan kata sandi (minimal 8 karakter, huruf besar & kecil, angka, serta menolak sandi umum/mengandung nama atau email).
   - Alur **Lupa Kata Sandi** berbasis OTP (berlaku 10 menit, maksimal 5 percobaan).
   - Hashing password & OTP menggunakan `scrypt` + salt acak, serta autentikasi sesi menggunakan **HMAC-SHA256 Bearer Token** (berlaku 7 hari).

2. **Dashboard Pemantauan Lahan Real-Time**
   - **Kondisi Tanah (Rata-rata Petak):** Menampilkan rata-rata kelembapan seluruh petak + tombol **Reset** ke kondisi normal (`65%`).
   - **Sisa Air Tandon:** Menghitung persentase dan volume liter sesuai kapasitas tandon + tombol **Isi** (`100%`).
   - **Pemakaian Listrik:** Menghitung akumulasi `kWh` & estimasi biaya Rupiah sesuai tarif PLN + tombol **Reset** (`0,0 kWh`).
   - **Kontrol Pompa:** Pilihan mode **Otomatis** / **Manual** dan sakelar ON/OFF interaktif.

3. **Cuaca Live & Otomatisasi Hemat Air (Open-Meteo API)**
   - Integrasi langsung dengan **Open-Meteo Forecast & Geocoding API** untuk cuaca lokal dan pencarian kota/kecamatan per akun.
   - Mode Otomatis mempertimbangkan `weather_code` (Hujan / Gerimis) dan peluang hujan: otomatis menunda penyiraman saat sedang hujan atau peluang hujan ≥ 60%, serta menampilkan status **Gerimis (Pantau Siram)** saat gerimis ringan.

4. **Manajemen Petak, Rekomendasi Tanaman & Grafik 14 Hari**
   - CRUD petak lahan + tombol siram per petak dan modal konfirmasi aksi khusus.
   - **Rekomendasi kelembapan ideal per jenis tanaman** (Cabai, Tomat, Melon, Selada, Padi, Jagung, Stroberi, Bawang Merah, Timun, Terong) dengan tombol *Pakai Ideal* dan indikator `Kering` / `Ideal` / `Basah`.
   - **Grafik Kelembapan 14 Hari** (*Minggu Ini* / *Minggu Lalu*) dari database dengan pemilih dua petak untuk dibandingkan.

5. **Jadwal Harian, Laporan CSV/PDF & Panel Admin**
   - Jadwal penyiraman harian otomatis terpicu sesuai jam WIB (dan menunda saat hujan) serta dapat diuji langsung lewat tombol **Jalankan**.
   - Ekspor **CSV** (laporan lahan & daftar pengguna admin) serta **Cetak / Simpan PDF** siap pakai.

---

## Arsitektur Sistem

```mermaid
flowchart LR
    User["Pengguna / Admin (Browser Desktop & Mobile)"] --> FE["Frontend Web (HTML5, Tailwind CSS, Vanilla JS)"]
    FE -->|"REST API + Bearer Token"| API["Backend Serverless (13 Netlify Functions) / server.js Lokal"]
    FE -->|"Cuaca Live & Cari Kota"| Meteo["Open-Meteo Forecast & Geocoding API"]
    API -->|"SQL Query & Migrasi"| DB["PostgreSQL (Netlify Database) / SQLite Lokal"]
    API -->|"Kirim Kode OTP 6 Digit"| Brevo["Brevo Transactional Email API"]
```

### Teknologi yang Digunakan

| Lapisan | Teknologi |
| :--- | :--- |
| **Frontend** | HTML5, Tailwind CSS, Vanilla JavaScript (`index.html`, `login.html`, `app.js`, `login.js`, `styles.css`, `favicon.svg`) |
| **Backend Produksi** | Netlify Functions (13 Serverless REST Endpoints di `netlify/functions/`) |
| **Database Produksi** | Netlify Database (PostgreSQL) dengan 6 migrasi SQL di `netlify/database/migrations/` |
| **Backend & DB Lokal** | Node.js Built-in HTTP + SQLite (`server.js` → `database/irigasi.db`, zero external dependencies) |
| **API Eksternal** | Open-Meteo Forecast & Geocoding API, Brevo Transactional Email API |

### Struktur Database (6 Tabel Relasional)

| Tabel | Fungsi |
| :--- | :--- |
| `users` | Data akun pengguna, peran (`user` / `admin`), hash sandi (`scrypt`), status verifikasi email, dan metadata OTP. |
| `user_settings` | Pengaturan per akun: status & mode pompa, batas kelembapan min/max, lokasi & koordinat cuaca, kapasitas/level tandon, pemakaian air/listrik, dan tarif PLN. |
| `plots` | Daftar petak lahan per akun (kode, nama petak, jenis tanaman, kelembapan terkini, status pompa petak). |
| `schedules` | Jadwal penyiraman harian per akun (label, target petak, jam WIB, durasi, opsi tunda hujan, status aktif). |
| `moisture_history` | Riwayat kelembapan harian (unik per `user_id` + `day_date`) untuk grafik 14 hari. |
| `activity_logs` | Catatan seluruh aktivitas sistem (pompa, tandon, listrik, jadwal, petak, cuaca, profil). |

### Struktur Folder Proyek

```text
├── index.html                  # Halaman Dashboard & seluruh sub-halaman (SPA + Clean URL)
├── login.html                  # Halaman Masuk, Daftar, Verifikasi OTP & Lupa Sandi
├── app.js                      # Logika Dashboard, Simulasi, Cuaca, Grafik, Laporan & Panel Admin
├── login.js                    # Logika Autentikasi, OTP & Indikator Kekuatan Kata Sandi
├── styles.css                  # Gaya kustom, slider, animasi toast & layout Cetak/PDF
├── favicon.svg                 # Ikon tab browser AgroCare
├── server.js                   # Server lokal Node.js + SQLite (zero dependency)
├── build-static.js             # Generator folder public/ & aturan _redirects untuk Netlify
├── netlify.toml                # Konfigurasi build, functions & Clean URL redirects Netlify
├── lib/
│   ├── auth.mjs                # Hashing scrypt, validasi sandi, token HMAC-SHA256 & requireAdmin
│   ├── brevo.mjs               # Pengiriman email OTP verifikasi & reset sandi via Brevo API
│   └── dashboard.mjs           # Seeding awal & snapshot dashboard PostgreSQL
└── netlify/
    ├── database/migrations/    # 6 file migrasi SQL berurutan (PostgreSQL)
    └── functions/              # 13 endpoint REST API serverless
```

---

## Cara Menjalankan di Lokal

### Prasyarat
- **Node.js versi 22.5 atau lebih baru** (disarankan **Node.js 24 LTS**, karena server lokal memakai modul bawaan `node:sqlite`).

### Langkah Menjalankan
1. **Clone repository:**
   ```bash
   git clone https://github.com/NajibFnda/MPTI-smart-irrigation.git
   cd MPTI-smart-irrigation
   ```
2. **Buat file `.env` dari `.env.example`:**
   ```bash
   cp .env.example .env
   ```
   Isi `BREVO_API_KEY`, `BREVO_SENDER_EMAIL`, `BREVO_SENDER_NAME=AgroCare`, dan `SESSION_SECRET` di dalam `.env` agar pengiriman OTP email dapat berjalan.
3. **Jalankan server lokal:**
   ```bash
   node server.js
   ```
   *(Tidak wajib menjalankan `npm install` untuk sekadar menjalankan server lokal karena `server.js` tidak memakai dependency eksternal).*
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

Sesuai batasan ruang lingkup proyek, **AgroCare** berfokus pada aplikasi web full-stack, integrasi cuaca & email OTP nyata, manajemen data persisten, dan simulasi sensor/otomatisasi tanpa ketergantungan perangkat keras IoT fisik. Struktur REST API dirancang modular sehingga siap menerima data sensor mikrokontroler (seperti ESP32) di tahap pengembangan berikutnya.
