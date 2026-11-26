# Database PEMIRA POLMED 2026

PostgreSQL 14+ (diuji pada PostgreSQL 17 via PGlite). Mengikuti *Panduan Lengkap Perancangan Website Pemira Polmed* (bab 4, 5, 16)
dengan **revisi alur login: cukup NIM**.

## Apa yang berubah dari panduan

| Panduan awal | Revisi ini | Alasan |
|---|---|---|
| Login NIM + tanggal lahir + kode verifikasi/OTP | **NIM saja → langsung memilih** | Ringan untuk ±8.000 mahasiswa dan pengawas |
| `otp_challenges`, kontak terverifikasi di `students` | Dihapus. Diganti `voter_sessions` (sesi sekali jalan) dan `auth_attempts` (rate limit) | OTP tidak dipakai; data pribadi yang tidak perlu tidak disimpan |
| `students.birth_date` | Tidak ada | Minimisasi data |
| NIM yang sudah memilih | **Terkunci otomatis oleh database** (`VOTED`, tidak bisa dibuka lagi, bahkan lewat SQL langsung) | Permintaan panitia |
| Pengawasan fisik | Tabel baru `supervision_sessions` (kelas luring/daring) dan `ink_marks` (tinta jari) | BAWASRA keliling kelas, beri tinta |
| — | Satu NIM hanya satu sesi aktif; rate limit; opsi kode sesi kelas | Mencegah NIM dipakai orang iseng |

## Pasang

```bash
createdb pemira
psql pemira -v ON_ERROR_STOP=1 -f 01_schema.sql
psql pemira -v ON_ERROR_STOP=1 -f 02_functions.sql
psql pemira -v ON_ERROR_STOP=1 -f 03_seed_reference.sql        # demo: prodi, paslon, jadwal, akun petugas
psql pemira -v ON_ERROR_STOP=1 -f 04_seed_demo_students.sql    # demo: 7 mahasiswa
psql pemira -v ON_ERROR_STOP=1 -f 05_seed_dummy_dpt_8000.sql    # opsional: ±8.000 NIM dummy untuk uji beban
# 06_app_access.sql: akun LOGIN backend + view/fungsi petugas (kata sandi lewat variabel psql, lihat header file)
psql pemira -v ON_ERROR_STOP=1 -f 07_perbaikan_verifikasi.sql  # WAJIB: perbaikan alur verifikasi (lihat header file)
psql pemira -v ON_ERROR_STOP=1 -f 08_perbaikan_dan_demo.sql    # Perbaikan view hierarki & fungsi kendali simulasi
psql pemira -v ON_ERROR_STOP=1 -f 09_hasil_per_jurusan.sql     # Ruang hasil per jurusan & token akses saksi/pembina
```

**Sudah punya database 01–06?** Jalankan `07`, `08`, dan `09` secara berurutan. Skrip bersifat idempoten (aman dijalankan berulang kali). Backup dulu (`pg_dump`).

Untuk produksi **jangan** jalankan 03–05 apa adanya: isi prodi/kelas/DPT dari SIAKAD lewat `api.validate_dpt_import` → `api.commit_dpt_import`,
dan ganti semua kata sandi petugas. Buat akun LOGIN untuk tiap backend lalu `GRANT pemira_voter_api | pemira_public_api | pemira_staff_api` kepadanya.

Uji otomatis (termasuk bagian [12b] untuk alur verifikasi; belum dijalankan setelah 07 ditambahkan — jalankan sebelum dipakai): `cd tests && npm install && npm test`.

## Tiga schema = pemisahan identitas dan pilihan

```
core        master akademik, Pemira, paslon, petugas+izin, audit, pengaduan, anomali
identity    students, voter_eligibility (hak pilih/NIM terkunci), voter_sessions, auth_attempts,
            supervision_sessions, ink_marks, impor & perubahan DPT, tiket koreksi   ← tahu SIAPA
ballotbox   anonymous_tokens, ballots, tally_runs, tally_results                      ← tahu PILIHAN
api         fungsi dan view yang boleh dipakai aplikasi
```

`ballotbox` tidak punya foreign key atau kolom ke `identity`. Waktu surat suara dibulatkan ke jam, id-nya acak, dan kode tanda terima
hanya disimpan sebagai hash (kode asli hanya dipegang pemilih). Peran aplikasi tidak punya `SELECT` ke tabel mana pun, hanya ke `api.*`.

```mermaid
erDiagram
  elections ||--o{ voter_eligibility : "DPT"
  students  ||--o{ voter_eligibility : ""
  study_programs ||--o{ students : ""
  classes ||--o{ students : ""
  voter_eligibility ||--o{ voter_sessions : "maks 1 ACTIVE"
  voter_eligibility ||--o| ink_marks : "setelah VOTED"
  supervision_sessions ||--o{ voter_sessions : ""
  supervision_sessions ||--o{ ink_marks : ""
  elections ||--o{ candidate_tickets : ""
  candidate_tickets ||--o{ candidates : "ketua+wakil"
  elections ||--o{ ballots : "tanpa tautan ke pemilih"
  candidate_tickets ||--o{ ballots : ""
  elections ||--o{ tally_runs : ""
  tally_runs ||--o{ tally_results : ""
  users }o--o{ roles : "user_roles"
  roles }o--o{ permissions : "role_permissions"
  users ||--o{ audit_logs : ""
```

## Cara kerja alur pemilih

1. `api.login_nim(election, nim, device_hash, ip_hash, [kode_sesi])` memeriksa jadwal → format NIM → rate limit → DPT → status hak pilih,
   lalu membuat sesi 10 menit. Hasil: `OK`, `NOT_FOUND`, `NOT_ELIGIBLE`, **`ALREADY_VOTED`** (NIM terkunci), `SESSION_ACTIVE`,
   `RATE_LIMITED`, `NOT_OPEN`, `CLOSED`, `INVALID_FORMAT`, `SESSION_CODE_INVALID`, `WRONG_CLASS`.
2. Mahasiswa melihat paslon (`api.v_candidates_public`) dan memilih.
3. `api.cast_vote(token_sesi, paslon)` dalam **satu transaksi**: kunci baris hak pilih → ubah ke `VOTED` → simpan ballot anonim → tutup sesi.
   Klik ganda atau dua tab: yang kedua menerima `ALREADY_VOTED`. Mengembalikan kode tanda terima sekali saja.
4. Di lapangan: BAWASRA memakai `api.bawasra_lookup` (cek sudah memilih?) lalu `api.mark_ink`. Tinta ditolak (`NOT_VOTED`) bila mahasiswa belum memilih.
   Kelas daring ditandai `DARING` dan tidak diberi tinta. `api.v_ink_pending` menampilkan yang sudah memilih tetapi belum bertinta.

## Pemetaan endpoint ke fungsi

| Endpoint (panduan bab 8) | Database |
|---|---|
| `POST /api/auth/login-nim` (pengganti request-otp + verify-otp) | `api.login_nim` |
| `POST /api/auth/logout` | `api.logout` |
| `GET /api/candidates` | `api.v_candidates_public` |
| `POST /api/vote/cast` | `api.cast_vote` |
| `GET /api/vote/receipt` | `api.verify_receipt` (hanya membuktikan ballot ada, tanpa pilihan) |
| `GET /api/public/statistics`, `/results` | `api.v_turnout`, `v_turnout_by_prodi`, `v_turnout_hourly`, `v_public_results` (hasil baru muncul setelah disahkan) |
| `POST /api/staff/login` | `api.staff_login` (kunci 15 menit setelah 5 gagal) |
| `GET /api/bawasra/turnout`, `/voters` | `api.v_class_progress`, `api.v_voter_status`, `api.v_ink_pending` |
| `POST /api/bawasra/sessions`, `/ink`, `/release` | `api.start_supervision_session`, `mark_ink`, `release_voter_session` |
| `POST /api/kpum/dpt/import` | `api.validate_dpt_import` → `api.commit_dpt_import`, `api.freeze_dpt`, `api.request_dpt_change`/`approve_dpt_change` |
| `POST /api/kpum/elections` | `api.set_election_status`, `api.tick` (jalankan tiap menit) |
| Rekap dan berita acara | `api.run_tally` → `api.certify_results` (pengesah harus orang berbeda dari yang menjalankan rekap) |

Backend menyimpan token sesi di cookie `HttpOnly; Secure; SameSite=Strict`, menghitung `device_hash`/`ip_hash` (mis. HMAC), dan meneruskan `user_id` petugas yang sudah terautentikasi ke fungsi staff.

## Keputusan yang perlu panitia ambil

- **Login NIM-saja punya risiko bawaan.** NIM bukan rahasia; siapa pun yang tahu NIM teman bisa memilih atas namanya, dan suara yang sudah masuk **tidak bisa ditarik**
  (sistem sengaja tidak tahu suara itu milik siapa). Yang mengurangi risikonya: pengawasan BAWASRA di kelas, satu sesi aktif per NIM, rate limit, dan tinta.
  Untuk **kelas daring** yang tidak bisa dijaga fisik, sangat disarankan `UPDATE core.elections SET require_session_code = true;`: BAWASRA membuka sesi kelas
  dan membagikan kode 6 karakter di ruang rapat, sehingga NIM saja tidak cukup dari luar kelas.
- Kebijakan bila mahasiswa melapor "NIM saya sudah dipakai": BAWASRA mencatat sebagai pengaduan dan anomali (`NIM_DIPAKAI_ORANG_LAIN`). Suara tidak bisa dibatalkan.
- Aturan Pemira harus mengizinkan pemungutan online dan mengatur kuorum, penghitungan, dan retensi data (panduan bab 2 dan 19).
- Ambang statistik kelompok kecil (`min_group_size_public`, bawaan 10) dan masa sesi (`session_ttl_minutes`, bawaan 10) ada di tabel `elections`.

- **Verifikasi jarak jauh (jalur susulan) — metode resmi belum ditetapkan.** Sistem hanya mewajibkan KPUM menulis *dasar pemeriksaan identitas* saat menyetujui (masuk audit log);
  cara pemeriksaannya (video call, konfirmasi dosen/pembimbing, dll.) harus diputuskan KPUM/kampus. Pengajuan dapat dilakukan siapa pun yang tahu NIM, sehingga pemeriksaan KPUM itulah satu-satunya pengaman.
- Pemilih jalur susulan yang disetujui **dikecualikan dari kode sesi kelas** (mereka tidak di kelas) dan suaranya dicatat berkanal `DARING`. Pastikan KPUM setuju dengan pengecualian ini.
- Nama jurusan/prodi di `03_seed_reference.sql` adalah data awal; **cocokkan dengan data resmi kampus/DPT** sebelum produksi (contoh di prompt menyebut prodi MI, sedangkan seed memuat 'TK').

## Batas hasil uji

Uji berjalan di PGlite (PostgreSQL 17 dalam WASM, satu koneksi): alur login/vote, double-vote berurutan, izin per-peran, immutability, rate limit, impor DPT, rekap, dan pengesahan lulus.
**Belum diuji:** beban dan kondisi balapan dari banyak koneksi paralel pada PostgreSQL server. Penguncian baris (`SELECT … FOR UPDATE`) dirancang untuk itu, tetapi lakukan load test
(panduan bab 11.2 dan 12.1) pada staging sebelum dipakai resmi. Desain token anonim dan kerahasiaan suara juga sebaiknya ditinjau pihak independen (panduan 12.2).
Pemisahan 3 schema di satu database melindungi dari kesalahan aplikasi, tidak dari DBA/superuser yang berniat jahat; untuk risiko itu pertimbangkan database terpisah (panduan 3.2).

## Akun demo (hanya seed 03)

`kpum / Kpum#2026` (Ketua), `kpum_opr / Operator#2026` (impor DPT, rekap), `bawasra / Bawasra#2026`, `admin / Admin#2026` (tanpa akses data pemilih).
