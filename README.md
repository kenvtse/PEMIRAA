# PEMIRA POLMED 2026 — Sistem E-Voting Pemilihan Raya Mahasiswa

Website dan sistem e-voting resmi Pemilihan Raya Mahasiswa Politeknik Negeri Medan (POLMED) 2026. Dibangun dengan arsitektur modern berstandar keamanan tinggi: **React 19 + Vite 8 + Tailwind CSS 4 + Motion** pada sisi frontend, **Node.js Express + TypeScript** pada backend API, serta **PostgreSQL** dengan pemisahan mutlak tiga skema data (`core`, `identity`, `ballotbox`).

---

## Daftar Isi
1. [Arsitektur & Prinsip Keamanan](#arsitektur--prinsip-keamanan)
2. [Persyaratan Lingkungan](#persyaratan-lingkungan)
3. [Panduan Instalasi & Migrasi Database](#panduan-instalasi--migrasi-database)
4. [Menjalankan Aplikasi](#menjalankan-aplikasi)
5. [Mode Simulasi & Akun Uji (DEMO)](#mode-simulasi--akun-uji-demo)
6. [Fitur-Fitur Sistem](#fitur-fitur-sistem)
7. [Prosedur Pencadangan & Pemulihan (Backup & Restore)](#prosedur-pencadangan--pemulihan-backup--restore)
8. [Checklist Kesiapan Produksi (Pre-Publishing)](#checklist-kesiapan-produksi-pre-publishing)

---

## Arsitektur & Prinsip Keamanan

Sistem mengacu pada prinsip **LUBER JURDIL** (Langsung, Umum, Bebas, Rahasia, Jujur, dan Adil) serta standar **OWASP Application Security Verification Standard (ASVS) 5.0.0**:

- **Pemisahan Identitas dan Suara (Three-Schema Isolation)**:
  - `core`: Master jurusan, prodi, kelas, data pemilihan, paslon, akun petugas, role/permission, dan audit log.
  - `identity`: DPT mahasiswa, hak pilih, sesi login pemilih, rate limiting, sesi kelas, dan tanda tinta fisik.
  - `ballotbox`: Kotak suara digital, token anonim, surat suara tersimpan tanpa tautan ke identitas pemilih, dan hasil rekapitulasi.
  - `api`: Schema gerbang publik yang mengisolasi akses tabel langsung melalui view dan stored procedure tersaring.
- **Single-Vote Atomic Enforcement**:
  - Penandaan hak pilih pemilih ke status `VOTED` dan penyimpanan surat suara dilakukan dalam satu transaksi atomik database (`api.cast_vote`).
  - NIM langsung terkunci dan tidak dapat memilih dua kali, sekalipun request dikirimkan bersamaan (race condition guarded by row-level locking).
- **Keamanan Sesi & Jaringan**:
  - Cookie sesi menggunakan flag `HttpOnly; Secure; SameSite=Strict`.
  - Perlindungan CSRF berbasis verifikasi origin ketat (`APP_ORIGIN` allowlist dan Host header validation).
  - CORS header terisolasi tanpa wildcard kredensial.
  - Rate limiting terhadap percobaan brute-force login NIM maupun login staf.

---

## Persyaratan Lingkungan

- **Sistem Operasi Host**: Windows 10/11 atau Linux / macOS
- **Runtime**: Node.js v20.x atau v22.x LTS, npm v10+
- **Database Server**: PostgreSQL 14+ (disarankan PostgreSQL 16/17)
- **Topologi Jaringan Pengembangan**:
  - Host Windows menjalankan Frontend (port 3000) dan Backend Express (port 4000).
  - PostgreSQL berjalan di Ubuntu VM / Server (port internal 5432).
  - SSH Tunnel menghubungkan port lokal Windows **5434** ke port VM 5432:
    ```powershell
    ssh -L 5434:127.0.0.1:5432 -p 2222 erneest@localhost
    ```

---

## Panduan Instalasi & Migrasi Database

### 1. Kloning Repository dan Pasang Dependensi
```powershell
# Di folder proyek
npm install
```

### 2. Konfigurasi Lingkungan (`.env`)
Salin berkas `.env.example` menjadi `.env`:
```powershell
cp .env.example .env
```
Pastikan variabel berikut terisi sesuai konfigurasi lingkungan Anda:
```env
PORT=4000
API_PORT=4000
APP_ORIGIN=http://localhost:3000,http://127.0.0.1:3000,http://localhost:4000,http://127.0.0.1:4000
NODE_ENV=development
APP_SECRET=ganti-dengan-kunci-rahasia-minimal-64-karakter-acak-hex
COOKIE_SECURE=false

# Konfigurasi PostgreSQL (melalui SSH Tunnel Windows port 5434)
DB_HOST=127.0.0.1
DB_PORT=5434
DB_NAME=pemira

# Kredensial Database Tiga Peran Aplikasi
DB_VOTER_PASSWORD=voter_api_secure_pass_2026
DB_PUBLIC_PASSWORD=public_api_secure_pass_2026
DB_STAFF_PASSWORD=staff_api_secure_pass_2026
```

### 3. Eksekusi Migrasi Database (Urutan Wajib)
Buka terminal di VM Ubuntu (atau via SSH) dan jalankan berkas SQL sesuai urutan kronologis berikut:

```bash
# Buat database jika belum ada
createdb -U postgres pemira

# 1. Struktur schema, tabel dasar, trigger, dan constraint
psql -U postgres -d pemira -v ON_ERROR_STOP=1 -f database/01_schema.sql

# 2. Stored functions dan bisnis logic pemungutan suara atomik
psql -U postgres -d pemira -v ON_ERROR_STOP=1 -f database/02_functions.sql

# 3. Data referensi master (jurusan, prodi, paslon, akun staf dasar)
psql -U postgres -d pemira -v ON_ERROR_STOP=1 -f database/03_seed_reference.sql

# 4. Data uji mahasiswa untuk simulasi
psql -U postgres -d pemira -v ON_ERROR_STOP=1 -f database/04_seed_demo_students.sql

# 5. (Opsional) 8.000 data DPT dummy untuk uji beban
psql -U postgres -d pemira -v ON_ERROR_STOP=1 -f database/05_seed_dummy_dpt_8000.sql

# 6. Pembuatan role & akun login PostgreSQL (pemira_voter, pemira_public, pemira_staff)
psql -U postgres -d pemira -v ON_ERROR_STOP=1 \
  -v voter_pw='voter_api_secure_pass_2026' \
  -v public_pw='public_api_secure_pass_2026' \
  -v staff_pw='staff_api_secure_pass_2026' \
  -f database/06_app_access.sql

# 7. Penyesuaian prosedur verifikasi kelas dan jalur susulan
psql -U postgres -d pemira -v ON_ERROR_STOP=1 -f database/07_perbaikan_verifikasi.sql

# 8. MASTER FIX & DEMO (Wajib): Perbaikan view election_id, kolom verifikasi, dan fungsi simulasi
psql -U postgres -d pemira -v ON_ERROR_STOP=1 -f database/08_perbaikan_dan_demo.sql
```

> **Catatan Dukungan Fallback Mandiri**: Backend Express dilengkapi dengan `mockDb` in-memory failover. Apabila VM atau SSH tunnel belum aktif, backend tetap dapat berjalan dan melayani pengujian simulasi tanpa crash.

---

## Menjalankan Aplikasi

Jalankan SSH tunnel di satu terminal, lalu buka dua terminal terpisah untuk backend dan frontend:

### Terminal 1 — SSH Tunnel (Windows PowerShell)
```powershell
ssh -L 5434:127.0.0.1:5432 -p 2222 erneest@localhost
```

### Terminal 2 — Backend Express API
```powershell
npm run dev:api
# API berjalan di http://localhost:4000
# Output mencatat: [api] PostgreSQL connected or [mock-db] Fallback active
```

### Terminal 3 — Frontend React + Vite
```powershell
npm run dev
# Web berjalan di http://localhost:3000
```

Buka peramban di **`http://localhost:3000`**.

---

## Mode Simulasi & Akun Uji (DEMO)

Pada mode pengembangan, sistem menampilkan **Banner Mode Simulasi** di bagian paling atas halaman. Banner ini memungkinkan Anda menguji seluruh siklus pemilihan raya secara mandiri:

- **Buka Pemilihan (Simulasi)**: Mengubah status pemilihan menjadi `OPEN` dan memperpanjang jadwal aktif sehingga mahasiswa dapat login dan memberikan suara.
- **Tutup Pemilihan**: Mengubah status menjadi `CLOSED` untuk menguji kondisi pemilihan selesai / terkunci.
- **Reset Data**: Mengembalikan seluruh data pemilih dummy ke kondisi awal sebelum memilih, menghapus surat suara simulasi tanpa merusak data master.

### Akun Uji Mahasiswa Dummy
Tersedia tombol isi-otomatis (quick-fill) pada layar login mahasiswa:

| NIM | Nama | Status Awal | Skenario Uji |
|---|---|---|---|
| `2305092001` | Dodi Prasetyo | `VERIFIED` | Langsung memilih calon presma & wapresma, uji tanda terima |
| `2305092002` | Ayu Lestari | `PENDING` | Menunggu verifikasi kelas (KTM) oleh operator KPUM |
| `2305092003` | Rizky Fadillah | `REMOTE_SUBMITTED` | Pengajuan verifikasi susulan (magang/sakit) untuk ditinjau KPUM |
| `2305092045` | Siti Rahma | `VOTED` | Uji penolakan login karena sudah memilih (NIM terkunci) |
| `2405032014` | Budi Santoso | `DATA_REVISION` | Uji penanganan data DPT perlu perbaikan / tiket pengaduan |

### Akun Petugas (KPUM & BAWASRA)
Klik tautan **"Petugas KPUM / BAWASRA"** di bagian bawah form login mahasiswa:

| Username | Password | Role | Kewenangan Utama |
|---|---|---|---|
| `kpum` | `Kpum#2026` | `kpum` | Ketua KPUM: Manajemen Paslon, Jadwal, Rekapitulasi Suara, Pengesahan Hasil, Audit Log |
| `kpum_opr` | `Operator#2026` | `kpum` | Operator KPUM: Verifikasi Sesi Kelas (KTM), Tinjauan Berkas Susulan, Impor DPT |
| `bawasra` | `Bawasra#2026` | `bawasra` | Pengawas: Pengawasan Real-Time, Pemantauan Kelas, Tinta Jari, Pencatatan Temuan Anomali |
| `admin` | `Admin#2026` | `admin` | Admin Teknis: Pemeliharaan Sistem, Manajemen Akun Staf, Backup & Restore |

---

## Fitur-Fitur Sistem

### 1. Alur Pemilih (Mahasiswa)
- **Login Sederhana**: Cukup memasukkan NIM terdaftar di DPT (tanpa OTP berbelit).
- **Verifikasi Dua Jalur**:
  - *Jalur Kelas (Luring)*: Verifikasi KTM di kelas saat KPUM membuka sesi kelas.
  - *Jalur Susulan (Daring)*: Upload alasan dan bukti bagi mahasiswa magang/sakit.
- **Bilik Suara Interaktif**: Menampilkan profil lengkap visi, misi, dan program kerja pasangan calon.
- **Konfirmasi Suara**: Layar tinjauan sebelum pengiriman suara untuk mencegah salah pilih.
- **Tanda Terima Digital**: Kode tanda terima unik dan anonim (`PMR-XXXX-XXXX`) dengan tombol unduh/cetak sebagai bukti sah memilih.
- **Penguncian Permanen**: Begitu suara terkirim, status hak pilih langsung terkunci. Percobaan kedua otomatis ditolak sistem.

### 2. Panel KPUM
- **Dashboard Eksekutif**: Metrik partisipasi pemilih real-time per jam dan per program studi.
- **Pendaftaran Pasangan Calon dari UI**: Formulir pendaftaran tiket paslon (nomor urut, nama ketua, nama wakil, visi, misi, foto URL) langsung tersimpan ke backend.
- **Manajemen Jadwal dari UI**: Pengaturan timeline 6 tahapan pemilihan dari antarmuka web.
- **Verifikasi & Kelas**: Buka/tutup sesi verifikasi kelas dan checklist KTM mahasiswa.
- **Persetujuan Susulan**: Tinjau alasan dan bukti mahasiswa daring, dengan catatan keputusan resmi.
- **Impor DPT Excel (.xlsx / .xls) & CSV**:
  - Parser otomatis membaca lembar kerja Excel maupun berkas teks CSV.
  - Validasi format NIM, nama, prodi, kelas, dan angkatan secara instan sebelum commit.
- **Pengajuan & Riwayat Koreksi DPT**: Tabel pengajuan perubahan data pemilih dan persetujuan panitia.
- **Rekapitulasi & Pengesahan**: Eksekusi algoritma hitung suara digital (`api.run_tally`) dan pengesahan resmi berita acara (`api.certify_results`).
- **Token Jurusan & Berita Acara Saksi**: Penerbitan token acak 12-karakter untuk ruang hasil per jurusan setelah hasil disahkan (`api.issue_department_tokens`), cetak lembar amplop tersegel serah terima saksi, pencabutan token berstatus (`api.revoke_department_token`), dan penerbitan ulang individual.
- **Daftar Akun Petugas & Peran**: Pemantauan seluruh akun staf aktif dan level hak akses.
- **Pengaturan Sistem & Parameter Keamanan**: Pengaturan simulasi, parameter audit ASVS 5.0.0, dan log aktivitas.

### 3. Panel BAWASRA
- **Pemantauan Partisipasi Independen**: Akses monitor progres per kelas, prodi, dan jurusan tanpa dapat melihat pilihan politik pemilih.
- **Pemberian Tanda Tinta Digital**: Konfirmasi fisik pemberian tinta jari mahasiswa setelah memilih.
- **Deteksi Anomali Real-Time**: Pencatatan otomatis jika terjadi percobaan login ganda atau lonjakan traffic tidak wajar.
- **Pencatatan Temuan Pengawas**: Form input catatan temuan pelanggaran resmi yang terikat ke audit trail database.

### 4. Pusat Bantuan & Pengaduan (Help Center)
- Panduan lengkap tata cara pemilihan dan FAQ kendala teknis.
- Simulasi 13 kode penanganan error sistem.
- **Form Tiket Pengaduan DPT**: Mahasiswa yang belum terdaftar atau mengalami kendala dapat mengirimkan tiket koreksi yang langsung terhubung ke sistem peninjauan KPUM.

---

## Prosedur Pencadangan & Pemulihan (Backup & Restore)

Telah disediakan skrip otomatis berstandar enterprise yang menyertakan **verifikasi checksum SHA-256** untuk menjamin keaslian dan integritas data cadangan:

### 1. Pencadangan Database (Backup)
```powershell
# Melalui Windows PowerShell (menghubungkan ke port tunnel 5434)
.\scripts\backup.ps1

# Atau dengan parameter kustom:
.\scripts\backup.ps1 -TargetDir ".\backups" -KeepDays 14
```
Hasil cadangan disimpan dalam format kompresi biner PostgreSQL (`.dump`) beserta berkas checksum integritas (`.sha256`) di folder `backups/`.

Untuk menjalankan backup langsung di dalam server Ubuntu:
```bash
chmod +x ./scripts/backup.sh
./scripts/backup.sh
```

### 2. Pemulihan Database (Restore)
Skrip pemulihan dilengkapi **proteksi pencegahan timpa database aktif** secara tidak sengaja:
```powershell
# Pulihkan ke database staging/pengujian
.\scripts\restore.ps1 -DumpFile ".\backups\pemira_pemira_20261110_220000.dump" -TargetDatabase "pemira_staging"

# Jika terpaksa memulihkan ke database utama 'pemira', sistem mewajibkan konfirmasi eksplisit:
.\scripts\restore.ps1 -DumpFile ".\backups\pemira_pemira_20261110_220000.dump" -TargetDatabase "pemira"
```

Untuk pemulihan langsung di server Ubuntu:
```bash
chmod +x ./scripts/restore.sh
./scripts/restore.sh ./backups/pemira_pemira_20261110_220000.dump pemira_staging
```

---

## Ruang Hasil Per Jurusan & Token Saksi (09_hasil_per_jurusan.sql)

Fitur ini menjawab kebutuhan transparansi rekapitulasi tingkat jurusan tanpa mengorbankan kerahasiaan pilihan individu:

1. **Hasil Kampus Tetap Terbuka Publik**: Setelah hasil disahkan (`CERTIFIED`), hasil agregat kampus tetap dapat dilihat seluruh mahasiswa tanpa token.
2. **Rincian Jurusan Terlindungi Token Acak 12-Karakter**:
   - Pemegang token: Ketua HMJ, perwakilan BAWASRA jurusan, dan dosen pembina kemahasiswaan.
   - Waktu terbit: Hanya dapat diterbitkan oleh KPUM setelah status **CERTIFIED**. Penerbit token wajib berbeda dari petugas penjalan rekap (pemisahan kewenangan).
   - Format token: 12 karakter acak CSPRNG bebas karakter ambigu (`23456789ABCDEFGHJKLMNPQRSTUVWXYZ`), dengan label awalan jurusan (misal `TKI-XXXX-XXXX`).
   - Kerahasiaan server: Token asli tidak disimpan di basis data, melainkan hanya hash SHA-256 (`digest(token, 'sha256')`).
3. **Rekonsiliasi Saksi Jurusan**:
   - Membuktikan integritas: `total_ballots` (surat suara jurusan di kotak suara) = `total_voted` (pemilih jurusan yang mencoblos). Selisih 0 membuktikan tidak ada penggelembungan suara.
   - Berita Acara per Jurusan: Nomor BA otomatis tersimpan di basis data (`BA-HASIL/PEMIRA-POLMED/2026/{CODE}`).
   - Lembar Berita Acara siap cetak / unduh PDF dengan kolom tanda tangan resmi para saksi.
4. **Perlindungan Asas Kerahasiaan (Ambang Batas Minimum)**:
   - Jika jumlah suara sah sebuah jurusan kurang dari 30 suara, rincian perolehan suara per paslon disembunyikan dan hanya menampilkan total suara sah, demi melindungi kerahasiaan pilihan pemilih pada kelompok kecil. Seluruh suara tetap terhitung sah dan terakumulasi di total kampus.
5. **Mitigasi Keamanan Siber**:
   - **IDOR Protection**: Token jurusan A tidak dapat digunakan untuk membuka jurusan B.
   - **Server-Side Lockout**: 5 kali percobaan gagal berturut-turut mengunci akses selama 5 menit per IP dan per jurusan.
   - **Cookie HttpOnly Sesi Pendek**: Akses valid membuka sesi 30 menit (terikat ke jurusan bersangkutan).
   - **Auto-Lock 15 Menit**: Sesi otomatis terkunci jika tidak ada aktivitas di layar.

---

## Pengamanan Kritis Pra-Produksi (Security Hardening)

Sesuai audit kesiapan rilis, sistem telah diperkuat dengan perlindungan berikut:
- **Matikan Mock Fallback di Mode Produksi**: Pada `NODE_ENV=production`, server menolak beralih ke mock in-memory saat koneksi database terputus. Endpoint mengembalikan HTTP 503 Service Unavailable untuk mencegah hilangnya suara pemilih pada memori sementara.
- **Fail-Fast Startup**: Server menolak start di mode produksi jika PostgreSQL belum terhubung.
- **Isolasi Rute Demo**: Endpoint `/api/demo` dinonaktifkan sepenuhnya dan mengembalikan 404 pada mode produksi.
- **Rate Limiting Global**: Rute `/api/public/*` dilindungi pembatas laju 300 permintaan/menit per IP untuk menangkal lonjakan trafik saat rilis hasil.

---

## Checklist Kesiapan Produksi (Pre-Publishing)

Sebelum meluncurkan sistem ke publik, pastikan seluruh item dalam daftar periksa berikut telah dipenuhi:

- [x] **Audit Kode & TypeScript**: `npm run lint` dan `npm run build` lulus 100% tanpa error.
- [x] **Master Database Migration**: Seluruh skrip `01` sampai `09` (`09_hasil_per_jurusan.sql`) berhasil dieksekusi di PostgreSQL tanpa kegagalan foreign key maupun view.
- [x] **Verifikasi E2E Otomatis**: Skrip `scripts/verify_system.ts` lulus 31 dari 31 uji end-to-end (termasuk voting, rekapitulasi, pengesahan, token jurusan, rekonsiliasi, IDOR, dan lockout).
- [x] **Uji Transaksi Pemungutan Suara**: Verifikasi bahwa satu akun pemilih hanya dapat mengirim satu suara dan langsung terkunci.
- [x] **Perlindungan Asas Kerahasiaan**: Pastikan tidak ada tabel, log, maupun view yang menghubungkan ID pemilih dengan pilihan paslon, serta ambang batas minimum 30 suara untuk rincian jurusan.
- [x] **Impor DPT Valid**: Data mahasiswa aktif Polmed telah diimpor dan divalidasi melalui panel KPUM.
- [ ] **Rotasi Kredensial**: Ganti kata sandi bawaan untuk:
  - Role PostgreSQL: `pemira_voter`, `pemira_public`, `pemira_staff`.
  - Akun Petugas KPUM dan BAWASRA di tabel `core.users`.
- [ ] **Sertifikat SSL/TLS (HTTPS)**: Pasang sertifikat SSL (misalnya Let's Encrypt atau Cloudflare SSL) pada domain produksi.
- [ ] **Variabel Lingkungan Produksi**:
  - `NODE_ENV=production`
  - `COOKIE_SECURE=true`
  - `APP_ORIGIN=https://pemira.polmed.ac.id` (sesuaikan dengan domain resmi kampus)
  - `APP_SECRET` diganti dengan string acak dengan entropi tinggi (minimal 64 karakter).
- [ ] **Penjadwalan Backup Otomatis**: Pasang cron job harian/per jam untuk mengeksekusi `./scripts/backup.sh` selama hari pemungutan suara.
- [x] **Gladi Bersih / Simulasi**: Pengujian simulasi end-to-end dari aktivasi, pemungutan suara, penutupan, rekapitulasi, pengesahan, hingga pembukaan ruang hasil jurusan dengan token telah selesai diuji.
