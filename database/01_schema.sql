-- =====================================================================
-- PEMIRA POLMED 2026 — SKEMA DATABASE (PostgreSQL 14+)
-- Mengikuti "Panduan Lengkap Perancangan Website Pemira Polmed" (bab 4, 16)
-- dan "Panduan UI/UX" yang direvisi.
--
-- REVISI ALUR LOGIN (dari permintaan panitia):
--   * Mahasiswa login CUKUP DENGAN NIM -> langsung ke pemilihan.
--     (tanggal lahir, kode verifikasi/OTP DIHAPUS -> tabel otp_challenges
--      diganti voter_sessions; students.birth_date & kontak tidak disimpan)
--   * NIM yang sudah memilih TERKUNCI OTOMATIS (status VOTED, tidak bisa
--      dipakai lagi), ditegakkan oleh database (bukan hanya tampilan).
--   * BAWASRA mengawasi per kelas (luring/daring) dan menandai TINTA jari
--      setelah mahasiswa memilih -> tabel supervision_sessions & ink_marks.
--
-- PEMISAHAN DATA (prinsip kerahasiaan suara):
--   schema core       : master, pemira, kandidat, petugas, audit, pengaduan
--   schema identity   : mahasiswa, hak pilih, sesi, tinta  (TAHU siapa)
--   schema ballotbox  : surat suara anonim                  (TAHU pilihan)
--   schema api        : fungsi & view yang boleh dipanggil aplikasi
--   Tidak ada kolom/foreign key dari ballotbox ke identity.
-- =====================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE SCHEMA IF NOT EXISTS core;
CREATE SCHEMA IF NOT EXISTS identity;
CREATE SCHEMA IF NOT EXISTS ballotbox;
CREATE SCHEMA IF NOT EXISTS api;

-- ---------------------------------------------------------------------
-- 1. PETUGAS, PERAN, IZIN (RBAC)  — panduan 4.4
-- ---------------------------------------------------------------------
CREATE TABLE core.users (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  username        text NOT NULL,
  full_name       text NOT NULL,
  title           text,
  email           text,
  password_hash   text NOT NULL,                 -- bcrypt via crypt(); jangan simpan plaintext
  status          text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','SUSPENDED','DISABLED')),
  mfa_enabled     boolean NOT NULL DEFAULT false,
  failed_attempts integer NOT NULL DEFAULT 0 CHECK (failed_attempts >= 0),
  locked_until    timestamptz,
  last_login_at   timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_users_username UNIQUE (username)
);

CREATE TABLE core.roles (
  id        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  role_name text NOT NULL UNIQUE,
  description text
);

CREATE TABLE core.permissions (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  permission_key text NOT NULL UNIQUE,
  description    text
);

CREATE TABLE core.user_roles (
  user_id uuid NOT NULL REFERENCES core.users(id) ON DELETE RESTRICT,
  role_id uuid NOT NULL REFERENCES core.roles(id) ON DELETE RESTRICT,
  PRIMARY KEY (user_id, role_id)
);

CREATE TABLE core.role_permissions (
  role_id       uuid NOT NULL REFERENCES core.roles(id) ON DELETE RESTRICT,
  permission_id uuid NOT NULL REFERENCES core.permissions(id) ON DELETE RESTRICT,
  PRIMARY KEY (role_id, permission_id)
);

CREATE OR REPLACE FUNCTION core.has_permission(p_user uuid, p_permission text)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = core, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1
    FROM core.users u
    JOIN core.user_roles ur ON ur.user_id = u.id
    JOIN core.role_permissions rp ON rp.role_id = ur.role_id
    JOIN core.permissions p ON p.id = rp.permission_id
    WHERE u.id = p_user AND u.status = 'ACTIVE' AND p.permission_key = p_permission
  );
$$;

-- ---------------------------------------------------------------------
-- 2. MASTER AKADEMIK — panduan 4.2
-- ---------------------------------------------------------------------
CREATE TABLE core.departments (
  id   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE                      -- jurusan
);

CREATE TABLE core.study_programs (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  department_id uuid REFERENCES core.departments(id) ON DELETE RESTRICT,
  code          text NOT NULL,
  name          text NOT NULL,
  level         text CHECK (level IN ('D3','D4')),
  is_active     boolean NOT NULL DEFAULT true,
  CONSTRAINT uq_study_programs_code UNIQUE (code)
);

CREATE TABLE core.classes (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  study_program_id uuid NOT NULL REFERENCES core.study_programs(id) ON DELETE RESTRICT,
  class_name       text NOT NULL,
  semester         smallint NOT NULL CHECK (semester BETWEEN 1 AND 14),
  academic_year    text NOT NULL,                -- contoh '2026/2027'
  is_active        boolean NOT NULL DEFAULT true,
  CONSTRAINT uq_classes UNIQUE (study_program_id, class_name, academic_year)
);

-- ---------------------------------------------------------------------
-- 3. PEMIRA & TAHAPAN — panduan 16.1
-- ---------------------------------------------------------------------
CREATE TABLE core.elections (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name           text NOT NULL,
  election_type  text NOT NULL DEFAULT 'PRESMA_WAPRESMA'
                 CHECK (election_type IN ('PRESMA_WAPRESMA','LEGISLATIF','LAINNYA')),
  start_at       timestamptz NOT NULL,
  end_at         timestamptz NOT NULL,
  status         text NOT NULL DEFAULT 'DRAFT'
                 CHECK (status IN ('DRAFT','PUBLISHED','SCHEDULED','OPEN','CLOSED','TALLYING','CERTIFIED','ARCHIVED')),
  rules_version  text,
  dpt_frozen_at  timestamptz,                    -- DPT disahkan; perubahan setelahnya wajib persetujuan
  -- Pengaturan keamanan alur login NIM-saja
  session_ttl_minutes       integer NOT NULL DEFAULT 10 CHECK (session_ttl_minutes BETWEEN 1 AND 120),
  max_failed_per_nim        integer NOT NULL DEFAULT 5  CHECK (max_failed_per_nim > 0),
  max_failed_per_ip         integer NOT NULL DEFAULT 60 CHECK (max_failed_per_ip > 0),  -- tinggi: IP kampus sering sama (NAT)
  lockout_minutes           integer NOT NULL DEFAULT 15 CHECK (lockout_minutes > 0),
  require_session_code      boolean NOT NULL DEFAULT false,  -- true = NIM + kode sesi kelas dari BAWASRA (disarankan bila ada kelas daring)
  min_group_size_public     integer NOT NULL DEFAULT 10 CHECK (min_group_size_public >= 1), -- sembunyikan statistik kelompok kecil
  created_by     uuid REFERENCES core.users(id),
  created_at     timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ck_election_window CHECK (end_at > start_at)
);

CREATE TABLE core.election_phases (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  election_id uuid NOT NULL REFERENCES core.elections(id) ON DELETE RESTRICT,
  sort_order  smallint NOT NULL,
  phase_name  text NOT NULL,
  start_at    timestamptz NOT NULL,
  end_at      timestamptz NOT NULL,
  description text,
  CONSTRAINT ck_phase_window CHECK (end_at >= start_at),
  CONSTRAINT uq_phase_order UNIQUE (election_id, sort_order)
);

-- ---------------------------------------------------------------------
-- 4. MAHASISWA, DPT, HAK PILIH — schema identity (panduan 4.2, 16.2)
-- ---------------------------------------------------------------------
CREATE TABLE identity.students (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nim              text NOT NULL,
  full_name        text NOT NULL,
  study_program_id uuid NOT NULL REFERENCES core.study_programs(id) ON DELETE RESTRICT,
  class_id         uuid REFERENCES core.classes(id) ON DELETE RESTRICT,
  student_status   text NOT NULL DEFAULT 'AKTIF' CHECK (student_status IN ('AKTIF','NONAKTIF','CUTI','LULUS')),
  source_updated_at timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  -- NIM = atribut identitas unik, BUKAN primary key publik (panduan bab 4).
  -- Disimpan sebagai teks agar nol di depan tidak hilang.
  CONSTRAINT uq_students_nim UNIQUE (nim),
  CONSTRAINT ck_students_nim_format CHECK (nim ~ '^[0-9]{8,12}$')
);
-- Catatan revisi: tidak ada birth_date, email, atau telepon. Data pribadi yang
-- tidak dipakai login tidak disimpan (minimisasi data, panduan 10.2).

CREATE TABLE identity.voter_eligibility (
  id                         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  election_id                uuid NOT NULL REFERENCES core.elections(id) ON DELETE RESTRICT,
  student_id                 uuid NOT NULL REFERENCES identity.students(id) ON DELETE RESTRICT,
  eligibility_status         text NOT NULL DEFAULT 'ELIGIBLE'
                             CHECK (eligibility_status IN ('ELIGIBLE','INELIGIBLE','PENDING_REVIEW','SUSPENDED','VOTED','REVOKED')),
  verified_at                timestamptz,
  participation_status       text NOT NULL DEFAULT 'NOT_VOTED' CHECK (participation_status IN ('NOT_VOTED','VOTED')),
  participation_recorded_at  timestamptz,
  voted_channel              text CHECK (voted_channel IN ('LURING','DARING')),
  verification_status        text NOT NULL DEFAULT 'UNVERIFIED'
                             CHECK (verification_status IN ('UNVERIFIED','VERIFIED','REMOTE_PENDING','REJECTED')),
  verification_method        text CHECK (verification_method IN ('CLASS_PRESENCE','REMOTE_REQUEST','MANUAL_KPUM')),
  verified_by                uuid REFERENCES core.users(id),
  remote_reason_category     text CHECK (remote_reason_category IN ('MAGANG','SAKIT','LUAR_KAMPUS','DARING','LAINNYA')),
  remote_reason_text         text,
  remote_evidence_url        text,
  remote_submitted_at        timestamptz,
  rejection_reason           text,
  CONSTRAINT uq_election_student UNIQUE (election_id, student_id),
  -- NIM terkunci: VOTED <-> participation VOTED, selalu konsisten.
  CONSTRAINT ck_voted_consistent CHECK (
    (participation_status = 'VOTED') = (eligibility_status = 'VOTED')
    AND ((participation_status = 'VOTED') = (participation_recorded_at IS NOT NULL))
  )
);

-- Sesi pemilih (menggantikan otp_challenges). Satu NIM hanya boleh punya
-- SATU sesi aktif -> mencegah orang iseng membajak NIM yang sedang memilih.
CREATE TABLE identity.voter_sessions (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  election_id            uuid NOT NULL REFERENCES core.elections(id) ON DELETE RESTRICT,
  eligibility_id         uuid NOT NULL REFERENCES identity.voter_eligibility(id) ON DELETE RESTRICT,
  token_hash             bytea NOT NULL,         -- SHA-256 token sesi; token asli tidak disimpan
  device_hash            text,
  ip_hash                text,
  supervision_session_id uuid,                   -- FK ditambah di bawah
  status                 text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','COMPLETED','EXPIRED','REVOKED')),
  created_at             timestamptz NOT NULL DEFAULT now(),
  expires_at             timestamptz NOT NULL,
  ended_at               timestamptz,
  CONSTRAINT uq_voter_session_token UNIQUE (token_hash)
);
CREATE UNIQUE INDEX uq_one_active_session_per_voter
  ON identity.voter_sessions (eligibility_id) WHERE status = 'ACTIVE';

-- Percobaan login (rate limit). Menyimpan hash NIM, bukan NIM mentah.
CREATE TABLE identity.auth_attempts (
  id          bigserial PRIMARY KEY,
  election_id uuid REFERENCES core.elections(id) ON DELETE RESTRICT,
  nim_hash    bytea,
  ip_hash     text,
  device_hash text,
  outcome     text NOT NULL,                     -- OK, NOT_FOUND, ALREADY_VOTED, NOT_ELIGIBLE, SESSION_ACTIVE, ...
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------
-- 5. PENGAWASAN LAPANGAN BAWASRA: kelas luring/daring + tinta jari
-- ---------------------------------------------------------------------
CREATE TABLE identity.supervision_sessions (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  election_id      uuid NOT NULL REFERENCES core.elections(id) ON DELETE RESTRICT,
  class_id         uuid REFERENCES core.classes(id) ON DELETE RESTRICT,
  supervisor_id    uuid NOT NULL REFERENCES core.users(id) ON DELETE RESTRICT,
  mode             text NOT NULL CHECK (mode IN ('LURING','DARING')),
  location_note    text,                         -- ruang kelas / tautan rapat daring
  session_code_hash bytea,                       -- dipakai bila elections.require_session_code = true
  opened_at        timestamptz NOT NULL DEFAULT now(),
  closed_at        timestamptz,
  notes            text,
  CONSTRAINT ck_supervision_window CHECK (closed_at IS NULL OR closed_at >= opened_at)
);
ALTER TABLE identity.voter_sessions
  ADD CONSTRAINT fk_voter_session_supervision
  FOREIGN KEY (supervision_session_id) REFERENCES identity.supervision_sessions(id) ON DELETE RESTRICT;

-- Tinta hanya boleh dicatat untuk hak pilih yang sudah VOTED (dijaga trigger).
-- Tabel ini TIDAK menyimpan pilihan kandidat.
CREATE TABLE identity.ink_marks (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  eligibility_id         uuid NOT NULL REFERENCES identity.voter_eligibility(id) ON DELETE RESTRICT,
  supervision_session_id uuid REFERENCES identity.supervision_sessions(id) ON DELETE RESTRICT,
  marked_by              uuid NOT NULL REFERENCES core.users(id) ON DELETE RESTRICT,
  marked_at              timestamptz NOT NULL DEFAULT now(),
  note                   text,
  CONSTRAINT uq_ink_once UNIQUE (eligibility_id)
);

-- ---------------------------------------------------------------------
-- 6. IMPOR DPT & PERUBAHAN DPT — panduan bab 9
-- ---------------------------------------------------------------------
CREATE TABLE identity.dpt_import_batches (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  election_id   uuid NOT NULL REFERENCES core.elections(id) ON DELETE RESTRICT,
  filename      text NOT NULL,
  checksum_sha256 text NOT NULL,
  uploaded_by   uuid NOT NULL REFERENCES core.users(id),
  uploaded_at   timestamptz NOT NULL DEFAULT now(),
  total_rows    integer NOT NULL DEFAULT 0,
  valid_rows    integer NOT NULL DEFAULT 0,
  rejected_rows integer NOT NULL DEFAULT 0,
  status        text NOT NULL DEFAULT 'STAGED' CHECK (status IN ('STAGED','VALIDATED','COMMITTED','REJECTED')),
  committed_at  timestamptz
);

CREATE TABLE identity.dpt_import_rows (          -- staging table (panduan 9.3 langkah 4-5)
  id                 bigserial PRIMARY KEY,
  batch_id           uuid NOT NULL REFERENCES identity.dpt_import_batches(id) ON DELETE CASCADE,
  row_no             integer NOT NULL,
  nim                text,
  full_name          text,
  study_program_code text,
  semester           integer,
  class_name         text,
  student_status     text,
  validation_status  text NOT NULL DEFAULT 'PENDING' CHECK (validation_status IN ('PENDING','VALID','REJECTED')),
  error_message      text,
  CONSTRAINT uq_import_row UNIQUE (batch_id, row_no)
);

-- Perubahan DPT setelah dibekukan: wajib alasan + persetujuan orang lain.
CREATE TABLE identity.dpt_change_requests (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  election_id     uuid NOT NULL REFERENCES core.elections(id) ON DELETE RESTRICT,
  eligibility_id  uuid NOT NULL REFERENCES identity.voter_eligibility(id) ON DELETE RESTRICT,
  old_status      text NOT NULL,
  new_status      text NOT NULL CHECK (new_status IN ('ELIGIBLE','INELIGIBLE','PENDING_REVIEW','SUSPENDED','REVOKED')),
  reason          text NOT NULL CHECK (length(trim(reason)) >= 5),
  requested_by    uuid NOT NULL REFERENCES core.users(id),
  requested_at    timestamptz NOT NULL DEFAULT now(),
  approved_by     uuid REFERENCES core.users(id),
  approved_at     timestamptz,
  CONSTRAINT ck_dual_control CHECK (approved_by IS NULL OR approved_by <> requested_by),
  CONSTRAINT ck_approval_pair CHECK ((approved_by IS NULL) = (approved_at IS NULL))
);

-- Pengajuan koreksi data dari mahasiswa (halaman bantuan). Kontak diisi
-- mahasiswa di sini saja untuk tindak lanjut.
CREATE TABLE identity.correction_tickets (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  election_id   uuid NOT NULL REFERENCES core.elections(id) ON DELETE RESTRICT,
  student_id    uuid REFERENCES identity.students(id) ON DELETE SET NULL,
  nim_as_typed  text NOT NULL,
  full_name     text NOT NULL,
  prodi_text    text,
  email         text,
  phone         text,
  issue_type    text NOT NULL CHECK (issue_type IN ('NIM_TIDAK_TERDAFTAR','SALAH_KELAS_PRODI','NIM_TERKUNCI_TIDAK_WAJAR','LAINNYA')),
  description   text NOT NULL,
  status        text NOT NULL DEFAULT 'MENUNGGU' CHECK (status IN ('MENUNGGU','DIPROSES','DISETUJUI','DITOLAK')),
  submitted_at  timestamptz NOT NULL DEFAULT now(),
  handled_by    uuid REFERENCES core.users(id),
  handled_at    timestamptz,
  resolution_note text
);

-- ---------------------------------------------------------------------
-- 7. KANDIDAT — panduan 4.3
-- ---------------------------------------------------------------------
CREATE TABLE core.candidate_tickets (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  election_id   uuid NOT NULL REFERENCES core.elections(id) ON DELETE RESTRICT,
  ticket_number smallint NOT NULL CHECK (ticket_number > 0),
  tagline       text,
  photo_path    text,
  vision_summary text,
  vision        text NOT NULL,
  mission_summary text[] NOT NULL DEFAULT '{}',
  mission       text[] NOT NULL DEFAULT '{}',
  status        text NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','PUBLISHED','ARCHIVED')),
  registered_at date,
  verified_at   timestamptz,
  CONSTRAINT uq_ticket_number UNIQUE (election_id, ticket_number),
  -- calon hanya boleh DIPUBLIKASIKAN setelah diverifikasi (panduan 5.1 langkah 7)
  CONSTRAINT ck_publish_requires_verify CHECK (status <> 'PUBLISHED' OR verified_at IS NOT NULL)
);

CREATE TABLE core.candidates (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id      uuid NOT NULL REFERENCES core.candidate_tickets(id) ON DELETE RESTRICT,
  candidate_role text NOT NULL CHECK (candidate_role IN ('KETUA','WAKIL')),
  full_name      text NOT NULL,
  prodi_text     text,
  semester       smallint,
  photo_path     text,
  profile_text   text,
  CONSTRAINT uq_candidate_role UNIQUE (ticket_id, candidate_role)
);

CREATE TABLE core.candidate_programs (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id   uuid NOT NULL REFERENCES core.candidate_tickets(id) ON DELETE RESTRICT,
  sort_order  smallint NOT NULL DEFAULT 1,
  title       text NOT NULL,
  description text
);

CREATE TABLE core.candidate_org_history (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  candidate_id uuid NOT NULL REFERENCES core.candidates(id) ON DELETE RESTRICT,
  role_name    text NOT NULL,
  org_name     text NOT NULL,
  year_label   text
);

-- ---------------------------------------------------------------------
-- 8. KOTAK SUARA ANONIM — schema ballotbox (panduan 4.3, 5.3)
--    TIDAK ADA student_id / NIM / eligibility_id / session di sini.
-- ---------------------------------------------------------------------
CREATE TABLE ballotbox.anonymous_tokens (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  election_id uuid NOT NULL REFERENCES core.elections(id) ON DELETE RESTRICT,
  token_hash  bytea NOT NULL,
  issued_at   timestamptz NOT NULL,              -- sengaja dibulatkan ke jam (cegah korelasi waktu)
  expires_at  timestamptz NOT NULL,
  redeemed_at timestamptz,
  status      text NOT NULL DEFAULT 'ISSUED' CHECK (status IN ('ISSUED','REDEEMED','EXPIRED','VOID')),
  CONSTRAINT uq_anonymous_token_hash UNIQUE (token_hash)
);

CREATE TABLE ballotbox.ballots (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),   -- acak: urutan tidak membocorkan waktu
  election_id          uuid NOT NULL REFERENCES core.elections(id) ON DELETE RESTRICT,
  candidate_ticket_id  uuid NOT NULL REFERENCES core.candidate_tickets(id) ON DELETE RESTRICT,
  anonymous_token_hash bytea NOT NULL,           -- SHA-256 dari kode tanda terima; kode asli hanya dipegang pemilih
  cast_at              timestamptz NOT NULL,     -- dibulatkan ke jam, bukan detik
  ballot_status        text NOT NULL DEFAULT 'VALID' CHECK (ballot_status IN ('VALID','VOID')),
  CONSTRAINT uq_ballot_token_hash UNIQUE (anonymous_token_hash)
);

CREATE TABLE ballotbox.tally_runs (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  election_id     uuid NOT NULL REFERENCES core.elections(id) ON DELETE RESTRICT,
  started_by      uuid REFERENCES core.users(id),
  started_at      timestamptz NOT NULL DEFAULT now(),
  completed_at    timestamptz,
  total_ballots   integer,
  total_voted     integer,                       -- jumlah hak pilih yang dipakai (dari identity)
  reconciled      boolean,                       -- total_ballots = total_voted ?
  result_hash     text,
  status          text NOT NULL DEFAULT 'RUNNING' CHECK (status IN ('RUNNING','COMPLETED','FAILED','CERTIFIED')),
  certified_by    uuid REFERENCES core.users(id),
  certified_at    timestamptz
);

CREATE TABLE ballotbox.tally_results (
  tally_run_id        uuid NOT NULL REFERENCES ballotbox.tally_runs(id) ON DELETE RESTRICT,
  candidate_ticket_id uuid NOT NULL REFERENCES core.candidate_tickets(id) ON DELETE RESTRICT,
  votes               integer NOT NULL CHECK (votes >= 0),
  PRIMARY KEY (tally_run_id, candidate_ticket_id)
);

-- ---------------------------------------------------------------------
-- 9. PENGUMUMAN, PENGADUAN, ANOMALI, AUDIT, DOKUMEN — panduan 4.4, 5.4
-- ---------------------------------------------------------------------
CREATE TABLE core.announcements (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  election_id  uuid NOT NULL REFERENCES core.elections(id) ON DELETE RESTRICT,
  title        text NOT NULL,
  category     text NOT NULL CHECK (category IN ('TAHAPAN','PEMBERITAHUAN','REGULASI','SOSIALISASI','HASIL')),
  summary      text,
  content      text NOT NULL,
  status       text NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','DIPUBLIKASIKAN','DIARSIPKAN')),
  is_important boolean NOT NULL DEFAULT false,
  published_at timestamptz,
  published_by uuid REFERENCES core.users(id),
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE core.complaints (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  election_id           uuid NOT NULL REFERENCES core.elections(id) ON DELETE RESTRICT,
  reporter_reference    text,                    -- opsional/terproteksi (bukan NIM mentah)
  category              text NOT NULL,
  description_encrypted bytea NOT NULL,          -- pgp_sym_encrypt(...) oleh aplikasi
  status                text NOT NULL DEFAULT 'BARU' CHECK (status IN ('BARU','DIPROSES','SELESAI','DITOLAK')),
  created_at            timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE core.complaint_updates (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complaint_id  uuid NOT NULL REFERENCES core.complaints(id) ON DELETE RESTRICT,
  actor_user_id uuid NOT NULL REFERENCES core.users(id),
  note          text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE core.anomaly_reports (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  election_id    uuid NOT NULL REFERENCES core.elections(id) ON DELETE RESTRICT,
  anomaly_type   text NOT NULL CHECK (anomaly_type IN ('LONJAKAN_AKTIVITAS','PERCOBAAN_BERULANG','KEGAGALAN_AUTENTIKASI','PERUBAHAN_DPT','NIM_DIPAKAI_ORANG_LAIN','LAINNYA')),
  detected_at    timestamptz NOT NULL DEFAULT now(),
  priority       text NOT NULL CHECK (priority IN ('TINGGI','SEDANG','RENDAH')),
  status         text NOT NULL DEFAULT 'PERLU_PENINJAUAN' CHECK (status IN ('PERLU_PENINJAUAN','DALAM_INVESTIGASI','DITINDAKLANJUTI')),
  details        text NOT NULL,
  source_label   text,                           -- IP/perangkat tersamarkan; bukan bukti otomatis pelanggaran
  affected_count integer NOT NULL DEFAULT 0,
  findings_note  text,
  handled_by     uuid REFERENCES core.users(id)
);

CREATE TABLE core.audit_logs (                   -- append-only (trigger di bawah)
  id             bigserial PRIMARY KEY,
  actor_user_id  uuid REFERENCES core.users(id),
  actor_label    text,                           -- 'SISTEM' atau 'MAHASISWA' bila bukan petugas
  action         text NOT NULL,
  object_type    text,
  object_id      text,
  created_at     timestamptz NOT NULL DEFAULT now(),
  request_id     text,
  outcome        text NOT NULL DEFAULT 'SUCCESS' CHECK (outcome IN ('SUCCESS','DENIED','WARNING')),
  metadata_redacted jsonb NOT NULL DEFAULT '{}'::jsonb   -- JANGAN isi pilihan kandidat, token, atau data pribadi berlebih
);

CREATE TABLE core.official_documents (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  election_id uuid NOT NULL REFERENCES core.elections(id) ON DELETE RESTRICT,
  title       text NOT NULL,
  doc_type    text NOT NULL CHECK (doc_type IN ('BERITA_ACARA','REKAP','SK','ATURAN','LAINNYA')),
  file_path   text NOT NULL,
  sha256      text,
  uploaded_by uuid REFERENCES core.users(id),
  uploaded_at timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------
-- 10. INDEKS — panduan 4.7
-- ---------------------------------------------------------------------
CREATE INDEX ix_students_prodi_class_status ON identity.students (study_program_id, class_id, student_status);
CREATE INDEX ix_eligibility_election_status  ON identity.voter_eligibility (election_id, eligibility_status);
CREATE INDEX ix_eligibility_voted_at         ON identity.voter_eligibility (election_id, participation_recorded_at) WHERE participation_status = 'VOTED';
CREATE INDEX ix_sessions_expiry              ON identity.voter_sessions (expires_at) WHERE status = 'ACTIVE';
CREATE INDEX ix_auth_attempts_nim            ON identity.auth_attempts (election_id, nim_hash, created_at);
CREATE INDEX ix_auth_attempts_ip             ON identity.auth_attempts (election_id, ip_hash, created_at);
CREATE INDEX ix_ballots_election_cast        ON ballotbox.ballots (election_id, cast_at);
CREATE INDEX ix_ballots_ticket               ON ballotbox.ballots (election_id, candidate_ticket_id);
CREATE INDEX ix_audit_logs                   ON core.audit_logs (created_at, actor_user_id, action);
CREATE INDEX ix_import_rows_batch            ON identity.dpt_import_rows (batch_id, validation_status);
CREATE INDEX ix_supervision_election         ON identity.supervision_sessions (election_id, opened_at);

-- ---------------------------------------------------------------------
-- 11. TRIGGER PENGAMAN (ditegakkan database, bukan hanya aplikasi)
-- ---------------------------------------------------------------------

-- 11a. audit_logs & ballots tidak boleh diubah/dihapus (immutable)
CREATE OR REPLACE FUNCTION core.forbid_change() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Tabel %.% bersifat append-only; % ditolak', TG_TABLE_SCHEMA, TG_TABLE_NAME, TG_OP
    USING ERRCODE = 'insufficient_privilege';
END $$;

CREATE TRIGGER trg_audit_immutable BEFORE UPDATE OR DELETE ON core.audit_logs
  FOR EACH ROW EXECUTE FUNCTION core.forbid_change();
CREATE TRIGGER trg_audit_no_truncate BEFORE TRUNCATE ON core.audit_logs
  FOR EACH STATEMENT EXECUTE FUNCTION core.forbid_change();
CREATE TRIGGER trg_ballots_immutable BEFORE UPDATE OR DELETE ON ballotbox.ballots
  FOR EACH ROW EXECUTE FUNCTION core.forbid_change();
CREATE TRIGGER trg_ballots_no_truncate BEFORE TRUNCATE ON ballotbox.ballots
  FOR EACH STATEMENT EXECUTE FUNCTION core.forbid_change();
CREATE TRIGGER trg_tokens_no_delete BEFORE DELETE ON ballotbox.anonymous_tokens
  FOR EACH ROW EXECUTE FUNCTION core.forbid_change();

-- 11b. Surat suara hanya diterima saat pemilihan OPEN dan dalam jendela waktu
CREATE OR REPLACE FUNCTION ballotbox.guard_ballot_insert() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE e core.elections%ROWTYPE;
BEGIN
  SELECT * INTO e FROM core.elections WHERE id = NEW.election_id;
  IF e.status <> 'OPEN' OR now() < e.start_at OR now() > e.end_at THEN
    RAISE EXCEPTION 'Pemilihan tidak sedang dibuka; surat suara ditolak' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM core.candidate_tickets t
                 WHERE t.id = NEW.candidate_ticket_id AND t.election_id = NEW.election_id AND t.status = 'PUBLISHED') THEN
    RAISE EXCEPTION 'Paslon tidak valid untuk pemilihan ini' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_ballot_guard BEFORE INSERT ON ballotbox.ballots
  FOR EACH ROW EXECUTE FUNCTION ballotbox.guard_ballot_insert();

-- 11c. Hak pilih: yang sudah VOTED tidak boleh dibuka lagi (NIM terkunci permanen).
--      Perubahan status lain hanya lewat fungsi resmi (api.*) yang menyalakan
--      pemira.allow_eligibility_change.
CREATE OR REPLACE FUNCTION identity.guard_eligibility_update() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.participation_status = 'VOTED' THEN
    RAISE EXCEPTION 'Hak pilih sudah digunakan dan tidak dapat diubah' USING ERRCODE = 'check_violation';
  END IF;
  IF (NEW.eligibility_status IS DISTINCT FROM OLD.eligibility_status
      OR NEW.participation_status IS DISTINCT FROM OLD.participation_status)
     AND coalesce(current_setting('pemira.allow_eligibility_change', true), 'off') <> 'on' THEN
    RAISE EXCEPTION 'Status hak pilih hanya dapat diubah melalui prosedur resmi' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_eligibility_guard BEFORE UPDATE ON identity.voter_eligibility
  FOR EACH ROW EXECUTE FUNCTION identity.guard_eligibility_update();
CREATE TRIGGER trg_eligibility_no_delete BEFORE DELETE ON identity.voter_eligibility
  FOR EACH ROW EXECUTE FUNCTION core.forbid_change();

-- 11d. Tinta hanya untuk pemilih yang sudah memilih
CREATE OR REPLACE FUNCTION identity.guard_ink_insert() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM identity.voter_eligibility v
                 WHERE v.id = NEW.eligibility_id AND v.participation_status = 'VOTED') THEN
    RAISE EXCEPTION 'Tinta tidak boleh dicatat: mahasiswa belum memilih' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_ink_guard BEFORE INSERT ON identity.ink_marks
  FOR EACH ROW EXECUTE FUNCTION identity.guard_ink_insert();

-- 11e. Status Pemira hanya boleh maju sesuai urutan (panduan 16.1)
CREATE OR REPLACE FUNCTION core.guard_election_status() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  ord text[] := ARRAY['DRAFT','PUBLISHED','SCHEDULED','OPEN','CLOSED','TALLYING','CERTIFIED','ARCHIVED'];
BEGIN
  IF NEW.status <> OLD.status THEN
    IF array_position(ord, NEW.status) < array_position(ord, OLD.status) THEN
      RAISE EXCEPTION 'Status Pemira tidak boleh mundur (% -> %)', OLD.status, NEW.status USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  IF OLD.status IN ('CLOSED','TALLYING','CERTIFIED','ARCHIVED')
     AND (NEW.start_at <> OLD.start_at OR NEW.end_at <> OLD.end_at) THEN
    RAISE EXCEPTION 'Jadwal tidak boleh diubah setelah pemungutan ditutup' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_election_status BEFORE UPDATE ON core.elections
  FOR EACH ROW EXECUTE FUNCTION core.guard_election_status();
