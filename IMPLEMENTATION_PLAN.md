# Pemeriksaan Alur, Status Planning & Rencana Perbaikan Pra-Peluncuran — PEMIRA POLMED 2026

## Ringkasan Tujuan & Kondisi Saat Ini

Proyek **PEMIRA POLMED 2026** adalah sistem e-voting Pemilihan Raya Mahasiswa Politeknik Negeri Medan dengan arsitektur:
- **Frontend**: React 19 + Vite 8 + Tailwind CSS 4 + Motion (`src/`)
- **Backend API**: Node.js Express + TypeScript (`server/`) dengan 3 pool database berhak akses minimum (`voterPool`, `publicPool`, `staffPool`) + `mockDb` in-memory failover untuk mode pengembangan.
- **Database**: PostgreSQL dengan pemisahan 4 skema (`core`, `identity`, `ballotbox`, `api`) melalui skrip migrasi `database/01_schema.sql` hingga `database/10_perbaikan_pra_launch.sql`.

Berdasarkan pemeriksaan kode aktual terhadap seluruh lapisan (**Database SQL → Express API → MockDB → Frontend UI → Scripts & Docs**), alur utama e-voting sudah terbangun lengkap, namun ditemukan **6 kesenjangan teknis** antara skrip SQL terbaru (`09` & `10`), `server/routes/*`, `server/mockDb.ts`, `src/components/help/HelpCenter.tsx`, dan dokumentasi/lingkungan lokal.

---

## Peta Alur Program (Berdasarkan Kode Aktual)

### 1. Alur Pemilih (Mahasiswa) & Verifikasi Dua Jalur

```mermaid
sequenceDiagram
    autonumber
    actor M as "Mahasiswa"
    participant UI as "Frontend (LoginScreen / WaitingVerification)"
    participant API as "Express (/api/auth/*, /api/vote/*)"
    participant DB as "PostgreSQL (api.*)"

    M->>UI: "Input NIM (8-12 digit) [+ Kode Sesi opsional]"
    UI->>API: "POST /api/auth/login-nim"
    API->>DB: "api.login_nim(election, nim, device_hash, ip_hash, code)"
    alt "Status VOTED"
        DB-->>API: "ALREADY_VOTED"
        API-->>UI: "409 ALREADY_VOTED (tanpa nama pemilih)"
        UI-->>M: "Tampil VotedStatusView (NIM terkunci)"
    else "Status UNVERIFIED / REMOTE_PENDING / REJECTED"
        DB-->>API: "WAITING_VERIFICATION / REMOTE_SUBMITTED / REJECTED"
        API-->>UI: "200 + data ringkas mahasiswa"
        UI-->>M: "Tampil WaitingVerification (polling 15 dtk via POST /api/auth/check-status)"
        M->>UI: "Opsional: Ajukan Verifikasi Susulan (Jalur B)"
        UI->>API: "POST /api/voter/remote-request"
        API->>DB: "api.submit_remote_verification"
    else "Status VERIFIED (dan lulus cek kode sesi jika aktif)"
        DB-->>API: "OK + session_token (TTL 10 menit)"
        API-->>UI: "Set cookie HttpOnly pemira_vs + 200 OK"
        UI-->>M: "StepCandidateSelection -> StepVoteConfirmation"
        M->>UI: "Konfirmasi Pilih Paslon"
        UI->>API: "POST /api/vote/cast"
        API->>DB: "api.cast_vote (1 transaksi atomik: kunci NIM + simpan ballot anonim + department_id)"
        DB-->>API: "OK + receipt_code (PMR-XXXX-XXXX)"
        API-->>UI: "Hapus cookie pemira_vs + 200 OK"
        UI-->>M: "StepSuccessVote (Tanda terima anonim)"
    end
```

### 2. Alur Panitia (KPUM & BAWASRA) serta Ruang Hasil Per Jurusan

```mermaid
flowchart LR
    subgraph PraPemilihan["1. Persiapan KPUM"]
        A["Impor DPT Excel/CSV<br/>(DptImportPanel -> /kpum/dpt/import)"] --> B["Bekukan DPT<br/>(/kpum/dpt/freeze)"]
        B --> C["Kelola Paslon & Jadwal<br/>(/kpum/candidates, /kpum/schedule)"]
        C --> D["Buka Pemilihan OPEN<br/>(/kpum/election/status)"]
    end

    subgraph HariPemilihan["2. Hari Pemilihan"]
        E["KPUM Buka Sesi Kelas & Verifikasi KTM<br/>(ClassHierarchy -> /kpum/verify-student)"]
        F["KPUM Tinjau Susulan Daring<br/>(RemoteRequestsPanel -> /kpum/review-remote)"]
        G["BAWASRA Cek Status, Tinta Jari & Lepas Sesi<br/>(FieldDesk -> /bawasra/lookup, /ink, /release)"]
    end

    subgraph PascaPemilihan["3. Rekap, Pengesahan & Token Jurusan"]
        H["Tutup Pemilihan CLOSED<br/>(TallyPanel)"] --> I["Petugas A: Jalankan Rekap<br/>(api.run_tally)"]
        I --> J["Petugas B: Sahkan Hasil<br/>(api.certify_results -> CERTIFIED)"]
        J --> K["Hasil Kampus Publik Terbuka<br/>(ResultsView)"]
        J --> L["KPUM Non-Penghitung Terbitkan Token Jurusan<br/>(DepartmentTokensPanel -> api.issue_department_tokens)"]
        L --> M["Saksi Buka Hasil Jurusan<br/>(DepartmentResultsGate -> POST /api/public/results/department)"]
    end

    D --> E
    D --> F
    D --> G
    E --> H
    F --> H
```

---

## Status Planning Saat Ini (Terlaksana vs. Tersisa)

Merujuk pada [README.md](./README.md), [database/README.md](./database/README.md), dan [LAPORAN_AUDIT_DAN_PENGUJIAN.md](./LAPORAN_AUDIT_DAN_PENGUJIAN.md):

| Area Perencanaan | Status di Kode | Catatan Hasil Cek |
|---|---|---|
| Arsitektur 3-Schema & Single-Vote Atomik | **Selesai** | `01_schema.sql`, `02_functions.sql`, `07_perbaikan_verifikasi.sql`, `09_hasil_per_jurusan.sql`. |
| Login NIM-saja + Verifikasi Dua Jalur | **Selesai** | Jalur Kelas (`CLASS_PRESENCE`) & Jalur Susulan (`REMOTE_REQUEST` / `DARING`). |
| Impor DPT Excel (`.xlsx/.xls`) & CSV | **Selesai** | `DptImportPanel.tsx` sudah mendukung `xlsx` + validasi 2 tahap di DB. |
| Manajemen Paslon, Jadwal, Pengumuman, & Perubahan DPT 2-Orang | **Selesai (SQL & UI)** | `08_perbaikan_dan_demo.sql`, `10_perbaikan_pra_launch.sql`, `KpumDashboard.tsx`. |
| Ruang Hasil Per Jurusan & Token Saksi | **Ada Bug di PostgreSQL View** | `api.v_departments_summary` di `08` belum menyertakan `department_code` yang dibutuhkan `public.ts`. |
| Fitur Pra-Launch (`10_perbaikan_pra_launch.sql`) | **Belum Terintegrasi Penuh** | `core.staff_sessions` belum dipakai `security.ts`; `mockDb.ts` belum mendukung fungsi dari SQL `10`; `staff.ts` query langsung ke `core.departments`. |
| Form Pengaduan / Tiket Koreksi DPT Publik (`HelpCenter.tsx`) | **Belum Berfungsi Nyata** | Memanggil `POST /api/kpum/dpt/changes` (wajib login staf) dan menelan error `401` secara diam-diam. |
| Pengamanan Produksi (`Fail-fast`, `No-Mock`, `Rate-limit`) | **Selesai di Server** | Terimplementasi di `server/index.ts`, `server/db.ts`, `server/routes/voter.ts`. |
| Skrip Backup & Restore SHA-256 | **Selesai** | Tersedia di `scripts/backup.{ps1,sh}` dan `scripts/restore.{ps1,sh}`. |
| MFA Petugas (`mfa_enabled`) & Retensi Data Kesehatan | **Belum Dikerjakan** | `staff.ts` masih mengembalikan `501 MFA_NOT_SUPPORTED`; belum ada skrip purge `remote_reason_text` pasca-pengesahan. |
| Kesiapan Lingkungan Lokal Saat Ini | **Belum Siap Uji** | `node_modules` dan `.env` belum ada di workspace (`tsc`, `vite`, `verify_system.ts` belum bisa dijalankan). |

---

## Temuan Penting (Perlu Keputusan & Penanganan)

> [!IMPORTANT]
> **Bug Kritis PostgreSQL pada Ruang Hasil Per Jurusan (`api.v_departments_summary`)**:
> View `api.v_departments_summary` di [database/08_perbaikan_dan_demo.sql](./database/08_perbaikan_dan_demo.sql#L31-L52) hanya menghasilkan `department_id` dan `department_name`, **tanpa** `department_code`. Padahal [server/routes/public.ts](./server/routes/public.ts#L66-L90) membaca `d.department_code ?? d.code ?? ''`. Di mode `mockDb` bug ini tertutup karena `mockDb.ts` mengembalikan `department_code`, namun di PostgreSQL sungguhan seluruh kartu jurusan di halaman hasil akan memiliki kode kosong `""` dan gagal membuka gerbang token.

> [!WARNING]
> **Ketidaksinkronan Skrip `10_perbaikan_pra_launch.sql` dengan Backend & MockDB**:
> 1. `core.staff_sessions` sudah dibuat di [database/10_perbaikan_pra_launch.sql](./database/10_perbaikan_pra_launch.sql#L414-L424) untuk revokasi sesi petugas di database, namun [server/security.ts](./server/security.ts#L60-L122) dan [server/routes/staff.ts](./server/routes/staff.ts#L52-L65) masih memakai `Map` in-memory.
> 2. [server/routes/staff.ts](./server/routes/staff.ts#L408) melakukan `SELECT ... FROM core.departments` langsung lewat `staffPool` (melanggar prinsip isolasi skema di `06_app_access.sql` yang melarang `SELECT` langsung ke tabel `core.*`).
> 3. [server/routes/staff.ts](./server/routes/staff.ts#L756-L761) memetakan kode `INVALID_CREDENTIALS` dan `PASSWORD_TOO_SIMPLE`, sedangkan `api.change_staff_password` di `10_perbaikan_pra_launch.sql` mengembalikan `INVALID_OLD_PASSWORD` dan `PASSWORD_TOO_SHORT`.
> 4. [server/mockDb.ts](./server/mockDb.ts) belum mengimplementasikan 4 fungsi baru dari `10_perbaikan_pra_launch.sql` (`change_staff_password`, `create_staff_user`, `unlock_staff_user`, `unlock_department_tokens`), memiliki duplikasi handler mati (`api.run_tally`, `api.certify_results`, `api.v_tally_runs`), serta salah memotong token berformat `XXXX-XXXX-XXXX` di `open_department_results` (`token.split('-')[1]`).

> [!CAUTION]
> **Form Koreksi DPT Publik di `HelpCenter.tsx` Tidak Menyimpan Data**:
> Di [src/components/help/HelpCenter.tsx](./src/components/help/HelpCenter.tsx#L62-L69), form pengajuan koreksi DPT memanggil `api.requestDptChange()` (`POST /api/kpum/dpt/changes`) yang mensyaratkan login petugas KPUM. Karena mahasiswa belum login sebagai staf, request gagal `401`, error-nya ditangkap dan diabaikan, lalu mahasiswa tetap diberi nomor tiket fiktif `TIK-POLMED-XXXX` yang tidak pernah masuk ke KPUM.

---

## Pertanyaan Terbuka (Keputusan Panitia / Developer)

1. **Cakupan Perbaikan**: Apakah perbaikan dieksekusi sekaligus (SQL + Backend + MockDB + `HelpCenter.tsx` + `README.md`), atau difokuskan ke bug kritis PostgreSQL terlebih dahulu?
2. **Tiket Koreksi DPT Mahasiswa (`HelpCenter.tsx`)**: Apakah pengajuan tiket koreksi DPT dari mahasiswa (tanpa login staf) perlu disimpan ke tabel `identity.correction_tickets` melalui endpoint publik baru `POST /api/public/correction-tickets` (dengan rate limit ketat + panel antrean di KPUM/BAWASRA)?
3. **Kebijakan Produksi**:
   - Apakah `require_session_code` diaktifkan (`true`) secara default untuk pemilihan resmi?
   - Apakah tabel akun mahasiswa demo di [README.md](./README.md#L164-L170) diselaraskan mengikuti [src/lib/demo.ts](./src/lib/demo.ts#L14-L45) dan [database/04_seed_demo_students.sql](./database/04_seed_demo_students.sql)?

---

## Rencana Perubahan (Proposed Changes)

### 1. Database (`database/`)

#### [MODIFY] [database/10_perbaikan_pra_launch.sql](./database/10_perbaikan_pra_launch.sql) (atau buat `database/11_perbaikan_sinkronisasi.sql` jika `10` sudah pernah dijalankan di server)
- Perbarui `api.v_departments_summary` agar menyertakan `d.code AS department_code` beserta `GRANT SELECT` ke `pemira_public_api, pemira_staff_api`.
- Ubah `api.unlock_department_tokens` agar mengembalikan `TABLE (status_code text, department_code text)` atau sediakan fungsi `api.get_department_code(p_target_id uuid)` agar `server/routes/staff.ts` tidak melakukan `SELECT` langsung ke `core.departments`.
- Tambahkan fungsi sesi petugas di skema `api`: `api.create_staff_session(...)`, `api.is_staff_session_valid(...)`, `api.revoke_staff_session(...)` yang memanfaatkan tabel `core.staff_sessions`.
- (Opsional) Tambahkan `api.submit_correction_ticket(...)` dan `api.list_correction_tickets(...)` untuk tiket pengaduan mahasiswa dari `HelpCenter.tsx`.

---

### 2. Backend & Keamanan (`server/`)

#### [MODIFY] [server/routes/staff.ts](./server/routes/staff.ts) & [server/routes/util.ts](./server/routes/util.ts)
- Perbaiki mapping pesan di `POST /api/staff/change-password` agar cocok dengan nilai balik `api.change_staff_password` (`INVALID_OLD_PASSWORD` dan `PASSWORD_TOO_SHORT`).
- Ganti query langsung `SELECT d.code FROM core.departments ...` di [server/routes/staff.ts](./server/routes/staff.ts#L408) dengan pemanggilan fungsi `api.*`.
- Integrasikan pencatatan & pencabutan sesi di `core.staff_sessions` saat `POST /api/staff/login`, middleware `requireStaff`, dan `POST /api/staff/logout` (dengan fallback aman di mode mock).

#### [MODIFY] [server/mockDb.ts](./server/mockDb.ts)
- Hapus blok handler duplikat yang tidak pernah terjangkau pada `api.v_tally_runs` (baris 1023), `api.run_tally` (baris 1038), dan `api.certify_results` (baris 1073), serta pertahankan validasi status `CLOSED` dan pemisahan tugas (`started_by !== actor`).
- Tambahkan implementasi handler untuk fungsi dari `10_perbaikan_pra_launch.sql`:
  - `api.change_staff_password(`
  - `api.create_staff_user(`
  - `api.unlock_staff_user(`
  - `api.unlock_department_tokens(`
- Perbaiki normalisasi token di `api.open_department_results` (baris 1215–1216) agar menghapus semua karakter non-alfanumerik (`replace(/[^A-Z0-9]/g, '')` lalu ambil 12 karakter terakhir), menyamai perilaku PostgreSQL di [database/09_hasil_per_jurusan.sql](./database/09_hasil_per_jurusan.sql#L622-L625).

---

### 3. Frontend (`src/`)

#### [MODIFY] [src/components/help/HelpCenter.tsx](./src/components/help/HelpCenter.tsx) & [src/lib/api.ts](./src/lib/api.ts)
- Ganti pemanggilan `api.requestDptChange(...)` pada form Koreksi DPT dengan endpoint publik khusus tiket koreksi (atau tampilkan error jujur jika pengiriman gagal, alih-alih memberi kode tiket palsu saat request ditolak).

---

### 4. Dokumentasi (`README.md` & `database/README.md`)

#### [MODIFY] [README.md](./README.md) & [database/README.md](./database/README.md)
- Tambahkan langkah migrasi `database/10_perbaikan_pra_launch.sql` (dan `11` jika dibuat) ke daftar urutan wajib migrasi database.
- Selaraskan tabel "Akun Uji Mahasiswa Dummy" di [README.md](./README.md#L164-L170) dengan data aktual di [src/lib/demo.ts](./src/lib/demo.ts#L14-L45) dan [database/04_seed_demo_students.sql](./database/04_seed_demo_students.sql).

---

## Rencana Verifikasi (Verification Plan)

### Persiapan Lingkungan Uji
1. Pasang dependensi Node.js:
   ```powershell
   npm install
   ```
2. Siapkan `.env` dari `.env.example` dengan `APP_SECRET` (min. 32/64 karakter acak) serta kata sandi pool DB (`DB_VOTER_PASSWORD`, `DB_PUBLIC_PASSWORD`, `DB_STAFF_PASSWORD`).

### Automated Tests
1. Type-check & Production Build Frontend:
   ```powershell
   npm run lint
   npm run build
   ```
2. Uji End-to-End API & Alur Lengkap:
   ```powershell
   npx tsx scripts/verify_system.ts
   ```
   *(Tambahkan kasus uji baru di `scripts/verify_system.ts` untuk `change_staff_password`, `create_staff_user`, `unlock_department_tokens`, dan format token `XXXX-XXXX-XXXX`.)*
3. Uji Fungsi & Integritas Database (PGlite / PostgreSQL):
   ```powershell
   cd database/tests
   npm install
   npm test
   ```

### Manual Verification
1. Jalankan backend (`npm run dev:api`) dan frontend (`npm run dev`), lalu uji alur penuh di browser `http://localhost:3000`:
   - Login NIM `VERIFIED` (`2305092001`) → pilih paslon → konfirmasi → cek tanda terima `PMR-XXXX-XXXX` → coba login ulang (harus terkunci `ALREADY_VOTED`).
   - Login NIM `UNVERIFIED` (`2205081012`) → ajukan verifikasi susulan → login KPUM (`kpum_opr`) → setujui di tab Susulan → mahasiswa lanjut memilih.
   - Tutup pemilihan → jalankan rekap (`kpum_opr`) → sahkan (`kpum`) → terbitkan token jurusan → buka `ResultsView` → klik kartu jurusan (kode jurusan tampil & tidak kosong) → masukkan token `XXXX-XXXX-XXXX` → cek Berita Acara jurusan.
   - Uji tab Akun KPUM (buat operator baru, ganti password) dan tab BAWASRA (`FieldDesk`: cek status, tinta jari, lepas sesi).
