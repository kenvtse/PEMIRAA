-- =====================================================================
-- PEMIRA POLMED 2026 — 10 PERBAIKAN PRA-PELUNCURAN (PRE-LAUNCH AUDIT FIXES)
-- Dijalankan SETELAH 01–09.
-- Aman dijalankan berulang kali (IDEMPOTEN).
-- =====================================================================

BEGIN;

-- ---------------------------------------------------------------------
-- 1. LENGKAPI SELURUH 27 PROGRAM STUDI RESMI POLMED (6 JURUSAN)
-- ---------------------------------------------------------------------
-- Pastikan kode jurusan tersedia
UPDATE core.departments SET code = 'TKI'   WHERE name = 'Teknik Komputer & Informatika' AND (code IS NULL OR code <> 'TKI');
UPDATE core.departments SET code = 'SIPIL' WHERE name = 'Teknik Sipil'                  AND (code IS NULL OR code <> 'SIPIL');
UPDATE core.departments SET code = 'AKT'   WHERE name = 'Akuntansi'                     AND (code IS NULL OR code <> 'AKT');
UPDATE core.departments SET code = 'AN'    WHERE name = 'Administrasi Niaga'            AND (code IS NULL OR code <> 'AN');
UPDATE core.departments SET code = 'MSN'   WHERE name = 'Teknik Mesin'                  AND (code IS NULL OR code <> 'MSN');
UPDATE core.departments SET code = 'ELK'   WHERE name = 'Teknik Elektro'                AND (code IS NULL OR code <> 'ELK');

-- Perluas batasan jenjang agar mendukung S2 Terapan Polmed
ALTER TABLE core.study_programs DROP CONSTRAINT IF EXISTS study_programs_level_check;
ALTER TABLE core.study_programs ADD CONSTRAINT study_programs_level_check CHECK (level IN ('D3', 'D4', 'S2', 'D1', 'D2'));

INSERT INTO core.study_programs(department_id, code, name, level)
SELECT d.id, v.code, v.name, v.level
  FROM (VALUES
    -- 1. Teknik Komputer & Informatika (TKI)
    ('TRPL', 'D4 Rekayasa Perangkat Lunak', 'D4', 'Teknik Komputer & Informatika'),
    ('TK',   'D3 Teknik Komputer',          'D3', 'Teknik Komputer & Informatika'),
    ('MI',   'D3 Manajemen Informatika',    'D3', 'Teknik Komputer & Informatika'),
    ('TRMG', 'D4 Teknologi Rekayasa Multimedia Grafis', 'D4', 'Teknik Komputer & Informatika'),

    -- 2. Teknik Mesin (MSN)
    ('TM',   'D3 Teknik Mesin',             'D3', 'Teknik Mesin'),
    ('TRKE', 'D4 Teknik Rekayasa Konversi Energi', 'D4', 'Teknik Mesin'),
    ('TRPF', 'D4 Teknologi Rekayasa Pengelasan & Fabrikasi', 'D4', 'Teknik Mesin'),
    ('TPPM', 'D4 Teknik Perawatan & Perbaikan Mesin', 'D4', 'Teknik Mesin'),

    -- 3. Teknik Sipil (SIPIL)
    ('TS',   'D3 Teknik Sipil',             'D3', 'Teknik Sipil'),
    ('MRKG', 'D4 Manajemen Rekayasa Konstruksi Gedung', 'D4', 'Teknik Sipil'),
    ('PJJ',  'D4 Teknik Perancangan Jalan & Jembatan', 'D4', 'Teknik Sipil'),
    ('TRKP', 'D4 Teknologi Rekayasa Konstruksi Permukiman', 'D4', 'Teknik Sipil'),

    -- 4. Teknik Elektro (ELK)
    ('TL',   'D3 Teknik Listrik',           'D3', 'Teknik Elektro'),
    ('TE',   'D3 Teknik Elektronika',       'D3', 'Teknik Elektro'),
    ('TT',   'D3 Teknik Telekomunikasi',    'D3', 'Teknik Elektro'),
    ('TRJT', 'D4 Teknologi Rekayasa Jaringan Telekomunikasi', 'D4', 'Teknik Elektro'),
    ('TRO',  'D4 Teknologi Rekayasa Otomasi', 'D4', 'Teknik Elektro'),

    -- 5. Akuntansi (AKT)
    ('AK',   'D3 Akuntansi',                'D3', 'Akuntansi'),
    ('PK',   'D3 Perbankan & Keuangan',     'D3', 'Akuntansi'),
    ('AKP',  'D4 Akuntansi Keuangan Publik','D4', 'Akuntansi'),
    ('KPS',  'D4 Keuangan & Perbankan Syariah', 'D4', 'Akuntansi'),
    ('MKT',  'S2 Terapan Magister Keuangan Terapan', 'S2', 'Akuntansi'),

    -- 6. Administrasi Niaga (AN)
    ('AB',   'D3 Administrasi Bisnis',      'D3', 'Administrasi Niaga'),
    ('ABT',  'D4 Administrasi Bisnis Terapan', 'D4', 'Administrasi Niaga'),
    ('MPI',  'D4 Manajemen Pemasaran Internasional', 'D4', 'Administrasi Niaga'),
    ('UPW',  'D4 Usaha Perjalanan Wisata',  'D4', 'Administrasi Niaga'),
    ('MICE', 'D4 Pengelolaan Konvensi & Acara (MICE)', 'D4', 'Administrasi Niaga')
  ) AS v(code, name, level, dept)
  JOIN core.departments d ON d.name = v.dept
ON CONFLICT (code) DO UPDATE
   SET name = EXCLUDED.name, level = EXCLUDED.level, department_id = EXCLUDED.department_id;

-- ---------------------------------------------------------------------
-- 2. PERBAIKAN api.list_dpt_change_requests (Menghilangkan Error 500)
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION api.list_dpt_change_requests(p_actor uuid, p_election_id uuid)
RETURNS TABLE (
  request_id uuid, eligibility_id uuid, nim text, full_name text, prodi_name text,
  old_status text, new_status text, reason text, status text,
  requested_by_name text, requested_at timestamptz,
  decided_by_name text, decided_at timestamptz
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = core, identity, public, pg_temp AS $$
BEGIN
  IF NOT (core.has_permission(p_actor, 'kpum.dpt.change') OR core.has_permission(p_actor, 'kpum.dpt.approve')) THEN
    RETURN;
  END IF;

  RETURN QUERY
    SELECT r.id AS request_id,
           r.eligibility_id,
           s.nim,
           s.full_name,
           sp.name AS prodi_name,
           r.old_status,
           r.new_status,
           r.reason,
           CASE WHEN r.approved_at IS NOT NULL THEN 'APPROVED' ELSE 'PENDING' END AS status,
           u1.full_name AS requested_by_name,
           r.requested_at,
           u2.full_name AS decided_by_name,
           r.approved_at AS decided_at
      FROM identity.dpt_change_requests r
      JOIN identity.voter_eligibility e ON e.id = r.eligibility_id
      JOIN identity.students s ON s.id = e.student_id
      LEFT JOIN core.study_programs sp ON sp.id = s.study_program_id
      LEFT JOIN core.users u1 ON u1.id = r.requested_by
      LEFT JOIN core.users u2 ON u2.id = r.approved_by
     WHERE r.election_id = p_election_id
     ORDER BY r.requested_at DESC;
END $$;

-- ---------------------------------------------------------------------
-- 3. PERBAIKAN api.commit_dpt_import (Koreksi Hak Pilih Mahasiswa Saat Impor Ulang)
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION api.commit_dpt_import(p_actor uuid, p_batch_id uuid) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = core, identity, public, pg_temp AS $$
DECLARE
  v_b identity.dpt_import_batches%ROWTYPE;
  v_el core.elections%ROWTYPE;
BEGIN
  IF NOT core.has_permission(p_actor, 'kpum.dpt.import') THEN RETURN 'FORBIDDEN'; END IF;
  SELECT * INTO v_b FROM identity.dpt_import_batches WHERE id = p_batch_id FOR UPDATE;
  IF NOT FOUND THEN RETURN 'NOT_FOUND'; END IF;
  IF v_b.status <> 'VALIDATED' THEN RETURN 'NOT_VALIDATED'; END IF;

  SELECT * INTO v_el FROM core.elections WHERE id = v_b.election_id;
  IF v_el.dpt_frozen_at IS NOT NULL THEN RETURN 'DPT_FROZEN'; END IF;

  -- 1. Upsert data mahasiswa
  INSERT INTO identity.students(nim, full_name, study_program_id, class_id, student_status, source_updated_at)
  SELECT r.nim, trim(r.full_name), sp.id, c.id, coalesce(r.student_status, 'AKTIF'), now()
    FROM identity.dpt_import_rows r
    JOIN core.study_programs sp ON sp.code = r.study_program_code
    LEFT JOIN core.classes c ON c.study_program_id = sp.id AND c.class_name = r.class_name AND c.is_active
   WHERE r.batch_id = p_batch_id AND r.validation_status = 'VALID'
  ON CONFLICT (nim) DO UPDATE
     SET full_name = EXCLUDED.full_name, study_program_id = EXCLUDED.study_program_id,
         class_id = EXCLUDED.class_id, student_status = EXCLUDED.student_status, source_updated_at = now();

  -- 2. Upsert eligibilitas hak pilih (jika mahasiswa diubah menjadi AKTIF dan belum memilih, perbarui menjadi ELIGIBLE)
  INSERT INTO identity.voter_eligibility(election_id, student_id, eligibility_status, verified_at)
  SELECT v_b.election_id, s.id,
         CASE WHEN s.student_status = 'AKTIF' THEN 'ELIGIBLE' ELSE 'INELIGIBLE' END, now()
    FROM identity.dpt_import_rows r
    JOIN identity.students s ON s.nim = r.nim
   WHERE r.batch_id = p_batch_id AND r.validation_status = 'VALID'
  ON CONFLICT (election_id, student_id) DO UPDATE
     SET eligibility_status = EXCLUDED.eligibility_status
   WHERE identity.voter_eligibility.participation_status = 'NOT_VOTED';

  UPDATE identity.dpt_import_batches SET status = 'COMMITTED', committed_at = now() WHERE id = p_batch_id;
  PERFORM core.write_audit(p_actor, NULL, 'DPT_DIIMPOR', 'dpt_import_batch', p_batch_id::text, 'SUCCESS',
                           jsonb_build_object('rows', v_b.valid_rows, 'checksum', v_b.checksum_sha256));
  RETURN 'OK';
END $$;

-- ---------------------------------------------------------------------
-- 4. PENGUATAN FUNGSI DEMO (Hanya Berlaku pada Pemilihan is_demo = true)
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION api.activate_demo_election(p_actor uuid, p_election_id uuid)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = core, public, pg_temp AS $$
DECLARE
  v_is_demo boolean;
BEGIN
  IF p_actor IS NOT NULL AND NOT core.has_permission(p_actor, 'kpum.election.manage') THEN
    RETURN 'FORBIDDEN';
  END IF;

  SELECT is_demo INTO v_is_demo FROM core.elections WHERE id = p_election_id;
  IF NOT FOUND THEN RETURN 'NOT_FOUND'; END IF;
  IF NOT coalesce(v_is_demo, false) THEN
    RAISE EXCEPTION 'CANNOT_DEMO_NON_DEMO_ELECTION: Operasi demo ditolak pada pemilihan non-demo (resmi).' USING ERRCODE = 'check_violation';
  END IF;

  PERFORM set_config('pemira.allow_demo_reset', 'on', true);
  UPDATE core.elections
     SET status   = 'OPEN',
         start_at = now() - interval '1 hour',
         end_at   = now() + interval '30 days'
   WHERE id = p_election_id AND is_demo = true;
  PERFORM set_config('pemira.allow_demo_reset', 'off', true);

  IF p_actor IS NOT NULL THEN
    PERFORM core.write_audit(p_actor, 'PETUGAS_KPUM', 'DEMO_ELEKSI_DIAKTIFKAN', 'elections', p_election_id::text);
  END IF;
  RETURN 'OK';
END $$;

CREATE OR REPLACE FUNCTION api.close_demo_election(p_actor uuid, p_election_id uuid)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = core, public, pg_temp AS $$
DECLARE
  v_is_demo boolean;
BEGIN
  IF p_actor IS NOT NULL AND NOT core.has_permission(p_actor, 'kpum.election.manage') THEN
    RETURN 'FORBIDDEN';
  END IF;

  SELECT is_demo INTO v_is_demo FROM core.elections WHERE id = p_election_id;
  IF NOT FOUND THEN RETURN 'NOT_FOUND'; END IF;
  IF NOT coalesce(v_is_demo, false) THEN
    RAISE EXCEPTION 'CANNOT_DEMO_NON_DEMO_ELECTION: Operasi demo ditolak pada pemilihan non-demo (resmi).' USING ERRCODE = 'check_violation';
  END IF;

  PERFORM set_config('pemira.allow_demo_reset', 'on', true);
  UPDATE core.elections
     SET status = 'CLOSED',
         end_at = now()
   WHERE id = p_election_id AND is_demo = true;
  PERFORM set_config('pemira.allow_demo_reset', 'off', true);

  IF p_actor IS NOT NULL THEN
    PERFORM core.write_audit(p_actor, 'PETUGAS_KPUM', 'DEMO_ELEKSI_DITUTUP', 'elections', p_election_id::text);
  END IF;
  RETURN 'OK';
END $$;

-- ---------------------------------------------------------------------
-- 5. PERBAIKAN LOGIN PETUGAS: AUTO-RESET LOCKOUT & PENUNDAAN BERTAHAP
-- ---------------------------------------------------------------------
ALTER TABLE core.users ADD COLUMN IF NOT EXISTS must_change_password boolean NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION api.staff_login(p_username text, p_password text)
RETURNS TABLE (status_code text, user_id uuid, full_name text, title text, roles text[], mfa_required boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = core, public, pg_temp AS $$
DECLARE
  v_u core.users%ROWTYPE;
  v_delay interval;
BEGIN
  SELECT * INTO v_u FROM core.users u WHERE u.username = lower(trim(p_username)) FOR UPDATE;
  IF NOT FOUND THEN
    status_code := 'INVALID'; RETURN NEXT; RETURN;      -- pesan sama agar username tidak bisa ditebak
  END IF;
  IF v_u.status <> 'ACTIVE' THEN status_code := 'INVALID'; RETURN NEXT; RETURN; END IF;

  -- 1. Jika masa lockout telah lewat, reset hitungan gagal agar 1 salah tidak langsung mengunci kembali
  IF v_u.locked_until IS NOT NULL THEN
    IF v_u.locked_until > now() THEN
      status_code := 'LOCKED'; RETURN NEXT; RETURN;
    ELSE
      UPDATE core.users SET failed_attempts = 0, locked_until = NULL WHERE id = v_u.id;
      v_u.failed_attempts := 0;
      v_u.locked_until := NULL;
    END IF;
  END IF;

  -- 2. Verifikasi kata sandi
  IF v_u.password_hash = crypt(p_password, v_u.password_hash) THEN
    UPDATE core.users u SET failed_attempts = 0, locked_until = NULL, last_login_at = now() WHERE u.id = v_u.id;
    PERFORM core.write_audit(v_u.id, NULL, 'LOGIN', 'user', v_u.id::text);
    status_code := 'OK'; user_id := v_u.id; full_name := v_u.full_name; title := v_u.title;
    SELECT coalesce(array_agg(r.role_name ORDER BY r.role_name), '{}') INTO roles
      FROM core.user_roles ur JOIN core.roles r ON r.id = ur.role_id WHERE ur.user_id = v_u.id;
    mfa_required := v_u.mfa_enabled;
    RETURN NEXT;
  ELSE
    -- Penundaan bertahap (tiered lockout): 5x = 2m, 6x = 5m, >=7x = 15m
    IF v_u.failed_attempts + 1 >= 7 THEN
      v_delay := interval '15 minutes';
    ELSIF v_u.failed_attempts + 1 = 6 THEN
      v_delay := interval '5 minutes';
    ELSIF v_u.failed_attempts + 1 = 5 THEN
      v_delay := interval '2 minutes';
    ELSE
      v_delay := NULL;
    END IF;

    UPDATE core.users u
       SET failed_attempts = u.failed_attempts + 1,
           locked_until = CASE WHEN v_delay IS NOT NULL THEN now() + v_delay ELSE NULL END
     WHERE u.id = v_u.id;
    PERFORM core.write_audit(v_u.id, NULL, 'LOGIN', 'user', v_u.id::text, 'DENIED');
    status_code := CASE WHEN v_delay IS NOT NULL THEN 'LOCKED' ELSE 'INVALID' END;
    RETURN NEXT;
  END IF;
END $$;

-- ---------------------------------------------------------------------
-- 6. FITUR GANTI PASSWORD PETUGAS & MANAJEMEN AKUN OPERATOR
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION api.change_staff_password(p_actor uuid, p_old_pw text, p_new_pw text)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = core, public, pg_temp AS $$
DECLARE
  v_u core.users%ROWTYPE;
BEGIN
  SELECT * INTO v_u FROM core.users WHERE id = p_actor FOR UPDATE;
  IF NOT FOUND THEN RETURN 'NOT_FOUND'; END IF;

  IF v_u.password_hash <> crypt(p_old_pw, v_u.password_hash) THEN
    RETURN 'INVALID_OLD_PASSWORD';
  END IF;

  IF p_new_pw IS NULL OR length(trim(p_new_pw)) < 8 THEN
    RETURN 'PASSWORD_TOO_SHORT';
  END IF;

  UPDATE core.users
     SET password_hash = crypt(p_new_pw, gen_salt('bf', 10)),
         must_change_password = false
   WHERE id = p_actor;

  PERFORM core.write_audit(p_actor, NULL, 'PASSWORD_PETUGAS_DIUBAH', 'user', p_actor::text, 'SUCCESS');
  RETURN 'OK';
END $$;

CREATE OR REPLACE FUNCTION api.create_staff_user(
  p_actor uuid,
  p_username text,
  p_full_name text,
  p_title text,
  p_email text,
  p_role_name text,
  p_password text
)
RETURNS TABLE (status_code text, user_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = core, public, pg_temp AS $$
DECLARE
  v_new_id uuid;
  v_role_id uuid;
BEGIN
  IF NOT (core.has_permission(p_actor, 'admin.users.manage') OR core.has_permission(p_actor, 'kpum.election.manage')) THEN
    status_code := 'FORBIDDEN'; RETURN NEXT; RETURN;
  END IF;

  IF p_username IS NULL OR length(trim(p_username)) < 3 OR p_password IS NULL OR length(trim(p_password)) < 8 THEN
    status_code := 'INVALID'; RETURN NEXT; RETURN;
  END IF;

  SELECT id INTO v_role_id FROM core.roles WHERE role_name = trim(p_role_name);
  IF NOT FOUND THEN
    status_code := 'INVALID_ROLE'; RETURN NEXT; RETURN;
  END IF;

  IF EXISTS (SELECT 1 FROM core.users WHERE username = lower(trim(p_username))) THEN
    status_code := 'USERNAME_EXISTS'; RETURN NEXT; RETURN;
  END IF;

  INSERT INTO core.users(username, full_name, title, email, password_hash, status, must_change_password)
  VALUES (
    lower(trim(p_username)),
    trim(p_full_name),
    nullif(trim(p_title), ''),
    nullif(trim(p_email), ''),
    crypt(p_password, gen_salt('bf', 10)),
    'ACTIVE',
    true
  ) RETURNING id INTO v_new_id;

  INSERT INTO core.user_roles(user_id, role_id) VALUES (v_new_id, v_role_id);

  PERFORM core.write_audit(p_actor, NULL, 'AKUN_PETUGAS_DIBUAT', 'user', v_new_id::text, 'SUCCESS',
                           jsonb_build_object('username', lower(trim(p_username)), 'role', p_role_name));

  status_code := 'OK';
  user_id := v_new_id;
  RETURN NEXT;
END $$;

-- Buka kunci akun petugas oleh Admin / Ketua KPUM
CREATE OR REPLACE FUNCTION api.unlock_staff_user(p_actor uuid, p_user_id uuid)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = core, public, pg_temp AS $$
BEGIN
  IF NOT (core.has_permission(p_actor, 'admin.users.manage') OR core.has_permission(p_actor, 'kpum.election.manage')) THEN
    RETURN 'FORBIDDEN';
  END IF;

  UPDATE core.users
     SET failed_attempts = 0, locked_until = NULL
   WHERE id = p_user_id;

  IF NOT FOUND THEN RETURN 'NOT_FOUND'; END IF;

  PERFORM core.write_audit(p_actor, NULL, 'AKUN_PETUGAS_DIBUKA_KUNCI', 'user', p_user_id::text, 'SUCCESS');
  RETURN 'OK';
END $$;

-- ---------------------------------------------------------------------
-- 7. FITUR BUKA KUNCI TOKEN JURUSAN OLEH KPUM (ANTI-DOS NAT KAMPUS)
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION api.unlock_department_tokens(p_actor uuid, p_target_id uuid)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = core, public, pg_temp AS $$
DECLARE
  v_dept_id uuid;
BEGIN
  IF NOT (core.has_permission(p_actor, 'kpum.tokens.manage') OR core.has_permission(p_actor, 'kpum.election.manage')) THEN
    RETURN 'FORBIDDEN';
  END IF;

  -- Cari apakah p_target_id adalah department_id atau id dari department_access_tokens
  IF EXISTS (SELECT 1 FROM core.departments WHERE id = p_target_id) THEN
    v_dept_id := p_target_id;
  ELSE
    SELECT department_id INTO v_dept_id FROM core.department_access_tokens WHERE id = p_target_id;
  END IF;

  IF v_dept_id IS NULL THEN
    RETURN 'NOT_FOUND';
  END IF;

  DELETE FROM core.department_access_attempts WHERE department_id = v_dept_id;
  UPDATE core.department_access_tokens
     SET failed_attempts = 0, locked_until = NULL
   WHERE department_id = v_dept_id;

  PERFORM core.write_audit(p_actor, NULL, 'TOKEN_JURUSAN_DIBUKA_KUNCI', 'department', v_dept_id::text, 'SUCCESS');
  RETURN 'OK';
END $$;

-- ---------------------------------------------------------------------
-- 8. TABEL SESI PETUGAS DI SERVER (Pencabutan Sesi Seketika Saat Logout)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS core.staff_sessions (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES core.users(id) ON DELETE CASCADE,
  session_id  uuid NOT NULL UNIQUE,
  ip_address  text,
  user_agent  text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  expires_at  timestamptz NOT NULL,
  revoked_at  timestamptz
);
CREATE INDEX IF NOT EXISTS ix_staff_sessions_lookup ON core.staff_sessions (session_id, revoked_at);

-- ---------------------------------------------------------------------
-- 9. HAK AKSES PERAN DATABASE
-- ---------------------------------------------------------------------
GRANT SELECT, INSERT, UPDATE ON core.staff_sessions TO pemira_staff_api;
GRANT EXECUTE ON FUNCTION
  api.change_staff_password(uuid, text, text),
  api.create_staff_user(uuid, text, text, text, text, text, text),
  api.unlock_staff_user(uuid, uuid),
  api.unlock_department_tokens(uuid, uuid)
TO pemira_staff_api;

COMMIT;
