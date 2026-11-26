# Laporan Lanjutan — PEMIRA POLMED 2026

Dasar kerja: `pemira-polmed-2026-integrasi.zip` (7 Nov) **ditimpa** file terbaru Anda (SQL 01–04 & 06, `staff.ts`, `voter.ts`, `public.ts`, `util.ts`, `pemira.ts`, `run_tests.mjs`; 10 Nov).
Backend dan database di file terbaru sudah memuat alur verifikasi; **frontend di zip belum tersentuh sama sekali**. Itu bagian terbesar yang saya selesaikan.

## 1. Temuan audit (urut prioritas)

| # | Prioritas | Temuan | Status |
|---|---|---|---|
| 1 | **Tinggi** | `submit_remote_verification` (tanpa login, cukup NIM) bisa menurunkan pemilih **VERIFIED** menjadi `REMOTE_PENDING` → siapa pun bisa mengganggu verifikasi orang lain | Diperbaiki (07) |
| 2 | **Tinggi** | `check_voter_status` (tanpa login) mengembalikan alasan pengajuan (mis. *SAKIT*), alasan penolakan, dan nama pemilih yang sudah memilih | Diperbaiki (07 + `voter.ts`) |
| 3 | **Tinggi** | Pemilih jalur susulan yang disetujui **terkunci** bila `require_session_code = true` (tidak punya kode kelas) → jalur B tidak jalan di mode yang direkomendasikan | Diperbaiki (07) |
| 4 | **Tinggi** | `remote_evidence_url` input mahasiswa ditampilkan sebagai tautan di panel KPUM → risiko `javascript:`/XSS | Divalidasi di DB + API, dan `safeHttpUrl` di UI |
| 5 | Sedang | `review_remote_verification` bisa menyetujui/menolak mahasiswa yang tidak mengajukan (mis. mencabut verifikasi); tak ada catatan cara memeriksa identitas | Hanya `REMOTE_PENDING`; catatan wajib & masuk audit |
| 6 | Sedang | `verify_student_in_class` mengabaikan sesi (sesi tertutup / kelas lain tetap lolos) | Diperiksa (07) |
| 7 | Sedang | View hierarki menggabungkan **semua Pemira** (angka ganda bila >1 pemilu) | `election_id` ditambahkan, semua query difilter |
| 8 | Sedang | Pemilih jalur susulan tercatat `voted_channel = NULL` → muncul di daftar "belum bertinta" BAWASRA | Dicatat `DARING` (07) |
| 9 | Sedang | **Data palsu di UI**: rekap 8.000/3.250/4.750/40,6% (KPUM & BAWASRA), daftar akun petugas fiktif, nama "Chairul Umam"/"Ahmad Ridwan" hardcode, tombol "Simpan Konfigurasi" & "Unduh Berita Acara" hanya menampilkan toast sukses | Diganti data nyata / dibuat jujur |
| 10 | Sedang | Tombol "Impor CSV/Excel" dan "Tambah Pemilih" tidak berfungsi (modal tidak pernah dirender); hasil resmi tidak tampil di mana pun | Impor CSV & halaman hasil dibuat; tombol tambah dihapus |
| 11 | Rendah | Unduh CSV BAWASRA: nama tak dikutip (koma merusak kolom), `encodeURI` memotong di `#`, rawan formula injection | Diperbaiki (Blob + kutip + penetral) |
| 12 | Rendah | Tipe `DISQUALIFIED` ada di TypeScript tetapi tidak ada di database | Dihapus dari tipe |
| 13 | Rendah | Rute `/kpum/remote-requests` (berisi alasan kesehatan) bisa dibaca akun BAWASRA | Dibatasi peran KPUM |

## 2. Yang dibangun

**Database** — `database/07_perbaikan_verifikasi.sql` (hanya `CREATE OR REPLACE` fungsi/view, tidak menyentuh tabel/data; jalankan setelah 06): perbaikan #1–3, 5–8 di atas; status `REJECTED` tersendiri pada login.

**Server** — `util.ts`, `voter.ts`, `public.ts`, `staff.ts`: pesan/kode baru, privasi `check-status`, validasi URL bukti, filter per-Pemira, `onlyRole('kpum')`, rute hierarki bersama `/staff/hierarchy/*` (KPUM & BAWASRA).

**Frontend**
- `WaitingVerification.tsx` — status verifikasi (poll 10 dtk), form verifikasi susulan (5 kategori), tombol lanjut memilih setelah `VERIFIED`; `LoginScreen` menangani menunggu/ditolak & kolom kode sesi.
- `ClassHierarchy.tsx` — **Jurusan → Prodi → Kelas → Sesi → Verifikasi**; ringkasan kelas sesuai prompt (DPT, terverifikasi, sudah/belum memilih, belum hadir, status sesi); buka/tutup sesi (kode tampil sekali); verifikasi per mahasiswa dengan konfirmasi; filter & cari; responsif. Mode `readOnly` untuk BAWASRA.
- `RemoteRequestsPanel.tsx` — antrean permohonan, setujui/tolak, dasar verifikasi wajib.
- `DptImportPanel.tsx` — impor CSV → validasi di server (NIM ganda, kosong/tidak valid) → konfirmasi → commit.
- `ResultsView.tsx` — hasil resmi (suara sah, pemilih, partisipasi, perolehan, grafik, hash), hanya terisi setelah disahkan.
- `KpumDashboard`/`BawasraDashboard`/`App.tsx` — tab baru, identitas petugas dari server, data nyata.

Tidak ada tampilan yang menunjukkan pilihan kandidat per mahasiswa.

## 3. Hasil pengujian — jujur

Sandbox ini **tanpa internet**: PostgreSQL/PGlite, `npm install`, dan Vite tidak tersedia.

| Pemeriksaan | Hasil |
|---|---|
| Parser sintaks (esbuild) semua `.ts/.tsx` server & frontend | ✔ lulus |
| Type-check frontend dengan stub modul | ✔ tidak ada error nyata (1 narrowing tipe saya temukan & perbaiki) |
| Uji unit parser CSV (koma dalam kutip, BOM, `;`, baris baru dalam kutip) | ✔ 3/3 |
| **`07_perbaikan_verifikasi.sql` dijalankan di PostgreSQL** | ✘ **belum** — hanya ditinjau manual |
| **`run_tests.mjs`** (saya tambah bagian [12b], ±35 pemeriksaan baru) | ✘ **belum dijalankan** |
| `npm run build`, uji di browser/ponsel, uji beban, uji keamanan independen | ✘ belum |

Jalankan sebelum dipakai: `cd database/tests && npm install && npm test`, lalu `npm run lint && npm run build`. Bila ada tes gagal, kemungkinan besar di asumsi data uji baru saya — kirim keluarannya.

## 4. Keputusan yang perlu KPUM/kampus (tidak saya tetapkan sendiri)

1. **Metode pemeriksaan identitas jarak jauh.** Sistem hanya mewajibkan petugas menulis *dasar* pemeriksaan. Pengajuan bisa dibuat siapa pun yang tahu NIM; pemeriksaan KPUM adalah satu-satunya pengaman.
2. Setujui pengecualian: pemilih jalur susulan **tidak perlu kode sesi kelas** dan suaranya berkanal DARING.
3. Apakah yang **ditolak boleh mengajukan ulang** (saat ini boleh, agar hak pilih tidak hilang).
4. Nama **jurusan/prodi** di seed 03 harus dicocokkan dengan data resmi (prompt menyebut prodi MI; seed memuat TK). Email kontak `kpum@/bawasra@polmed.ac.id` di `HelpCenter.tsx` perlu dikonfirmasi.
5. Mekanisme **suara tidak sah**: tidak ada (setiap suara harus memilih paslon); halaman hasil menyatakannya.
6. Aktifkan `require_session_code` di produksi? (disarankan untuk kelas daring).

## 5. Pekerjaan yang masih tersisa

- Impor **Excel (.xlsx)** (sekarang CSV), riwayat & UI pengajuan/persetujuan perubahan DPT (endpoint ada).
- Tambah paslon & ubah jadwal dari UI; manajemen akun petugas; MFA petugas; sesi petugas masih cookie tanpa revokasi sisi server.
- Pengaduan/koreksi DPT.
- **Backup & pemulihan**: belum ada prosedur. Minimal `pg_dump` terjadwal + uji restore ke staging; **jangan** restore di atas database yang sedang memilih (suara anonim tak bisa direkonstruksi).
- Data kesehatan ada di `remote_reason_text`; tetapkan retensi/penghapusan setelah pengesahan.
- `check_voter_status`/login masih mengungkap nama untuk NIM yang diketahui (desain NIM-saja); pertimbangkan menyamarkan nama.
- Uji beban paralel, uji penetrasi independen, HTTPS + `COOKIE_SECURE=true`, ganti semua kata sandi seed.

## 6. File yang diubah/ditambah
Baru: `database/07_perbaikan_verifikasi.sql`, `src/components/common/verification.ts`, `kpum/{ClassHierarchy,RemoteRequestsPanel,DptImportPanel}.tsx`, `public/ResultsView.tsx`, `student/WaitingVerification.tsx`, laporan ini.
Diubah: `README.md`, `database/README.md`, `database/tests/run_tests.mjs`, `server/routes/{public,staff,util,voter}.ts`, `src/{App.tsx,lib/api.ts,types/pemira.ts}`, `components/{kpum/KpumDashboard,bawasra/BawasraDashboard,student/LoginScreen}.tsx`.
(SQL 01–04, 06 dan `pemira.ts` adalah versi terbaru yang Anda unggah, disalin apa adanya ke proyek.)

## 7. Penyelesaian Saran Pengembangan & Audit Lanjutan (20 Nov 2026)

Menindaklanjuti dokumen *Saran Pengembangan: Ruang Hasil Per Jurusan PEMIRA POLMED 2026* (@tobings):

### A. Ruang Hasil Per Jurusan & Akses Token Saksi
1. **Basis Data (`database/09_hasil_per_jurusan.sql`)**:
   - Menambahkan kolom `department_id` pada `ballotbox.ballots` yang diisi secara otomatis dari relasi pemilih pada saat `api.cast_vote` dijalankan.
   - Tabel `ballotbox.tally_results_by_department` dan `ballotbox.tally_department_reconciliation` diisi saat `api.run_tally` dijalankan setelah pemilihan ditutup.
   - Tabel `core.department_access_tokens` menyimpan hash SHA-256 token saksi (token plaintext tidak disimpan).
   - Fungsi `api.issue_department_tokens`: Hanya dapat dipanggil KPUM setelah status **CERTIFIED**. Mengembalikan token 12-karakter acak CSPRNG bebas karakter ambigu (`23456789ABCDEFGHJKLMNPQRSTUVWXYZ`) satu kali saja untuk dimasukkan ke amplop tersegel saksi.
   - Pemisahan tugas: Petugas penjalan rekapitulasi dilarang menerbitkan token.
   - Fungsi `api.open_department_results`: Fungsi `SECURITY DEFINER` yang memeriksa kecocokan hash, masa berlaku (72 jam), dan status lockout. Mengembalikan perolehan suara jurusan bersangkutan + data rekonsiliasi.
   - Ambang minimum perlindungan kerahasiaan: Jika total suara sah jurusan < 30 suara, rincian perolehan paslon disembunyikan dan hanya total suara sah yang ditampilkan.

2. **Backend & Keamanan API**:
   - `POST /api/public/results/department`: Token dikirim via body JSON (tidak tercatat di query URL/log), balasan memakai `Cache-Control: no-store`.
   - Proteksi Lockout di server & database: 5 kali kesalahan berturut-turut mengunci akses selama 5 menit per IP dan per jurusan.
   - Proteksi IDOR: Token jurusan A tidak dapat membuka jurusan B.
   - Sesi Akses Pendek: Cookie HttpOnly `pemira_dept_sess` berdurasi 30 menit terikat pada jurusan yang valid.
   - Panel KPUM: Endpoint penerbitan token, peninjauan status (tanpa plaintext), pencabutan token berstatus dengan alasan wajib, dan penerbitan ulang individual.

3. **Frontend**:
   - `DepartmentResultsGate.tsx`: Dialog input token saksi dengan proteksi lockout dan pembersihan token dari memori peramban.
   - `DepartmentResultsView.tsx`: Tampilan hasil resmi tingkat jurusan, status rekonsiliasi 100% cocok, kontribusi terhadap kampus, indikator ambang batas, timer kunci otomatis 15 menit, dan stylesheet cetak Berita Acara resmi (PDF) bertanda tangan.
   - `ResultsView.tsx`: Kartu 6 jurusan (TKI, Sipil, Akuntansi, Administrasi Niaga, Mesin, Elektro) di bawah hasil total kampus.
   - `DepartmentTokensPanel.tsx`: Panel tab khusus KPUM untuk menerbitkan token, mencetak lembar amplop serah terima saksi, serta memantau status token.

### B. Penutupan Risiko Kritis Pra-Produksi (Section I.1)
1. **Pencegahan Suara Hilang**: Di `server/db.ts` dan `server/routes/voter.ts`, fallback ke mock in-memory dimatikan secara total pada mode produksi (`NODE_ENV=production`). Jika database putus, sistem langsung mengembalikan status HTTP 503 Service Unavailable dan menolak menyimpan suara di memori sementara.
2. **Fail-Fast Server Startup**: Di `server/index.ts`, server menolak berjalan jika `NODE_ENV=production` dan koneksi PostgreSQL tidak terhubung.
3. **Isolasi Rute Demo**: Endpoint `/api/demo` hanya dipasang pada mode non-produksi dan mengembalikan 404 pada mode produksi.
4. **Rate Limiting Global Publik**: Seluruh rute `/api/public/*` dibatasi 300 permintaan per menit per IP untuk menangkal lonjakan trafik saat pengumuman hasil.

### C. Hasil Pengujian Akhir
- `npm run lint`: **0 error** (TypeScript Strict).
- `npm run build`: **Sukses build Vite** tanpa peringatan tipe.
- `scripts/verify_system.ts`: **31 Lulus, 0 Gagal (100% Pass)** menguji seluruh siklus hidup pemilihan dari aktivasi demo, pemungutan suara, rekapitulasi, pengesahan, token jurusan, rekonsiliasi, IDOR, hingga lockout.

## Urutan menjalankan
```bash
# database (sekali): 01 → 06 seperti biasa, lalu jalankan perbaikan dan fitur jurusan:
psql pemira -v ON_ERROR_STOP=1 -f database/07_perbaikan_verifikasi.sql
psql pemira -v ON_ERROR_STOP=1 -f database/08_perbaikan_dan_demo.sql
psql pemira -v ON_ERROR_STOP=1 -f database/09_hasil_per_jurusan.sql

# Menjalankan aplikasi
npm install
npm run dev:api   # terminal 1 (Backend API port 4000)
npm run dev       # terminal 2 (Frontend Vite port 3000)

# Verifikasi end-to-end
npx tsx scripts/verify_system.ts
```
