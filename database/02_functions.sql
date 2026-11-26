-- =====================================================================
-- PEMIRA POLMED 2026 — FUNGSI TRANSAKSI, VIEW, DAN HAK AKSES
-- Dijalankan SETELAH 01_schema.sql.
--
-- Semua aksi penting dilakukan lewat fungsi schema `api` (SECURITY DEFINER)
-- supaya aturan bisnis ditegakkan di database:
--   api.login_nim        login NIM-saja + sesi + rate limit + kunci sesi ganda
--   api.cast_vote        kirim suara ATOMIK: kunci NIM + simpan ballot anonim
--   api.logout, api.verify_receipt
--   api.bawasra_*        pantau status, tinta, lepas sesi macet, sesi kelas
--   api.*dpt*            impor, validasi, pembekuan, perubahan DPT 2-orang
--   api.run_tally, api.certify_results   rekapitulasi & pengesahan
-- =====================================================================

-- ---------------------------------------------------------------------
-- Pembantu
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION core.write_audit(
  p_actor uuid, p_label text, p_action text, p_object_type text, p_object_id text,
  p_outcome text DEFAULT 'SUCCESS', p_meta jsonb DEFAULT '{}'::jsonb
) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = core, pg_temp AS $$
  INSERT INTO core.audit_logs(actor_user_id, actor_label, action, object_type, object_id, outcome, metadata_redacted)
  VALUES (p_actor, p_label, p_action, p_object_type, p_object_id, p_outcome, p_meta);
$$;

CREATE OR REPLACE FUNCTION api.mask_nim(p_nim text) RETURNS text
LANGUAGE sql IMMUTABLE AS $$ SELECT left(p_nim, 6) || '••••' $$;

-- ---------------------------------------------------------------------
-- 1. LOGIN MAHASISWA — HANYA NIM
-- status_code:
--   OK              sesi dibuat, lanjut ke halaman pilih paslon
--   INVALID_FORMAT  NIM bukan 8–12 digit
--   NOT_FOUND       NIM tidak ada di DPT (arahkan ke koreksi DPT)
--   NOT_ELIGIBLE    ada di DPT tetapi tidak berhak (nonaktif/ditangguhkan/dll)
--   ALREADY_VOTED   NIM SUDAH DIPAKAI -> terkunci otomatis, tidak bisa login lagi
--   SESSION_ACTIVE  NIM sedang dipakai di perangkat lain (anti-iseng)
--   SESSION_CODE_INVALID / WRONG_CLASS  (hanya bila require_session_code = true)
--   RATE_LIMITED    terlalu banyak percobaan gagal
--   NOT_OPEN / CLOSED  pemilihan belum dibuka / sudah ditutup
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION api.login_nim(
  p_election_id  uuid,
  p_nim          text,
  p_device_hash  text DEFAULT NULL,
  p_ip_hash      text DEFAULT NULL,
  p_session_code text DEFAULT NULL
)
RETURNS TABLE (
  status_code text, session_token text, session_expires_at timestamptz,
  student_name text, masked_nim text, prodi_name text, semester_no int, class_label text
)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = core, identity, ballotbox, public, pg_temp AS $$
DECLARE
  v_el      core.elections%ROWTYPE;
  v_nim     text := trim(coalesce(p_nim, ''));
  v_hash    bytea;
  v_fail_n  int;
  v_fail_ip int;
  v_stu     identity.students%ROWTYPE;
  v_elig    identity.voter_eligibility%ROWTYPE;
  v_sup     identity.supervision_sessions%ROWTYPE;
  v_active  identity.voter_sessions%ROWTYPE;
  v_token   text;
  v_window  interval;
BEGIN
  SELECT * INTO v_el FROM core.elections WHERE id = p_election_id;
  IF NOT FOUND THEN status_code := 'NOT_OPEN'; RETURN NEXT; RETURN; END IF;

  v_hash   := digest(v_nim, 'sha256');
  v_window := make_interval(mins => v_el.lockout_minutes);

  -- Jadwal / status
  IF v_el.status IN ('CLOSED','TALLYING','CERTIFIED','ARCHIVED') OR now() > v_el.end_at THEN
    status_code := 'CLOSED'; RETURN NEXT; RETURN;
  ELSIF v_el.status <> 'OPEN' OR now() < v_el.start_at THEN
    status_code := 'NOT_OPEN'; RETURN NEXT; RETURN;
  END IF;

  -- Format NIM
  IF v_nim !~ '^[0-9]{8,12}$' THEN
    INSERT INTO identity.auth_attempts(election_id, nim_hash, ip_hash, device_hash, outcome)
    VALUES (p_election_id, v_hash, p_ip_hash, p_device_hash, 'INVALID_FORMAT');
    status_code := 'INVALID_FORMAT'; RETURN NEXT; RETURN;
  END IF;

  -- Rate limit (anti tebak-tebak NIM). Batas per-IP sengaja longgar: IP kampus
  -- biasanya dipakai bersama dan bukan bukti pelanggaran (panduan 6.2).
  SELECT count(*) INTO v_fail_n FROM identity.auth_attempts a
   WHERE a.election_id = p_election_id AND a.nim_hash = v_hash
     AND a.outcome IN ('SESSION_CODE_INVALID','WRONG_CLASS')
     AND a.created_at > now() - v_window;
  SELECT count(*) INTO v_fail_ip FROM identity.auth_attempts a
   WHERE a.election_id = p_election_id
     AND ((p_ip_hash IS NOT NULL AND a.ip_hash = p_ip_hash) OR (p_device_hash IS NOT NULL AND a.device_hash = p_device_hash))
     AND a.outcome IN ('NOT_FOUND','INVALID_FORMAT','NOT_ELIGIBLE','SESSION_CODE_INVALID','WRONG_CLASS')
     AND a.created_at > now() - v_window;
  IF v_fail_n >= v_el.max_failed_per_nim OR v_fail_ip >= v_el.max_failed_per_ip THEN
    status_code := 'RATE_LIMITED'; RETURN NEXT; RETURN;
  END IF;

  -- Cari mahasiswa & hak pilihnya untuk Pemira ini
  SELECT s.* INTO v_stu FROM identity.students s WHERE s.nim = v_nim;
  IF FOUND THEN
    SELECT e.* INTO v_elig FROM identity.voter_eligibility e
     WHERE e.election_id = p_election_id AND e.student_id = v_stu.id
     FOR UPDATE;                                   -- kunci baris: login & vote serentak aman
  END IF;
  IF v_stu.id IS NULL OR v_elig.id IS NULL THEN
    INSERT INTO identity.auth_attempts(election_id, nim_hash, ip_hash, device_hash, outcome)
    VALUES (p_election_id, v_hash, p_ip_hash, p_device_hash, 'NOT_FOUND');
    status_code := 'NOT_FOUND'; RETURN NEXT; RETURN;
  END IF;

  -- NIM SUDAH DIPAKAI -> terkunci otomatis
  IF v_elig.participation_status = 'VOTED' OR v_elig.eligibility_status = 'VOTED' THEN
    INSERT INTO identity.auth_attempts(election_id, nim_hash, ip_hash, device_hash, outcome)
    VALUES (p_election_id, v_hash, p_ip_hash, p_device_hash, 'ALREADY_VOTED');
    status_code := 'ALREADY_VOTED'; RETURN NEXT; RETURN;
  END IF;

  IF v_elig.eligibility_status <> 'ELIGIBLE' OR v_stu.student_status <> 'AKTIF' THEN
    INSERT INTO identity.auth_attempts(election_id, nim_hash, ip_hash, device_hash, outcome)
    VALUES (p_election_id, v_hash, p_ip_hash, p_device_hash, 'NOT_ELIGIBLE');
    status_code := 'NOT_ELIGIBLE'; RETURN NEXT; RETURN;
  END IF;

  -- Opsional: kode sesi kelas dari BAWASRA (disarankan untuk kelas daring)
  IF v_el.require_session_code THEN
    SELECT ss.* INTO v_sup FROM identity.supervision_sessions ss
     WHERE ss.election_id = p_election_id AND ss.closed_at IS NULL
       AND ss.session_code_hash = digest(upper(trim(coalesce(p_session_code,''))) || p_election_id::text, 'sha256')
     LIMIT 1;
    IF NOT FOUND THEN
      INSERT INTO identity.auth_attempts(election_id, nim_hash, ip_hash, device_hash, outcome)
      VALUES (p_election_id, v_hash, p_ip_hash, p_device_hash, 'SESSION_CODE_INVALID');
      status_code := 'SESSION_CODE_INVALID'; RETURN NEXT; RETURN;
    END IF;
    IF v_sup.class_id IS NOT NULL AND v_stu.class_id IS NOT NULL AND v_sup.class_id <> v_stu.class_id THEN
      INSERT INTO identity.auth_attempts(election_id, nim_hash, ip_hash, device_hash, outcome)
      VALUES (p_election_id, v_hash, p_ip_hash, p_device_hash, 'WRONG_CLASS');
      status_code := 'WRONG_CLASS'; RETURN NEXT; RETURN;
    END IF;
  END IF;

  -- SOP KPUM: Mahasiswa harus terverifikasi identitasnya sebelum mendapatkan akses memilih
  IF v_elig.verification_status = 'UNVERIFIED' THEN
    INSERT INTO identity.auth_attempts(election_id, nim_hash, ip_hash, device_hash, outcome)
    VALUES (p_election_id, v_hash, p_ip_hash, p_device_hash, 'WAITING_VERIFICATION');
    status_code        := 'WAITING_VERIFICATION';
    student_name       := v_stu.full_name;
    masked_nim         := api.mask_nim(v_stu.nim);
    SELECT sp.name INTO prodi_name FROM core.study_programs sp WHERE sp.id = v_stu.study_program_id;
    SELECT c.semester, c.class_name INTO semester_no, class_label FROM core.classes c WHERE c.id = v_stu.class_id;
    RETURN NEXT; RETURN;
  ELSIF v_elig.verification_status = 'REMOTE_PENDING' THEN
    INSERT INTO identity.auth_attempts(election_id, nim_hash, ip_hash, device_hash, outcome)
    VALUES (p_election_id, v_hash, p_ip_hash, p_device_hash, 'REMOTE_SUBMITTED');
    status_code        := 'REMOTE_SUBMITTED';
    student_name       := v_stu.full_name;
    masked_nim         := api.mask_nim(v_stu.nim);
    SELECT sp.name INTO prodi_name FROM core.study_programs sp WHERE sp.id = v_stu.study_program_id;
    SELECT c.semester, c.class_name INTO semester_no, class_label FROM core.classes c WHERE c.id = v_stu.class_id;
    RETURN NEXT; RETURN;
  ELSIF v_elig.verification_status = 'REJECTED' THEN
    INSERT INTO identity.auth_attempts(election_id, nim_hash, ip_hash, device_hash, outcome)
    VALUES (p_election_id, v_hash, p_ip_hash, p_device_hash, 'REJECTED');
    status_code        := 'NOT_ELIGIBLE';
    student_name       := v_stu.full_name;
    masked_nim         := api.mask_nim(v_stu.nim);
    SELECT sp.name INTO prodi_name FROM core.study_programs sp WHERE sp.id = v_stu.study_program_id;
    SELECT c.semester, c.class_name INTO semester_no, class_label FROM core.classes c WHERE c.id = v_stu.class_id;
    RETURN NEXT; RETURN;
  END IF;

  -- Sesi aktif milik NIM ini? (anti pembajakan oleh orang iseng)
  UPDATE identity.voter_sessions s SET status = 'EXPIRED', ended_at = now()
   WHERE s.eligibility_id = v_elig.id AND s.status = 'ACTIVE' AND s.expires_at <= now();

  SELECT s.* INTO v_active FROM identity.voter_sessions s
   WHERE s.eligibility_id = v_elig.id AND s.status = 'ACTIVE' FOR UPDATE;
  IF FOUND THEN
    -- Perangkat yang sama boleh melanjutkan (mis. refresh/tab tertutup);
    -- perangkat lain ditolak sampai sesi berakhir atau dilepas BAWASRA.
    IF p_device_hash IS NOT NULL AND v_active.device_hash = p_device_hash THEN
      UPDATE identity.voter_sessions s SET status = 'REVOKED', ended_at = now() WHERE s.id = v_active.id;
    ELSE
      INSERT INTO identity.auth_attempts(election_id, nim_hash, ip_hash, device_hash, outcome)
      VALUES (p_election_id, v_hash, p_ip_hash, p_device_hash, 'SESSION_ACTIVE');
      PERFORM core.write_audit(NULL, 'SISTEM', 'LOGIN_DITOLAK_SESI_AKTIF', 'voter_eligibility', v_elig.id::text, 'WARNING');
      status_code := 'SESSION_ACTIVE'; RETURN NEXT; RETURN;
    END IF;
  END IF;

  v_token := encode(gen_random_bytes(32), 'hex');
  INSERT INTO identity.voter_sessions(election_id, eligibility_id, token_hash, device_hash, ip_hash,
                                      supervision_session_id, expires_at)
  VALUES (p_election_id, v_elig.id, digest(v_token, 'sha256'), p_device_hash, p_ip_hash,
          v_sup.id, now() + make_interval(mins => v_el.session_ttl_minutes));
  INSERT INTO identity.auth_attempts(election_id, nim_hash, ip_hash, device_hash, outcome)
  VALUES (p_election_id, v_hash, p_ip_hash, p_device_hash, 'OK');

  status_code        := 'OK';
  session_token      := v_token;
  session_expires_at := now() + make_interval(mins => v_el.session_ttl_minutes);
  student_name       := v_stu.full_name;
  masked_nim         := api.mask_nim(v_stu.nim);
  SELECT sp.name INTO prodi_name FROM core.study_programs sp WHERE sp.id = v_stu.study_program_id;
  SELECT c.semester, c.class_name INTO semester_no, class_label FROM core.classes c WHERE c.id = v_stu.class_id;
  RETURN NEXT;
END $$;

-- ---------------------------------------------------------------------
-- 2. KIRIM SUARA — satu transaksi atomik (panduan 5.3, 12.1)
-- status_code: OK, SESSION_INVALID, SESSION_EXPIRED, ALREADY_VOTED,
--              NOT_ELIGIBLE, CLOSED, INVALID_CANDIDATE
-- receipt_code hanya dikembalikan SEKALI dan TIDAK disimpan; yang tersimpan
-- hanya hash-nya di ballots. Jadi tanda terima tidak bisa dihubungkan ke NIM.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION api.cast_vote(p_session_token text, p_ticket_id uuid)
RETURNS TABLE (status_code text, receipt_code text)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = core, identity, ballotbox, public, pg_temp AS $$
DECLARE
  v_th     bytea := digest(coalesce(p_session_token, ''), 'sha256');
  v_peek   identity.voter_sessions%ROWTYPE;
  v_sess   identity.voter_sessions%ROWTYPE;
  v_elig   identity.voter_eligibility%ROWTYPE;
  v_el     core.elections%ROWTYPE;
  v_receipt text;
  v_rhash  bytea;
  v_hour   timestamptz := date_trunc('hour', now());
  v_channel text;
BEGIN
  SELECT s.* INTO v_peek FROM identity.voter_sessions s WHERE s.token_hash = v_th;
  IF NOT FOUND THEN status_code := 'SESSION_INVALID'; RETURN NEXT; RETURN; END IF;

  -- Urutan kunci SAMA dengan login_nim: hak pilih dulu, baru sesi (hindari deadlock)
  SELECT e.* INTO v_elig FROM identity.voter_eligibility e WHERE e.id = v_peek.eligibility_id FOR UPDATE;
  SELECT s.* INTO v_sess FROM identity.voter_sessions s WHERE s.id = v_peek.id FOR UPDATE;

  IF v_elig.participation_status = 'VOTED' OR v_sess.status = 'COMPLETED' THEN
    status_code := 'ALREADY_VOTED'; RETURN NEXT; RETURN;          -- klik ganda / dua tab / dua request
  END IF;
  IF v_sess.status <> 'ACTIVE' THEN status_code := 'SESSION_INVALID'; RETURN NEXT; RETURN; END IF;
  IF v_sess.expires_at <= now() THEN
    UPDATE identity.voter_sessions s SET status = 'EXPIRED', ended_at = now() WHERE s.id = v_sess.id;
    status_code := 'SESSION_EXPIRED'; RETURN NEXT; RETURN;
  END IF;

  SELECT * INTO v_el FROM core.elections WHERE id = v_sess.election_id;
  IF v_el.status <> 'OPEN' OR now() < v_el.start_at OR now() > v_el.end_at THEN
    status_code := 'CLOSED'; RETURN NEXT; RETURN;
  END IF;
  IF v_elig.eligibility_status <> 'ELIGIBLE' OR v_elig.verification_status <> 'VERIFIED' THEN status_code := 'NOT_ELIGIBLE'; RETURN NEXT; RETURN; END IF;

  IF NOT EXISTS (SELECT 1 FROM core.candidate_tickets t
                 WHERE t.id = p_ticket_id AND t.election_id = v_sess.election_id AND t.status = 'PUBLISHED') THEN
    status_code := 'INVALID_CANDIDATE'; RETURN NEXT; RETURN;
  END IF;

  SELECT ss.mode INTO v_channel FROM identity.supervision_sessions ss WHERE ss.id = v_sess.supervision_session_id;

  -- (a) Kunci NIM: sisi identitas — tidak tahu pilihan
  PERFORM set_config('pemira.allow_eligibility_change', 'on', true);
  UPDATE identity.voter_eligibility e
     SET eligibility_status = 'VOTED', participation_status = 'VOTED',
         participation_recorded_at = now(), voted_channel = v_channel
   WHERE e.id = v_elig.id;
  PERFORM set_config('pemira.allow_eligibility_change', 'off', true);

  UPDATE identity.voter_sessions s SET status = 'COMPLETED', ended_at = now() WHERE s.id = v_sess.id;

  -- (b) Simpan surat suara: sisi kotak suara — tidak tahu siapa
  LOOP
    v_receipt := 'PMR-' || upper(encode(gen_random_bytes(2), 'hex')) || '-' || upper(encode(gen_random_bytes(2), 'hex'));
    v_rhash   := digest(v_receipt, 'sha256');
    BEGIN
      INSERT INTO ballotbox.anonymous_tokens(election_id, token_hash, issued_at, expires_at, redeemed_at, status)
      VALUES (v_sess.election_id, v_rhash, v_hour, v_el.end_at, v_hour, 'REDEEMED');
      INSERT INTO ballotbox.ballots(election_id, candidate_ticket_id, anonymous_token_hash, cast_at)
      VALUES (v_sess.election_id, p_ticket_id, v_rhash, v_hour);
      EXIT;
    EXCEPTION WHEN unique_violation THEN
      NULL;                                       -- kode kebetulan kembar: buat ulang
    END;
  END LOOP;

  -- Audit mencatat HAK PILIH dipakai, tanpa pilihan kandidat dan tanpa kode tanda terima
  PERFORM core.write_audit(NULL, 'MAHASISWA', 'HAK_PILIH_DIGUNAKAN', 'voter_eligibility', v_elig.id::text);

  status_code := 'OK'; receipt_code := v_receipt; RETURN NEXT;
END $$;

CREATE OR REPLACE FUNCTION api.logout(p_session_token text) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = identity, public, pg_temp AS $$
  UPDATE identity.voter_sessions
     SET status = 'REVOKED', ended_at = now()
   WHERE token_hash = digest(coalesce(p_session_token,''), 'sha256') AND status = 'ACTIVE';
$$;

CREATE OR REPLACE FUNCTION api.verify_receipt(p_election_id uuid, p_receipt text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ballotbox, public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM ballotbox.ballots b
                  WHERE b.election_id = p_election_id
                    AND b.anonymous_token_hash = digest(upper(trim(coalesce(p_receipt,''))), 'sha256'));
$$;

-- Perapian sesi kedaluwarsa + pembukaan/penutupan otomatis sesuai jadwal.
-- Panggil tiap menit dari scheduler backend / pg_cron.
CREATE OR REPLACE FUNCTION api.tick() RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = core, identity, public, pg_temp AS $$
BEGIN
  UPDATE identity.voter_sessions SET status = 'EXPIRED', ended_at = now()
   WHERE status = 'ACTIVE' AND expires_at <= now();
  UPDATE core.elections SET status = 'OPEN'
   WHERE status = 'SCHEDULED' AND now() >= start_at AND now() < end_at AND dpt_frozen_at IS NOT NULL;
  UPDATE core.elections SET status = 'CLOSED'
   WHERE status = 'OPEN' AND now() >= end_at;
END $$;

-- ---------------------------------------------------------------------
-- 3. LOGIN PETUGAS (KPUM / BAWASRA / ADMIN)
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION api.staff_login(p_username text, p_password text)
RETURNS TABLE (status_code text, user_id uuid, full_name text, title text, roles text[], mfa_required boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = core, public, pg_temp AS $$
DECLARE v_u core.users%ROWTYPE;
BEGIN
  SELECT * INTO v_u FROM core.users u WHERE u.username = lower(trim(p_username)) FOR UPDATE;
  IF NOT FOUND THEN
    status_code := 'INVALID'; RETURN NEXT; RETURN;      -- pesan sama agar username tidak bisa ditebak
  END IF;
  IF v_u.status <> 'ACTIVE' THEN status_code := 'INVALID'; RETURN NEXT; RETURN; END IF;
  IF v_u.locked_until IS NOT NULL AND v_u.locked_until > now() THEN
    status_code := 'LOCKED'; RETURN NEXT; RETURN;
  END IF;

  IF v_u.password_hash = crypt(p_password, v_u.password_hash) THEN
    UPDATE core.users u SET failed_attempts = 0, locked_until = NULL, last_login_at = now() WHERE u.id = v_u.id;
    PERFORM core.write_audit(v_u.id, NULL, 'LOGIN', 'user', v_u.id::text);
    status_code := 'OK'; user_id := v_u.id; full_name := v_u.full_name; title := v_u.title;
    SELECT coalesce(array_agg(r.role_name ORDER BY r.role_name), '{}') INTO roles
      FROM core.user_roles ur JOIN core.roles r ON r.id = ur.role_id WHERE ur.user_id = v_u.id;
    mfa_required := v_u.mfa_enabled;
    RETURN NEXT;
  ELSE
    UPDATE core.users u
       SET failed_attempts = u.failed_attempts + 1,
           locked_until = CASE WHEN u.failed_attempts + 1 >= 5 THEN now() + interval '15 minutes' END
     WHERE u.id = v_u.id;
    PERFORM core.write_audit(v_u.id, NULL, 'LOGIN', 'user', v_u.id::text, 'DENIED');
    status_code := 'INVALID'; RETURN NEXT;
  END IF;
END $$;

-- ---------------------------------------------------------------------
-- 4. BAWASRA — pengawasan lapangan: sesi kelas, cek status, tinta, lepas sesi
-- ---------------------------------------------------------------------
-- Membuka sesi pengawasan kelas. Bila elections.require_session_code = true,
-- BAWASRA membagikan kode sesi (ditampilkan SEKALI) kepada kelas tsb.
CREATE OR REPLACE FUNCTION api.start_supervision_session(
  p_actor uuid, p_election_id uuid, p_class_id uuid, p_mode text, p_location text DEFAULT NULL
) RETURNS TABLE (status_code text, supervision_session_id uuid, session_code text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = core, identity, public, pg_temp AS $$
DECLARE
  v_code text := '';
  v_alpha constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';   -- tanpa huruf/angka mirip (0/O, 1/I)
  i int;
  v_id uuid;
BEGIN
  IF NOT core.has_permission(p_actor, 'bawasra.session.manage') THEN
    PERFORM core.write_audit(p_actor, NULL, 'SESI_PENGAWASAN_DIBUKA', 'election', p_election_id::text, 'DENIED');
    status_code := 'FORBIDDEN'; RETURN NEXT; RETURN;
  END IF;
  IF p_mode NOT IN ('LURING','DARING') THEN status_code := 'INVALID'; RETURN NEXT; RETURN; END IF;
  FOR i IN 1..6 LOOP
    v_code := v_code || substr(v_alpha, 1 + floor(random() * length(v_alpha))::int, 1);
  END LOOP;
  INSERT INTO identity.supervision_sessions(election_id, class_id, supervisor_id, mode, location_note, session_code_hash)
  VALUES (p_election_id, p_class_id, p_actor, p_mode, p_location, digest(v_code || p_election_id::text, 'sha256'))
  RETURNING id INTO v_id;
  PERFORM core.write_audit(p_actor, NULL, 'SESI_PENGAWASAN_DIBUKA', 'supervision_session', v_id::text);
  status_code := 'OK'; supervision_session_id := v_id; session_code := v_code; RETURN NEXT;
END $$;

CREATE OR REPLACE FUNCTION api.close_supervision_session(p_actor uuid, p_session_id uuid, p_notes text DEFAULT NULL)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = core, identity, public, pg_temp AS $$
BEGIN
  IF NOT core.has_permission(p_actor, 'bawasra.session.manage') THEN RETURN 'FORBIDDEN'; END IF;
  UPDATE identity.supervision_sessions SET closed_at = now(), notes = coalesce(p_notes, notes)
   WHERE id = p_session_id AND closed_at IS NULL;
  IF NOT FOUND THEN RETURN 'NOT_FOUND'; END IF;
  PERFORM core.write_audit(p_actor, NULL, 'SESI_PENGAWASAN_DITUTUP', 'supervision_session', p_session_id::text);
  RETURN 'OK';
END $$;

-- Cek cepat di lapangan: "apakah NIM ini sudah memilih / sudah bertinta?"
CREATE OR REPLACE FUNCTION api.bawasra_lookup(p_actor uuid, p_election_id uuid, p_nim text)
RETURNS TABLE (status_code text, full_name text, class_label text, prodi_name text,
               has_voted boolean, ink_marked boolean, has_active_session boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = core, identity, public, pg_temp AS $$
DECLARE v_elig identity.voter_eligibility%ROWTYPE; v_stu identity.students%ROWTYPE;
BEGIN
  IF NOT core.has_permission(p_actor, 'bawasra.voter_status.view') THEN
    status_code := 'FORBIDDEN'; RETURN NEXT; RETURN;
  END IF;
  SELECT s.* INTO v_stu FROM identity.students s WHERE s.nim = trim(p_nim);
  IF NOT FOUND THEN status_code := 'NOT_FOUND'; RETURN NEXT; RETURN; END IF;
  SELECT e.* INTO v_elig FROM identity.voter_eligibility e WHERE e.election_id = p_election_id AND e.student_id = v_stu.id;
  IF NOT FOUND THEN status_code := 'NOT_FOUND'; RETURN NEXT; RETURN; END IF;
  status_code := 'OK';
  full_name   := v_stu.full_name;
  SELECT c.class_name INTO class_label FROM core.classes c WHERE c.id = v_stu.class_id;
  SELECT sp.name INTO prodi_name FROM core.study_programs sp WHERE sp.id = v_stu.study_program_id;
  has_voted := v_elig.participation_status = 'VOTED';
  ink_marked := EXISTS (SELECT 1 FROM identity.ink_marks m WHERE m.eligibility_id = v_elig.id);
  has_active_session := EXISTS (SELECT 1 FROM identity.voter_sessions s
                                 WHERE s.eligibility_id = v_elig.id AND s.status = 'ACTIVE' AND s.expires_at > now());
  RETURN NEXT;
END $$;

-- Catat tinta jari setelah mahasiswa terbukti sudah memilih.
-- OK | NOT_VOTED (JANGAN beri tinta) | ALREADY_MARKED | NOT_APPLICABLE_DARING | NOT_FOUND | FORBIDDEN
CREATE OR REPLACE FUNCTION api.mark_ink(
  p_actor uuid, p_election_id uuid, p_nim text, p_supervision_session_id uuid DEFAULT NULL, p_note text DEFAULT NULL
) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = core, identity, public, pg_temp AS $$
DECLARE v_stu identity.students%ROWTYPE; v_elig identity.voter_eligibility%ROWTYPE; v_mode text;
BEGIN
  IF NOT core.has_permission(p_actor, 'bawasra.ink.mark') THEN RETURN 'FORBIDDEN'; END IF;
  SELECT s.* INTO v_stu FROM identity.students s WHERE s.nim = trim(p_nim);
  IF NOT FOUND THEN RETURN 'NOT_FOUND'; END IF;
  SELECT e.* INTO v_elig FROM identity.voter_eligibility e WHERE e.election_id = p_election_id AND e.student_id = v_stu.id;
  IF NOT FOUND THEN RETURN 'NOT_FOUND'; END IF;
  IF v_elig.participation_status <> 'VOTED' THEN RETURN 'NOT_VOTED'; END IF;
  IF EXISTS (SELECT 1 FROM identity.ink_marks m WHERE m.eligibility_id = v_elig.id) THEN RETURN 'ALREADY_MARKED'; END IF;
  IF p_supervision_session_id IS NOT NULL THEN
    SELECT ss.mode INTO v_mode FROM identity.supervision_sessions ss WHERE ss.id = p_supervision_session_id;
    IF v_mode = 'DARING' THEN RETURN 'NOT_APPLICABLE_DARING'; END IF;
  END IF;
  INSERT INTO identity.ink_marks(eligibility_id, supervision_session_id, marked_by, note)
  VALUES (v_elig.id, p_supervision_session_id, p_actor, p_note);
  PERFORM core.write_audit(p_actor, NULL, 'TINTA_DICATAT', 'voter_eligibility', v_elig.id::text);
  RETURN 'OK';
END $$;

-- Lepas sesi yang macet (mis. HP mati saat memilih). Tidak menghapus VOTED.
CREATE OR REPLACE FUNCTION api.release_voter_session(p_actor uuid, p_election_id uuid, p_nim text, p_reason text)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = core, identity, public, pg_temp AS $$
DECLARE v_n int;
BEGIN
  IF NOT core.has_permission(p_actor, 'bawasra.session.release') THEN RETURN 'FORBIDDEN'; END IF;
  IF p_reason IS NULL OR length(trim(p_reason)) < 5 THEN RETURN 'REASON_REQUIRED'; END IF;
  UPDATE identity.voter_sessions s SET status = 'REVOKED', ended_at = now()
   FROM identity.voter_eligibility e JOIN identity.students st ON st.id = e.student_id
   WHERE s.eligibility_id = e.id AND e.election_id = p_election_id AND st.nim = trim(p_nim) AND s.status = 'ACTIVE';
  GET DIAGNOSTICS v_n = ROW_COUNT;
  PERFORM core.write_audit(p_actor, NULL, 'SESI_PEMILIH_DILEPAS', 'election', p_election_id::text,
                           CASE WHEN v_n > 0 THEN 'SUCCESS' ELSE 'WARNING' END, jsonb_build_object('reason', p_reason));
  RETURN CASE WHEN v_n > 0 THEN 'OK' ELSE 'NO_ACTIVE_SESSION' END;
END $$;

-- ---------------------------------------------------------------------
-- 5. KPUM — DPT (impor -> validasi -> commit -> bekukan -> perubahan 2 orang)
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION api.validate_dpt_import(p_actor uuid, p_batch_id uuid) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = core, identity, public, pg_temp AS $$
DECLARE v_total int; v_valid int;
BEGIN
  IF NOT core.has_permission(p_actor, 'kpum.dpt.import') THEN RETURN 'FORBIDDEN'; END IF;

  UPDATE identity.dpt_import_rows r SET validation_status = 'VALID', error_message = NULL
   WHERE r.batch_id = p_batch_id;

  UPDATE identity.dpt_import_rows r SET validation_status='REJECTED', error_message='NIM tidak valid (harus 8–12 digit)'
   WHERE r.batch_id = p_batch_id AND (r.nim IS NULL OR r.nim !~ '^[0-9]{8,12}$');
  UPDATE identity.dpt_import_rows r SET validation_status='REJECTED', error_message='Nama wajib diisi'
   WHERE r.batch_id = p_batch_id AND r.validation_status='VALID' AND (r.full_name IS NULL OR length(trim(r.full_name)) = 0);
  UPDATE identity.dpt_import_rows r SET validation_status='REJECTED', error_message='NIM duplikat dalam file'
   WHERE r.batch_id = p_batch_id AND r.nim IN (SELECT nim FROM identity.dpt_import_rows WHERE batch_id = p_batch_id AND nim IS NOT NULL GROUP BY nim HAVING count(*) > 1);
  UPDATE identity.dpt_import_rows r SET validation_status='REJECTED', error_message='Kode prodi tidak ada di master'
   WHERE r.batch_id = p_batch_id AND r.validation_status='VALID'
     AND NOT EXISTS (SELECT 1 FROM core.study_programs sp WHERE sp.code = r.study_program_code AND sp.is_active);
  UPDATE identity.dpt_import_rows r SET validation_status='REJECTED', error_message='Semester di luar 1–14'
   WHERE r.batch_id = p_batch_id AND r.validation_status='VALID' AND (r.semester IS NULL OR r.semester NOT BETWEEN 1 AND 14);
  UPDATE identity.dpt_import_rows r SET validation_status='REJECTED', error_message='Kelas tidak cocok dengan master (masuk antrean koreksi)'
   WHERE r.batch_id = p_batch_id AND r.validation_status='VALID' AND r.class_name IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM core.classes c JOIN core.study_programs sp ON sp.id = c.study_program_id
                      WHERE sp.code = r.study_program_code AND c.class_name = r.class_name AND c.is_active);
  UPDATE identity.dpt_import_rows r SET validation_status='REJECTED', error_message='Status mahasiswa tidak dikenal'
   WHERE r.batch_id = p_batch_id AND r.validation_status='VALID' AND coalesce(r.student_status,'AKTIF') NOT IN ('AKTIF','NONAKTIF','CUTI','LULUS');

  SELECT count(*), count(*) FILTER (WHERE validation_status = 'VALID') INTO v_total, v_valid
    FROM identity.dpt_import_rows WHERE batch_id = p_batch_id;
  UPDATE identity.dpt_import_batches SET total_rows = v_total, valid_rows = v_valid,
         rejected_rows = v_total - v_valid, status = 'VALIDATED'
   WHERE id = p_batch_id AND status IN ('STAGED','VALIDATED');
  PERFORM core.write_audit(p_actor, NULL, 'DPT_DIVALIDASI', 'dpt_import_batch', p_batch_id::text, 'SUCCESS',
                           jsonb_build_object('total', v_total, 'valid', v_valid));
  RETURN 'OK';
END $$;

CREATE OR REPLACE FUNCTION api.commit_dpt_import(p_actor uuid, p_batch_id uuid) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = core, identity, public, pg_temp AS $$
DECLARE v_b identity.dpt_import_batches%ROWTYPE; v_el core.elections%ROWTYPE;
BEGIN
  IF NOT core.has_permission(p_actor, 'kpum.dpt.import') THEN RETURN 'FORBIDDEN'; END IF;
  SELECT * INTO v_b FROM identity.dpt_import_batches WHERE id = p_batch_id FOR UPDATE;
  IF NOT FOUND THEN RETURN 'NOT_FOUND'; END IF;
  IF v_b.status <> 'VALIDATED' THEN RETURN 'NOT_VALIDATED'; END IF;
  SELECT * INTO v_el FROM core.elections WHERE id = v_b.election_id;
  IF v_el.dpt_frozen_at IS NOT NULL THEN RETURN 'DPT_FROZEN'; END IF;   -- setelah beku: pakai perubahan 2-orang

  INSERT INTO identity.students(nim, full_name, study_program_id, class_id, student_status, source_updated_at)
  SELECT r.nim, trim(r.full_name), sp.id, c.id, coalesce(r.student_status, 'AKTIF'), now()
    FROM identity.dpt_import_rows r
    JOIN core.study_programs sp ON sp.code = r.study_program_code
    LEFT JOIN core.classes c ON c.study_program_id = sp.id AND c.class_name = r.class_name AND c.is_active
   WHERE r.batch_id = p_batch_id AND r.validation_status = 'VALID'
  ON CONFLICT (nim) DO UPDATE
     SET full_name = EXCLUDED.full_name, study_program_id = EXCLUDED.study_program_id,
         class_id = EXCLUDED.class_id, student_status = EXCLUDED.student_status, source_updated_at = now();

  INSERT INTO identity.voter_eligibility(election_id, student_id, eligibility_status, verified_at)
  SELECT v_b.election_id, s.id,
         CASE WHEN s.student_status = 'AKTIF' THEN 'ELIGIBLE' ELSE 'INELIGIBLE' END, now()
    FROM identity.dpt_import_rows r JOIN identity.students s ON s.nim = r.nim
   WHERE r.batch_id = p_batch_id AND r.validation_status = 'VALID'
  ON CONFLICT (election_id, student_id) DO NOTHING;

  UPDATE identity.dpt_import_batches SET status = 'COMMITTED', committed_at = now() WHERE id = p_batch_id;
  PERFORM core.write_audit(p_actor, NULL, 'DPT_DIIMPOR', 'dpt_import_batch', p_batch_id::text, 'SUCCESS',
                           jsonb_build_object('rows', v_b.valid_rows, 'checksum', v_b.checksum_sha256));
  RETURN 'OK';
END $$;

CREATE OR REPLACE FUNCTION api.freeze_dpt(p_actor uuid, p_election_id uuid) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = core, identity, public, pg_temp AS $$
BEGIN
  IF NOT core.has_permission(p_actor, 'kpum.dpt.freeze') THEN RETURN 'FORBIDDEN'; END IF;
  UPDATE core.elections SET dpt_frozen_at = now() WHERE id = p_election_id AND dpt_frozen_at IS NULL;
  IF NOT FOUND THEN RETURN 'ALREADY_FROZEN_OR_NOT_FOUND'; END IF;
  PERFORM core.write_audit(p_actor, NULL, 'KUNCI_DPT', 'election', p_election_id::text);
  RETURN 'OK';
END $$;

-- Perubahan setelah DPT beku: diajukan satu petugas, DISETUJUI petugas lain.
CREATE OR REPLACE FUNCTION api.request_dpt_change(p_actor uuid, p_election_id uuid, p_nim text, p_new_status text, p_reason text)
RETURNS TABLE (status_code text, request_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = core, identity, public, pg_temp AS $$
DECLARE v_elig identity.voter_eligibility%ROWTYPE; v_id uuid;
BEGIN
  IF NOT core.has_permission(p_actor, 'kpum.dpt.change') THEN status_code := 'FORBIDDEN'; RETURN NEXT; RETURN; END IF;
  SELECT e.* INTO v_elig FROM identity.voter_eligibility e JOIN identity.students s ON s.id = e.student_id
   WHERE e.election_id = p_election_id AND s.nim = trim(p_nim);
  IF NOT FOUND THEN status_code := 'NOT_FOUND'; RETURN NEXT; RETURN; END IF;
  IF v_elig.participation_status = 'VOTED' THEN status_code := 'ALREADY_VOTED'; RETURN NEXT; RETURN; END IF;
  INSERT INTO identity.dpt_change_requests(election_id, eligibility_id, old_status, new_status, reason, requested_by)
  VALUES (p_election_id, v_elig.id, v_elig.eligibility_status, p_new_status, p_reason, p_actor) RETURNING id INTO v_id;
  PERFORM core.write_audit(p_actor, NULL, 'PERUBAHAN_DPT_DIAJUKAN', 'dpt_change_request', v_id::text);
  status_code := 'OK'; request_id := v_id; RETURN NEXT;
END $$;

CREATE OR REPLACE FUNCTION api.approve_dpt_change(p_actor uuid, p_request_id uuid) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = core, identity, public, pg_temp AS $$
DECLARE v_r identity.dpt_change_requests%ROWTYPE;
BEGIN
  IF NOT core.has_permission(p_actor, 'kpum.dpt.approve') THEN RETURN 'FORBIDDEN'; END IF;
  SELECT * INTO v_r FROM identity.dpt_change_requests WHERE id = p_request_id FOR UPDATE;
  IF NOT FOUND THEN RETURN 'NOT_FOUND'; END IF;
  IF v_r.approved_by IS NOT NULL THEN RETURN 'ALREADY_APPROVED'; END IF;
  IF v_r.requested_by = p_actor THEN RETURN 'SELF_APPROVAL_NOT_ALLOWED'; END IF;
  PERFORM set_config('pemira.allow_eligibility_change', 'on', true);
  UPDATE identity.voter_eligibility SET eligibility_status = v_r.new_status WHERE id = v_r.eligibility_id;
  PERFORM set_config('pemira.allow_eligibility_change', 'off', true);
  UPDATE identity.dpt_change_requests SET approved_by = p_actor, approved_at = now() WHERE id = p_request_id;
  PERFORM core.write_audit(p_actor, NULL, 'PERUBAHAN_DPT_DISETUJUI', 'dpt_change_request', p_request_id::text);
  RETURN 'OK';
END $$;

-- ---------------------------------------------------------------------
-- 6. KPUM — status Pemira, rekapitulasi, pengesahan
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION api.set_election_status(p_actor uuid, p_election_id uuid, p_new text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = core, identity, public, pg_temp AS $$
DECLARE v_el core.elections%ROWTYPE;
BEGIN
  IF NOT core.has_permission(p_actor, 'kpum.election.manage') THEN RETURN 'FORBIDDEN'; END IF;
  SELECT * INTO v_el FROM core.elections WHERE id = p_election_id FOR UPDATE;
  IF NOT FOUND THEN RETURN 'NOT_FOUND'; END IF;
  IF p_new IN ('SCHEDULED','OPEN') THEN
    IF v_el.dpt_frozen_at IS NULL THEN RETURN 'DPT_NOT_FROZEN'; END IF;
    IF (SELECT count(*) FROM core.candidate_tickets t WHERE t.election_id = p_election_id AND t.status = 'PUBLISHED') < 2 THEN
      RETURN 'NEED_AT_LEAST_2_PUBLISHED_TICKETS';
    END IF;
  END IF;
  UPDATE core.elections SET status = p_new WHERE id = p_election_id;
  PERFORM core.write_audit(p_actor, NULL, 'STATUS_PEMIRA_DIUBAH', 'election', p_election_id::text, 'SUCCESS',
                           jsonb_build_object('from', v_el.status, 'to', p_new));
  RETURN 'OK';
END $$;

CREATE OR REPLACE FUNCTION api.run_tally(p_actor uuid, p_election_id uuid)
RETURNS TABLE (status_code text, tally_run_id uuid, total_ballots int, total_voted int, reconciled boolean, result_hash text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = core, identity, ballotbox, public, pg_temp AS $$
DECLARE v_el core.elections%ROWTYPE; v_run uuid; v_b int; v_v int; v_hash text;
BEGIN
  IF NOT core.has_permission(p_actor, 'kpum.tally.run') THEN status_code := 'FORBIDDEN'; RETURN NEXT; RETURN; END IF;
  SELECT * INTO v_el FROM core.elections WHERE id = p_election_id FOR UPDATE;
  IF NOT FOUND THEN status_code := 'NOT_FOUND'; RETURN NEXT; RETURN; END IF;
  IF v_el.status NOT IN ('CLOSED','TALLYING') THEN status_code := 'ELECTION_NOT_CLOSED'; RETURN NEXT; RETURN; END IF;
  IF v_el.status = 'CLOSED' THEN UPDATE core.elections SET status = 'TALLYING' WHERE id = p_election_id; END IF;

  INSERT INTO ballotbox.tally_runs(election_id, started_by) VALUES (p_election_id, p_actor) RETURNING id INTO v_run;

  INSERT INTO ballotbox.tally_results(tally_run_id, candidate_ticket_id, votes)
  SELECT v_run, t.id, count(b.id)
    FROM core.candidate_tickets t
    LEFT JOIN ballotbox.ballots b ON b.candidate_ticket_id = t.id AND b.election_id = t.election_id AND b.ballot_status = 'VALID'
   WHERE t.election_id = p_election_id AND t.status = 'PUBLISHED'
   GROUP BY t.id;

  SELECT coalesce(sum(r.votes), 0) INTO v_b FROM ballotbox.tally_results r WHERE r.tally_run_id = v_run;
  SELECT count(*) INTO v_v FROM identity.voter_eligibility e
   WHERE e.election_id = p_election_id AND e.participation_status = 'VOTED';
  SELECT encode(digest(string_agg(t.ticket_number || ':' || r.votes, '|' ORDER BY t.ticket_number) || '#' || v_b, 'sha256'), 'hex')
    INTO v_hash
    FROM ballotbox.tally_results r JOIN core.candidate_tickets t ON t.id = r.candidate_ticket_id
   WHERE r.tally_run_id = v_run;

  UPDATE ballotbox.tally_runs SET completed_at = now(), total_ballots = v_b, total_voted = v_v,
         reconciled = (v_b = v_v), result_hash = v_hash, status = 'COMPLETED'
   WHERE id = v_run;
  PERFORM core.write_audit(p_actor, NULL, 'REKAP_DIJALANKAN', 'tally_run', v_run::text,
                           CASE WHEN v_b = v_v THEN 'SUCCESS' ELSE 'WARNING' END,
                           jsonb_build_object('ballots', v_b, 'voted', v_v));
  status_code := 'OK'; tally_run_id := v_run; total_ballots := v_b; total_voted := v_v;
  reconciled := (v_b = v_v); result_hash := v_hash; RETURN NEXT;
END $$;

CREATE OR REPLACE FUNCTION api.certify_results(p_actor uuid, p_election_id uuid, p_tally_run_id uuid) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = core, ballotbox, public, pg_temp AS $$
DECLARE v_run ballotbox.tally_runs%ROWTYPE;
BEGIN
  IF NOT core.has_permission(p_actor, 'kpum.results.certify') THEN RETURN 'FORBIDDEN'; END IF;
  SELECT * INTO v_run FROM ballotbox.tally_runs WHERE id = p_tally_run_id AND election_id = p_election_id FOR UPDATE;
  IF NOT FOUND THEN RETURN 'NOT_FOUND'; END IF;
  IF v_run.status <> 'COMPLETED' THEN RETURN 'RUN_NOT_COMPLETED'; END IF;
  IF v_run.reconciled IS DISTINCT FROM true THEN RETURN 'NOT_RECONCILED'; END IF;   -- selisih harus diselidiki dulu
  IF v_run.started_by = p_actor THEN RETURN 'SELF_CERTIFICATION_NOT_ALLOWED'; END IF; -- pemisahan tugas
  UPDATE ballotbox.tally_runs SET status = 'CERTIFIED', certified_by = p_actor, certified_at = now() WHERE id = p_tally_run_id;
  UPDATE core.elections SET status = 'CERTIFIED' WHERE id = p_election_id;
  PERFORM core.write_audit(p_actor, NULL, 'HASIL_DISAHKAN', 'tally_run', p_tally_run_id::text);
  RETURN 'OK';
END $$;

-- ---------------------------------------------------------------------
-- 7. VIEW AGREGAT (dashboard publik / BAWASRA / KPUM) — panduan 7.1, 10.4
-- Tidak ada view yang menyentuh tabel ballots kecuali hasil yang SUDAH DISAHKAN.
-- ---------------------------------------------------------------------
CREATE OR REPLACE VIEW api.v_election_public AS
  SELECT id AS election_id, name, status, start_at, end_at FROM core.elections WHERE status <> 'DRAFT';

CREATE OR REPLACE VIEW api.v_turnout AS
  SELECT e.election_id,
         count(*) FILTER (WHERE e.eligibility_status IN ('ELIGIBLE','VOTED'))                    AS total_dpt,
         count(*) FILTER (WHERE e.participation_status = 'VOTED')                                AS voted,
         count(*) FILTER (WHERE e.eligibility_status = 'ELIGIBLE')                               AS not_voted,
         round(100.0 * count(*) FILTER (WHERE e.participation_status = 'VOTED')
               / nullif(count(*) FILTER (WHERE e.eligibility_status IN ('ELIGIBLE','VOTED')), 0), 1) AS participation_pct,
         now()                                                                                   AS updated_at
    FROM identity.voter_eligibility e GROUP BY e.election_id;

-- Statistik per prodi: jumlah sudah memilih DISEMBUNYIKAN bila kelompok < min_group_size_public
CREATE OR REPLACE VIEW api.v_turnout_by_prodi AS
  SELECT e.election_id, sp.name AS prodi,
         count(*) AS total,
         CASE WHEN count(*) >= max(el.min_group_size_public) THEN count(*) FILTER (WHERE e.participation_status = 'VOTED') END AS voted,
         CASE WHEN count(*) >= max(el.min_group_size_public)
              THEN round(100.0 * count(*) FILTER (WHERE e.participation_status = 'VOTED') / count(*), 1) END AS participation_pct
    FROM identity.voter_eligibility e
    JOIN identity.students s ON s.id = e.student_id
    JOIN core.study_programs sp ON sp.id = s.study_program_id
    JOIN core.elections el ON el.id = e.election_id
   WHERE e.eligibility_status IN ('ELIGIBLE','VOTED')
   GROUP BY e.election_id, sp.name;

-- Tren per jam diambil dari sisi IDENTITAS (waktu hak pilih dipakai), bukan dari ballots
CREATE OR REPLACE VIEW api.v_turnout_hourly AS
  SELECT election_id, date_trunc('hour', participation_recorded_at) AS hour_start, count(*) AS votes
    FROM identity.voter_eligibility
   WHERE participation_status = 'VOTED'
   GROUP BY election_id, date_trunc('hour', participation_recorded_at);

-- Khusus BAWASRA/KPUM: progres per kelas (jumlah sudah memilih & sudah bertinta)
CREATE OR REPLACE VIEW api.v_class_progress AS
  SELECT e.election_id, sp.name AS prodi, coalesce(c.class_name, '(tanpa kelas)') AS class_name,
         count(*) AS total,
         count(*) FILTER (WHERE e.participation_status = 'VOTED') AS voted,
         count(m.id) AS inked
    FROM identity.voter_eligibility e
    JOIN identity.students s ON s.id = e.student_id
    JOIN core.study_programs sp ON sp.id = s.study_program_id
    LEFT JOIN core.classes c ON c.id = s.class_id
    LEFT JOIN identity.ink_marks m ON m.eligibility_id = e.id
   WHERE e.eligibility_status IN ('ELIGIBLE','VOTED')
   GROUP BY e.election_id, sp.name, c.class_name;

-- Khusus petugas berwenang: status pemilih (TANPA pilihan kandidat)
CREATE OR REPLACE VIEW api.v_voter_status AS
  SELECT e.election_id, s.nim, s.full_name, sp.name AS prodi, c.class_name,
         e.eligibility_status, e.participation_status, e.participation_recorded_at, e.voted_channel,
         (m.id IS NOT NULL) AS ink_marked
    FROM identity.voter_eligibility e
    JOIN identity.students s ON s.id = e.student_id
    JOIN core.study_programs sp ON sp.id = s.study_program_id
    LEFT JOIN core.classes c ON c.id = s.class_id
    LEFT JOIN identity.ink_marks m ON m.eligibility_id = e.id;

-- Selisih tinta vs suara: pemilih yang tercatat memilih namun belum bertinta (luring)
CREATE OR REPLACE VIEW api.v_ink_pending AS
  SELECT * FROM api.v_voter_status
   WHERE participation_status = 'VOTED' AND NOT ink_marked AND coalesce(voted_channel, 'LURING') = 'LURING';

CREATE OR REPLACE VIEW api.v_candidates_public AS
  SELECT t.election_id, t.id AS ticket_id, t.ticket_number, t.tagline, t.photo_path, t.vision_summary,
         t.mission_summary, t.vision, t.mission,
         k.full_name AS ketua_name, w.full_name AS wakil_name
    FROM core.candidate_tickets t
    LEFT JOIN core.candidates k ON k.ticket_id = t.id AND k.candidate_role = 'KETUA'
    LEFT JOIN core.candidates w ON w.ticket_id = t.id AND w.candidate_role = 'WAKIL'
   WHERE t.status = 'PUBLISHED';

-- Hasil HANYA setelah disahkan (selama pemungutan tidak ada perolehan sementara)
CREATE OR REPLACE VIEW api.v_public_results AS
  SELECT run.election_id, t.ticket_number, t.tagline, res.votes,
         round(100.0 * res.votes / nullif(sum(res.votes) OVER (PARTITION BY run.id), 0), 2) AS vote_pct,
         run.result_hash, run.certified_at
    FROM ballotbox.tally_runs run
    JOIN ballotbox.tally_results res ON res.tally_run_id = run.id
    JOIN core.candidate_tickets t ON t.id = res.candidate_ticket_id
    JOIN core.elections el ON el.id = run.election_id
   WHERE run.status = 'CERTIFIED' AND el.status IN ('CERTIFIED','ARCHIVED');

-- Hasil rekap untuk KPUM sebelum disahkan (tanpa membuka ballot satu per satu)
CREATE OR REPLACE VIEW api.v_tally_runs AS
  SELECT run.election_id, run.id AS tally_run_id, run.status, run.total_ballots, run.total_voted,
         run.reconciled, run.result_hash, run.started_at, run.completed_at, run.certified_at
    FROM ballotbox.tally_runs run;

-- ---------------------------------------------------------------------
-- 7b. VERIFIKASI IDENTITAS & ALUR MAHASISWA (SOP KPUM)
-- ---------------------------------------------------------------------

-- Pemeriksaan status mahasiswa/hak pilih & verifikasi oleh mahasiswa
CREATE OR REPLACE FUNCTION api.check_voter_status(p_election_id uuid, p_nim text)
RETURNS TABLE (
  status_code text,
  student_name text,
  masked_nim text,
  department_name text,
  prodi_name text,
  class_name text,
  semester_no int,
  verification_status text,
  verification_method text,
  remote_reason_category text,
  remote_reason_text text,
  rejection_reason text,
  class_session_status text
)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = core, identity, ballotbox, public, pg_temp AS $$
DECLARE
  v_stu   identity.students%ROWTYPE;
  v_elig  identity.voter_eligibility%ROWTYPE;
  v_el    core.elections%ROWTYPE;
  v_sess  text := 'NOT_STARTED';
BEGIN
  SELECT * INTO v_el FROM core.elections WHERE id = p_election_id;
  IF NOT FOUND THEN status_code := 'NOT_OPEN'; RETURN NEXT; RETURN; END IF;

  SELECT * INTO v_stu FROM identity.students WHERE nim = trim(coalesce(p_nim, ''));
  IF NOT FOUND THEN status_code := 'NOT_FOUND'; RETURN NEXT; RETURN; END IF;

  SELECT * INTO v_elig FROM identity.voter_eligibility
   WHERE election_id = p_election_id AND student_id = v_stu.id;
  IF NOT FOUND THEN status_code := 'NOT_FOUND'; RETURN NEXT; RETURN; END IF;

  -- Cek status sesi kelas
  IF v_stu.class_id IS NOT NULL THEN
    SELECT CASE WHEN closed_at IS NULL THEN 'IN_PROGRESS' ELSE 'COMPLETED' END INTO v_sess
      FROM identity.supervision_sessions
     WHERE election_id = p_election_id AND class_id = v_stu.class_id
     ORDER BY opened_at DESC LIMIT 1;
    v_sess := coalesce(v_sess, 'NOT_STARTED');
  END IF;

  student_name           := v_stu.full_name;
  masked_nim             := api.mask_nim(v_stu.nim);
  verification_status    := v_elig.verification_status;
  verification_method    := v_elig.verification_method;
  remote_reason_category := v_elig.remote_reason_category;
  remote_reason_text     := v_elig.remote_reason_text;
  rejection_reason       := v_elig.rejection_reason;
  class_session_status   := v_sess;

  SELECT d.name, sp.name, c.class_name, c.semester
    INTO department_name, prodi_name, class_name, semester_no
    FROM core.study_programs sp
    JOIN core.departments d ON d.id = sp.department_id
    LEFT JOIN core.classes c ON c.id = v_stu.class_id
   WHERE sp.id = v_stu.study_program_id;

  IF v_elig.participation_status = 'VOTED' OR v_elig.eligibility_status = 'VOTED' THEN
    status_code := 'ALREADY_VOTED';
  ELSIF v_elig.eligibility_status <> 'ELIGIBLE' OR v_stu.student_status <> 'AKTIF' THEN
    status_code := 'NOT_ELIGIBLE';
  ELSIF v_elig.verification_status = 'VERIFIED' THEN
    status_code := 'VERIFIED';
  ELSIF v_elig.verification_status = 'REMOTE_PENDING' THEN
    status_code := 'REMOTE_SUBMITTED';
  ELSIF v_elig.verification_status = 'REJECTED' THEN
    status_code := 'REJECTED';
  ELSE
    status_code := 'UNVERIFIED';
  END IF;

  RETURN NEXT;
END $$;

-- Pengajuan verifikasi susulan / jarak jauh oleh mahasiswa
CREATE OR REPLACE FUNCTION api.submit_remote_verification(
  p_election_id  uuid,
  p_nim          text,
  p_category     text,
  p_reason       text,
  p_evidence_url text DEFAULT NULL
)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = core, identity, ballotbox, public, pg_temp AS $$
DECLARE
  v_stu   identity.students%ROWTYPE;
  v_elig  identity.voter_eligibility%ROWTYPE;
  v_cat   text := upper(trim(coalesce(p_category, '')));
  v_reas  text := trim(coalesce(p_reason, ''));
BEGIN
  IF v_cat NOT IN ('MAGANG','SAKIT','LUAR_KAMPUS','DARING','LAINNYA') THEN
    RETURN 'INVALID_CATEGORY';
  END IF;
  IF length(v_reas) < 5 THEN
    RETURN 'REASON_TOO_SHORT';
  END IF;

  SELECT * INTO v_stu FROM identity.students WHERE nim = trim(p_nim);
  IF NOT FOUND THEN RETURN 'NOT_FOUND'; END IF;

  SELECT * INTO v_elig FROM identity.voter_eligibility
   WHERE election_id = p_election_id AND student_id = v_stu.id FOR UPDATE;
  IF NOT FOUND THEN RETURN 'NOT_FOUND'; END IF;

  IF v_elig.participation_status = 'VOTED' OR v_elig.eligibility_status = 'VOTED' THEN
    RETURN 'ALREADY_VOTED';
  END IF;
  IF v_elig.eligibility_status <> 'ELIGIBLE' OR v_stu.student_status <> 'AKTIF' THEN
    RETURN 'NOT_ELIGIBLE';
  END IF;

  UPDATE identity.voter_eligibility
     SET verification_status    = 'REMOTE_PENDING',
         remote_reason_category = v_cat,
         remote_reason_text     = v_reas,
         remote_evidence_url    = p_evidence_url,
         remote_submitted_at    = now()
   WHERE id = v_elig.id;

  PERFORM core.write_audit(NULL, 'MAHASISWA', 'PENGAJUAN_VERIFIKASI_SUSULAN', 'voter_eligibility', v_elig.id::text, 'SUCCESS');
  RETURN 'OK';
END $$;

-- Verifikasi mahasiswa di kelas oleh KPUM
CREATE OR REPLACE FUNCTION api.verify_student_in_class(
  p_actor       uuid,
  p_election_id uuid,
  p_nim         text,
  p_session_id  uuid DEFAULT NULL
)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = core, identity, ballotbox, public, pg_temp AS $$
DECLARE
  v_stu   identity.students%ROWTYPE;
  v_elig  identity.voter_eligibility%ROWTYPE;
BEGIN
  IF NOT (core.has_permission(p_actor, 'kpum.student.verify')
       OR core.has_permission(p_actor, 'kpum.election.manage')
       OR core.has_permission(p_actor, 'kpum.dpt.import')) THEN
    RETURN 'FORBIDDEN';
  END IF;

  SELECT * INTO v_stu FROM identity.students WHERE nim = trim(p_nim);
  IF NOT FOUND THEN RETURN 'NOT_FOUND'; END IF;

  SELECT * INTO v_elig FROM identity.voter_eligibility
   WHERE election_id = p_election_id AND student_id = v_stu.id FOR UPDATE;
  IF NOT FOUND THEN RETURN 'NOT_FOUND'; END IF;

  IF v_elig.participation_status = 'VOTED' OR v_elig.eligibility_status = 'VOTED' THEN
    RETURN 'ALREADY_VOTED';
  END IF;
  IF v_elig.eligibility_status <> 'ELIGIBLE' OR v_stu.student_status <> 'AKTIF' THEN
    RETURN 'NOT_ELIGIBLE';
  END IF;

  UPDATE identity.voter_eligibility
     SET verification_status = 'VERIFIED',
         verification_method = 'CLASS_PRESENCE',
         verified_by         = p_actor,
         verified_at         = now()
   WHERE id = v_elig.id;

  PERFORM core.write_audit(p_actor, 'PETUGAS_KPUM', 'VERIFIKASI_KELAS', 'voter_eligibility', v_elig.id::text, 'SUCCESS');
  RETURN 'OK';
END $$;

-- Peninjauan pengajuan susulan oleh KPUM
CREATE OR REPLACE FUNCTION api.review_remote_verification(
  p_actor       uuid,
  p_election_id uuid,
  p_nim         text,
  p_decision    text,
  p_note        text DEFAULT NULL
)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = core, identity, ballotbox, public, pg_temp AS $$
DECLARE
  v_stu   identity.students%ROWTYPE;
  v_elig  identity.voter_eligibility%ROWTYPE;
  v_dec   text := upper(trim(coalesce(p_decision, '')));
BEGIN
  IF NOT (core.has_permission(p_actor, 'kpum.student.verify')
       OR core.has_permission(p_actor, 'kpum.election.manage')
       OR core.has_permission(p_actor, 'kpum.dpt.import')) THEN
    RETURN 'FORBIDDEN';
  END IF;

  IF v_dec NOT IN ('APPROVE','REJECT') THEN
    RETURN 'INVALID_DECISION';
  END IF;

  SELECT * INTO v_stu FROM identity.students WHERE nim = trim(p_nim);
  IF NOT FOUND THEN RETURN 'NOT_FOUND'; END IF;

  SELECT * INTO v_elig FROM identity.voter_eligibility
   WHERE election_id = p_election_id AND student_id = v_stu.id FOR UPDATE;
  IF NOT FOUND THEN RETURN 'NOT_FOUND'; END IF;

  IF v_elig.participation_status = 'VOTED' OR v_elig.eligibility_status = 'VOTED' THEN
    RETURN 'ALREADY_VOTED';
  END IF;

  IF v_dec = 'APPROVE' THEN
    UPDATE identity.voter_eligibility
       SET verification_status = 'VERIFIED',
           verification_method = 'REMOTE_REQUEST',
           verified_by         = p_actor,
           verified_at         = now(),
           rejection_reason    = NULL
     WHERE id = v_elig.id;
    PERFORM core.write_audit(p_actor, 'PETUGAS_KPUM', 'SETUJUI_VERIFIKASI_SUSULAN', 'voter_eligibility', v_elig.id::text, 'SUCCESS');
  ELSE
    UPDATE identity.voter_eligibility
       SET verification_status = 'REJECTED',
           verified_by         = p_actor,
           rejection_reason    = trim(coalesce(p_note, 'Tidak memenuhi syarat verifikasi susulan'))
     WHERE id = v_elig.id;
    PERFORM core.write_audit(p_actor, 'PETUGAS_KPUM', 'TOLAK_VERIFIKASI_SUSULAN', 'voter_eligibility', v_elig.id::text, 'WARNING');
  END IF;

  RETURN 'OK';
END $$;

-- KPUM membuka sesi pemilihan untuk kelas
CREATE OR REPLACE FUNCTION api.start_class_session(
  p_actor       uuid,
  p_election_id uuid,
  p_class_id    uuid,
  p_mode        text DEFAULT 'LURING',
  p_location    text DEFAULT NULL
)
RETURNS TABLE (status_code text, session_id uuid, session_code text)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = core, identity, ballotbox, public, pg_temp AS $$
DECLARE
  v_sid    uuid;
  v_code   text := '';
  v_alpha  constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_hash   bytea;
  v_active uuid;
  i        int;
BEGIN
  IF NOT (core.has_permission(p_actor, 'kpum.session.manage')
       OR core.has_permission(p_actor, 'kpum.election.manage')
       OR core.has_permission(p_actor, 'bawasra.session.manage')) THEN
    status_code := 'FORBIDDEN'; RETURN NEXT; RETURN;
  END IF;

  IF p_mode NOT IN ('LURING','DARING') THEN
    status_code := 'INVALID'; RETURN NEXT; RETURN;
  END IF;

  -- Periksa apakah kelas sudah punya sesi aktif
  SELECT id INTO v_active FROM identity.supervision_sessions
   WHERE election_id = p_election_id AND class_id = p_class_id AND closed_at IS NULL;
  IF FOUND THEN
    status_code := 'SESSION_ALREADY_OPEN';
    session_id  := v_active;
    RETURN NEXT; RETURN;
  END IF;

  FOR i IN 1..6 LOOP
    v_code := v_code || substr(v_alpha, 1 + floor(random() * length(v_alpha))::int, 1);
  END LOOP;
  v_hash := digest(v_code || p_election_id::text, 'sha256');

  INSERT INTO identity.supervision_sessions (
    election_id, class_id, supervisor_id, mode, location_note, session_code_hash, opened_at
  ) VALUES (
    p_election_id, p_class_id, p_actor, p_mode, p_location, v_hash, now()
  ) RETURNING id INTO v_sid;

  PERFORM core.write_audit(p_actor, 'PETUGAS_KPUM', 'BUKA_SESI_KELAS', 'supervision_sessions', v_sid::text, 'SUCCESS');

  status_code  := 'OK';
  session_id   := v_sid;
  session_code := v_code;
  RETURN NEXT;
END $$;

-- KPUM menutup sesi pemilihan untuk kelas
CREATE OR REPLACE FUNCTION api.close_class_session(
  p_actor      uuid,
  p_session_id uuid,
  p_notes      text DEFAULT NULL
)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = core, identity, ballotbox, public, pg_temp AS $$
DECLARE
  v_sess identity.supervision_sessions%ROWTYPE;
BEGIN
  IF NOT (core.has_permission(p_actor, 'kpum.session.manage')
       OR core.has_permission(p_actor, 'kpum.election.manage')
       OR core.has_permission(p_actor, 'bawasra.session.manage')) THEN
    RETURN 'FORBIDDEN';
  END IF;

  SELECT * INTO v_sess FROM identity.supervision_sessions WHERE id = p_session_id FOR UPDATE;
  IF NOT FOUND THEN RETURN 'NOT_FOUND'; END IF;
  IF v_sess.closed_at IS NOT NULL THEN RETURN 'ALREADY_CLOSED'; END IF;

  UPDATE identity.supervision_sessions
     SET closed_at = now(), notes = coalesce(p_notes, notes)
   WHERE id = p_session_id;

  PERFORM core.write_audit(p_actor, 'PETUGAS_KPUM', 'TUTUP_SESI_KELAS', 'supervision_sessions', p_session_id::text, 'SUCCESS');
  RETURN 'OK';
END $$;

-- ---------------------------------------------------------------------
-- 7c. STRUKTUR HIERARKI DASHBOARD KPUM & BAWASRA
-- ---------------------------------------------------------------------

-- Ringkasan 6 Jurusan Polmed
CREATE OR REPLACE VIEW api.v_departments_summary AS
  SELECT d.id AS department_id,
         d.name AS department_name,
         count(DISTINCT sp.id) AS prodi_count,
         count(DISTINCT c.id) AS class_count,
         count(e.id) AS total_dpt,
         count(e.id) FILTER (WHERE e.verification_status = 'VERIFIED' OR e.participation_status = 'VOTED') AS verified_count,
         count(e.id) FILTER (WHERE e.participation_status = 'VOTED') AS voted_count,
         count(e.id) - count(e.id) FILTER (WHERE e.participation_status = 'VOTED') AS unvoted_count,
         count(e.id) FILTER (WHERE e.verification_status = 'UNVERIFIED' AND e.participation_status <> 'VOTED' AND e.eligibility_status = 'ELIGIBLE') AS unverified_count,
         CASE WHEN count(e.id) > 0
              THEN round(100.0 * count(e.id) FILTER (WHERE e.participation_status = 'VOTED') / count(e.id), 1)
              ELSE 0.0 END AS participation_pct
    FROM core.departments d
    LEFT JOIN core.study_programs sp ON sp.department_id = d.id
    LEFT JOIN core.classes c ON c.study_program_id = sp.id AND c.is_active
    LEFT JOIN identity.students s ON s.class_id = c.id
    LEFT JOIN identity.voter_eligibility e ON e.student_id = s.id
   GROUP BY d.id, d.name
   ORDER BY d.name;

-- Ringkasan Prodi per Jurusan
CREATE OR REPLACE VIEW api.v_prodi_hierarchy AS
  SELECT d.id AS department_id,
         d.name AS department_name,
         sp.id AS prodi_id,
         sp.code AS prodi_code,
         sp.name AS prodi_name,
         sp.level,
         count(DISTINCT c.id) AS class_count,
         count(e.id) AS total_dpt,
         count(e.id) FILTER (WHERE e.verification_status = 'VERIFIED' OR e.participation_status = 'VOTED') AS verified_count,
         count(e.id) FILTER (WHERE e.participation_status = 'VOTED') AS voted_count,
         count(e.id) - count(e.id) FILTER (WHERE e.participation_status = 'VOTED') AS unvoted_count,
         count(e.id) FILTER (WHERE e.verification_status = 'UNVERIFIED' AND e.participation_status <> 'VOTED' AND e.eligibility_status = 'ELIGIBLE') AS unverified_count,
         count(e.id) FILTER (WHERE e.verification_status = 'REMOTE_PENDING') AS remote_pending_count,
         CASE WHEN count(e.id) > 0
              THEN round(100.0 * count(e.id) FILTER (WHERE e.participation_status = 'VOTED') / count(e.id), 1)
              ELSE 0.0 END AS participation_pct
    FROM core.departments d
    JOIN core.study_programs sp ON sp.department_id = d.id
    LEFT JOIN core.classes c ON c.study_program_id = sp.id AND c.is_active
    LEFT JOIN identity.students s ON s.class_id = c.id
    LEFT JOIN identity.voter_eligibility e ON e.student_id = s.id
   GROUP BY d.id, d.name, sp.id, sp.code, sp.name, sp.level
   ORDER BY d.name, sp.name;

-- Ringkasan Kelas & Status Sesi
CREATE OR REPLACE VIEW api.v_class_hierarchy AS
  WITH latest_session AS (
    SELECT DISTINCT ON (class_id)
           id AS session_id,
           class_id,
           mode AS session_mode,
           opened_at AS session_opened_at,
           closed_at AS session_closed_at,
           CASE
             WHEN closed_at IS NULL THEN 'IN_PROGRESS'
             ELSE 'COMPLETED'
           END AS session_status
      FROM identity.supervision_sessions
     ORDER BY class_id, opened_at DESC
  )
  SELECT d.id AS department_id,
         d.name AS department_name,
         sp.id AS prodi_id,
         sp.name AS prodi_name,
         sp.code AS prodi_code,
         c.id AS class_id,
         c.class_name,
         c.semester,
         count(e.id) AS total_dpt,
         count(e.id) FILTER (WHERE e.verification_status = 'VERIFIED' OR e.participation_status = 'VOTED') AS verified_count,
         count(e.id) FILTER (WHERE e.participation_status = 'VOTED') AS voted_count,
         count(e.id) - count(e.id) FILTER (WHERE e.participation_status = 'VOTED') AS unvoted_count,
         count(e.id) FILTER (WHERE e.verification_status = 'UNVERIFIED' AND e.participation_status <> 'VOTED' AND e.eligibility_status = 'ELIGIBLE') AS unverified_count,
         count(e.id) FILTER (WHERE e.verification_status = 'REMOTE_PENDING') AS remote_pending_count,
         coalesce(ls.session_status, 'NOT_STARTED') AS session_status,
         ls.session_id,
         ls.session_mode,
         ls.session_opened_at,
         ls.session_closed_at
    FROM core.classes c
    JOIN core.study_programs sp ON sp.id = c.study_program_id
    JOIN core.departments d ON d.id = sp.department_id
    LEFT JOIN latest_session ls ON ls.class_id = c.id
    LEFT JOIN identity.students s ON s.class_id = c.id
    LEFT JOIN identity.voter_eligibility e ON e.student_id = s.id
   WHERE c.is_active
   GROUP BY d.id, d.name, sp.id, sp.name, sp.code, c.id, c.class_name, c.semester,
            ls.session_status, ls.session_id, ls.session_mode, ls.session_opened_at, ls.session_closed_at
   ORDER BY d.name, sp.name, c.class_name;

-- Daftar permohonan verifikasi susulan
CREATE OR REPLACE VIEW api.v_remote_requests AS
  SELECT e.id AS eligibility_id,
         e.election_id,
         s.id AS student_id,
         s.nim,
         s.full_name,
         d.name AS department_name,
         sp.name AS prodi_name,
         c.class_name,
         e.verification_status,
         e.remote_reason_category,
         e.remote_reason_text,
         e.remote_evidence_url,
         e.remote_submitted_at,
         e.verified_at,
         e.rejection_reason,
         u.full_name AS reviewer_name
    FROM identity.voter_eligibility e
    JOIN identity.students s ON s.id = e.student_id
    LEFT JOIN core.classes c ON c.id = s.class_id
    LEFT JOIN core.study_programs sp ON sp.id = s.study_program_id
    LEFT JOIN core.departments d ON d.id = sp.department_id
    LEFT JOIN core.users u ON u.id = e.verified_by
   WHERE e.remote_reason_category IS NOT NULL OR e.verification_status IN ('REMOTE_PENDING', 'REJECTED')
   ORDER BY coalesce(e.remote_submitted_at, e.verified_at) DESC;

-- Daftar mahasiswa per kelas (khusus petugas berwenang, TANPA pilihan kandidat)
CREATE OR REPLACE FUNCTION api.get_class_students(p_actor uuid, p_election_id uuid, p_class_id uuid)
RETURNS TABLE (
  student_id uuid,
  nim text,
  full_name text,
  student_status text,
  eligibility_status text,
  verification_status text,
  verification_method text,
  verified_at timestamptz,
  participation_status text,
  participation_recorded_at timestamptz,
  voted_channel text,
  remote_reason_category text,
  remote_reason_text text,
  remote_evidence_url text,
  remote_submitted_at timestamptz,
  rejection_reason text,
  ink_marked boolean
)
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = core, identity, api, public, pg_temp AS $$
BEGIN
  IF NOT (core.has_permission(p_actor, 'kpum.student.verify')
       OR core.has_permission(p_actor, 'kpum.election.manage')
       OR core.has_permission(p_actor, 'kpum.dpt.import')
       OR core.has_permission(p_actor, 'bawasra.voter_status.view')) THEN
    RETURN;
  END IF;

  RETURN QUERY
    SELECT s.id AS student_id,
           s.nim,
           s.full_name,
           s.student_status,
           e.eligibility_status,
           e.verification_status,
           e.verification_method,
           e.verified_at,
           e.participation_status,
           e.participation_recorded_at,
           e.voted_channel,
           e.remote_reason_category,
           e.remote_reason_text,
           e.remote_evidence_url,
           e.remote_submitted_at,
           e.rejection_reason,
           (m.id IS NOT NULL) AS ink_marked
      FROM identity.students s
      JOIN identity.voter_eligibility e ON e.student_id = s.id AND e.election_id = p_election_id
      LEFT JOIN identity.ink_marks m ON m.eligibility_id = e.id
     WHERE s.class_id = p_class_id
     ORDER BY s.full_name;
END $$;

-- ---------------------------------------------------------------------
-- 8. PERAN DATABASE & HAK AKSES (least privilege, pemisahan tugas)
-- Buat akun LOGIN sungguhan untuk tiap layanan lalu GRANT peran di bawah.
--   pemira_voter_api   : backend portal mahasiswa
--   pemira_public_api  : backend dashboard publik
--   pemira_staff_api   : backend panel KPUM/BAWASRA
-- Tidak ada peran aplikasi yang boleh SELECT langsung ke tabel apa pun.
-- Admin teknis TIDAK diberi peran yang bisa membaca ballotbox atau identity.
-- ---------------------------------------------------------------------
DO $$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['pemira_voter_api','pemira_public_api','pemira_staff_api'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('CREATE ROLE %I NOLOGIN', r);
    END IF;
  END LOOP;
END $$;

REVOKE ALL ON ALL TABLES    IN SCHEMA core, identity, ballotbox FROM PUBLIC;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA core, identity, ballotbox FROM PUBLIC;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA api, core, identity, ballotbox FROM PUBLIC;
REVOKE ALL ON SCHEMA core, identity, ballotbox, api FROM PUBLIC;

GRANT USAGE ON SCHEMA api TO pemira_voter_api, pemira_public_api, pemira_staff_api;

-- Portal mahasiswa
GRANT EXECUTE ON FUNCTION api.login_nim(uuid, text, text, text, text)           TO pemira_voter_api;
GRANT EXECUTE ON FUNCTION api.cast_vote(text, uuid)                             TO pemira_voter_api;
GRANT EXECUTE ON FUNCTION api.logout(text)                                      TO pemira_voter_api;
GRANT EXECUTE ON FUNCTION api.verify_receipt(uuid, text)                        TO pemira_voter_api;
GRANT EXECUTE ON FUNCTION api.check_voter_status(uuid, text)                    TO pemira_voter_api;
GRANT EXECUTE ON FUNCTION api.submit_remote_verification(uuid, text, text, text, text) TO pemira_voter_api;
GRANT SELECT  ON api.v_election_public, api.v_candidates_public                 TO pemira_voter_api;

-- Dashboard publik (agregat saja)
GRANT SELECT ON api.v_election_public, api.v_turnout, api.v_turnout_by_prodi, api.v_turnout_hourly,
                api.v_departments_summary, api.v_prodi_hierarchy, api.v_class_hierarchy,
                api.v_candidates_public, api.v_public_results TO pemira_public_api;

-- Panel KPUM / BAWASRA (izin per-pengguna dicek di dalam fungsi lewat has_permission)
GRANT EXECUTE ON FUNCTION
  api.staff_login(text, text),
  api.start_supervision_session(uuid, uuid, uuid, text, text),
  api.close_supervision_session(uuid, uuid, text),
  api.start_class_session(uuid, uuid, uuid, text, text),
  api.close_class_session(uuid, uuid, text),
  api.bawasra_lookup(uuid, uuid, text),
  api.mark_ink(uuid, uuid, text, uuid, text),
  api.release_voter_session(uuid, uuid, text, text),
  api.validate_dpt_import(uuid, uuid),
  api.commit_dpt_import(uuid, uuid),
  api.freeze_dpt(uuid, uuid),
  api.request_dpt_change(uuid, uuid, text, text, text),
  api.approve_dpt_change(uuid, uuid),
  api.set_election_status(uuid, uuid, text),
  api.run_tally(uuid, uuid),
  api.certify_results(uuid, uuid, uuid),
  api.verify_student_in_class(uuid, uuid, text, uuid),
  api.review_remote_verification(uuid, uuid, text, text, text),
  api.get_class_students(uuid, uuid, uuid),
  api.tick()
TO pemira_staff_api;
GRANT SELECT ON api.v_election_public, api.v_turnout, api.v_turnout_by_prodi, api.v_turnout_hourly,
                api.v_departments_summary, api.v_prodi_hierarchy, api.v_class_hierarchy,
                api.v_remote_requests, api.v_class_progress, api.v_voter_status, api.v_ink_pending,
                api.v_candidates_public, api.v_tally_runs, api.v_public_results TO pemira_staff_api;
