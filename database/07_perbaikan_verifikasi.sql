-- =====================================================================
-- PEMIRA POLMED 2026 — 07 PERBAIKAN ALUR VERIFIKASI (hasil audit tahap lanjutan)
-- Dijalankan SETELAH 01–06. Aman dijalankan ulang (CREATE OR REPLACE).
-- Tidak mengubah tabel/data; hanya fungsi dan view. Hak akses yang sudah
-- diberikan pada 02/06 tetap berlaku (CREATE OR REPLACE tidak mencabutnya).
--
-- Masalah yang diperbaiki:
--  1. submit_remote_verification: pemilih yang SUDAH VERIFIED bisa diturunkan
--     kembali menjadi REMOTE_PENDING oleh siapa pun yang tahu NIM-nya (tanpa login).
--     Kini hanya UNVERIFIED atau REJECTED yang boleh mengajukan; pemilihan harus
--     sedang berjalan; alasan/bukti dibatasi panjangnya; bukti harus tautan http(s).
--  2. review_remote_verification: bisa menyetujui/menolak mahasiswa yang tidak sedang
--     mengajukan (mis. mencabut verifikasi). Kini hanya status REMOTE_PENDING.
--     Dasar verifikasi identitas (APPROVE) / alasan (REJECT) wajib diisi dan dicatat
--     di audit log, agar metode pemeriksaan identitas jarak jauh dapat ditelusuri.
--  3. verify_student_in_class: tidak memeriksa sesi kelas. Kini, bila sesi diberikan,
--     sesi harus masih berlangsung dan kelas mahasiswa harus sama.
--  4. login_nim: (a) pemilih jalur susulan yang disetujui tidak punya kode sesi kelas
--     sehingga TERKUNCI bila require_session_code = true — kini dikecualikan;
--     (b) status verifikasi diperiksa sebelum kode sesi supaya mahasiswa yang belum
--     diverifikasi dapat melihat statusnya; (c) REJECTED punya status_code sendiri.
--  4b. cast_vote: pemilih jalur susulan dicatat berkanal DARING (bukan NULL) agar tidak
--     tampil di daftar "belum bertinta" BAWASRA.
--  5. check_voter_status (tanpa login): tidak lagi mengembalikan alasan pengajuan
--     (mis. SAKIT) maupun alasan penolakan — data itu bisa dibaca siapa pun yang tahu NIM.
--  6. View hierarki jurusan/prodi/kelas menggabungkan SEMUA pemilu (angka ganda bila
--     ada lebih dari satu Pemira). Kini memuat kolom election_id untuk difilter.
-- =====================================================================


-- ---------------------------------------------------------------------
-- 1. Pengajuan verifikasi susulan / jarak jauh (oleh mahasiswa, tanpa login)
-- ---------------------------------------------------------------------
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
  v_el    core.elections%ROWTYPE;
  v_stu   identity.students%ROWTYPE;
  v_elig  identity.voter_eligibility%ROWTYPE;
  v_cat   text := upper(trim(coalesce(p_category, '')));
  v_reas  text := trim(coalesce(p_reason, ''));
  v_url   text := nullif(trim(coalesce(p_evidence_url, '')), '');
BEGIN
  IF v_cat NOT IN ('MAGANG','SAKIT','LUAR_KAMPUS','DARING','LAINNYA') THEN RETURN 'INVALID_CATEGORY'; END IF;
  IF length(v_reas) < 5 THEN RETURN 'REASON_TOO_SHORT'; END IF;
  IF length(v_reas) > 1000 THEN RETURN 'REASON_TOO_LONG'; END IF;
  IF v_url IS NOT NULL AND (length(v_url) > 2000 OR v_url !~* '^https?://[^[:space:]]+$') THEN RETURN 'INVALID_EVIDENCE_URL'; END IF;

  SELECT * INTO v_el FROM core.elections WHERE id = p_election_id;
  IF NOT FOUND THEN RETURN 'NOT_OPEN'; END IF;
  IF v_el.status IN ('CLOSED','TALLYING','CERTIFIED','ARCHIVED') OR now() > v_el.end_at THEN RETURN 'CLOSED'; END IF;

  SELECT * INTO v_stu FROM identity.students WHERE nim = trim(coalesce(p_nim, ''));
  IF NOT FOUND THEN RETURN 'NOT_FOUND'; END IF;

  SELECT * INTO v_elig FROM identity.voter_eligibility
   WHERE election_id = p_election_id AND student_id = v_stu.id FOR UPDATE;
  IF NOT FOUND THEN RETURN 'NOT_FOUND'; END IF;

  IF v_elig.participation_status = 'VOTED' OR v_elig.eligibility_status = 'VOTED' THEN RETURN 'ALREADY_VOTED'; END IF;
  IF v_elig.eligibility_status <> 'ELIGIBLE' OR v_stu.student_status <> 'AKTIF' THEN RETURN 'NOT_ELIGIBLE'; END IF;
  IF v_elig.verification_status = 'VERIFIED' THEN RETURN 'ALREADY_VERIFIED'; END IF;
  IF v_elig.verification_status = 'REMOTE_PENDING' THEN RETURN 'ALREADY_PENDING'; END IF;
  -- UNVERIFIED atau REJECTED boleh (mengajukan ulang dengan keterangan/bukti baru)

  UPDATE identity.voter_eligibility
     SET verification_status    = 'REMOTE_PENDING',
         remote_reason_category = v_cat,
         remote_reason_text     = v_reas,
         remote_evidence_url    = v_url,
         remote_submitted_at    = now(),
         rejection_reason       = NULL
   WHERE id = v_elig.id;

  PERFORM core.write_audit(NULL, 'MAHASISWA', 'PENGAJUAN_VERIFIKASI_SUSULAN', 'voter_eligibility', v_elig.id::text, 'SUCCESS',
                           jsonb_build_object('category', v_cat, 'resubmission', v_elig.verification_status = 'REJECTED'));
  RETURN 'OK';
END $$;

-- ---------------------------------------------------------------------
-- 2. Peninjauan pengajuan susulan oleh KPUM
--    p_note: APPROVE -> dasar pemeriksaan identitas (wajib); REJECT -> alasan penolakan (wajib)
-- ---------------------------------------------------------------------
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
  v_note  text := nullif(trim(coalesce(p_note, '')), '');
BEGIN
  IF NOT (core.has_permission(p_actor, 'kpum.student.verify')
       OR core.has_permission(p_actor, 'kpum.election.manage')
       OR core.has_permission(p_actor, 'kpum.dpt.import')) THEN
    RETURN 'FORBIDDEN';
  END IF;
  IF v_dec NOT IN ('APPROVE','REJECT') THEN RETURN 'INVALID_DECISION'; END IF;
  IF v_note IS NULL OR length(v_note) < 5 THEN RETURN 'NOTE_REQUIRED'; END IF;
  IF length(v_note) > 500 THEN v_note := left(v_note, 500); END IF;

  SELECT * INTO v_stu FROM identity.students WHERE nim = trim(coalesce(p_nim, ''));
  IF NOT FOUND THEN RETURN 'NOT_FOUND'; END IF;

  SELECT * INTO v_elig FROM identity.voter_eligibility
   WHERE election_id = p_election_id AND student_id = v_stu.id FOR UPDATE;
  IF NOT FOUND THEN RETURN 'NOT_FOUND'; END IF;

  IF v_elig.participation_status = 'VOTED' OR v_elig.eligibility_status = 'VOTED' THEN RETURN 'ALREADY_VOTED'; END IF;
  IF v_elig.verification_status <> 'REMOTE_PENDING' THEN RETURN 'NOT_PENDING'; END IF;
  IF v_elig.eligibility_status <> 'ELIGIBLE' OR v_stu.student_status <> 'AKTIF' THEN RETURN 'NOT_ELIGIBLE'; END IF;

  IF v_dec = 'APPROVE' THEN
    UPDATE identity.voter_eligibility
       SET verification_status = 'VERIFIED',
           verification_method = 'REMOTE_REQUEST',
           verified_by         = p_actor,
           verified_at         = now(),
           rejection_reason    = NULL
     WHERE id = v_elig.id;
    PERFORM core.write_audit(p_actor, 'PETUGAS_KPUM', 'SETUJUI_VERIFIKASI_SUSULAN', 'voter_eligibility', v_elig.id::text, 'SUCCESS',
                             jsonb_build_object('identity_check_basis', v_note, 'category', v_elig.remote_reason_category));
  ELSE
    UPDATE identity.voter_eligibility
       SET verification_status = 'REJECTED',
           verified_by         = p_actor,
           rejection_reason    = v_note
     WHERE id = v_elig.id;
    PERFORM core.write_audit(p_actor, 'PETUGAS_KPUM', 'TOLAK_VERIFIKASI_SUSULAN', 'voter_eligibility', v_elig.id::text, 'WARNING',
                             jsonb_build_object('category', v_elig.remote_reason_category));
  END IF;
  RETURN 'OK';
END $$;

-- ---------------------------------------------------------------------
-- 3. Verifikasi mahasiswa di kelas (KPUM)
-- ---------------------------------------------------------------------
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
  v_sess  identity.supervision_sessions%ROWTYPE;
BEGIN
  IF NOT (core.has_permission(p_actor, 'kpum.student.verify')
       OR core.has_permission(p_actor, 'kpum.election.manage')
       OR core.has_permission(p_actor, 'kpum.dpt.import')) THEN
    RETURN 'FORBIDDEN';
  END IF;

  SELECT * INTO v_stu FROM identity.students WHERE nim = trim(coalesce(p_nim, ''));
  IF NOT FOUND THEN RETURN 'NOT_FOUND'; END IF;

  IF p_session_id IS NOT NULL THEN
    SELECT * INTO v_sess FROM identity.supervision_sessions WHERE id = p_session_id AND election_id = p_election_id;
    IF NOT FOUND THEN RETURN 'SESSION_NOT_FOUND'; END IF;
    IF v_sess.closed_at IS NOT NULL THEN RETURN 'SESSION_CLOSED'; END IF;
    IF v_sess.class_id IS NOT NULL AND v_stu.class_id IS DISTINCT FROM v_sess.class_id THEN RETURN 'WRONG_CLASS'; END IF;
  END IF;

  SELECT * INTO v_elig FROM identity.voter_eligibility
   WHERE election_id = p_election_id AND student_id = v_stu.id FOR UPDATE;
  IF NOT FOUND THEN RETURN 'NOT_FOUND'; END IF;

  IF v_elig.participation_status = 'VOTED' OR v_elig.eligibility_status = 'VOTED' THEN RETURN 'ALREADY_VOTED'; END IF;
  IF v_elig.eligibility_status <> 'ELIGIBLE' OR v_stu.student_status <> 'AKTIF' THEN RETURN 'NOT_ELIGIBLE'; END IF;
  IF v_elig.verification_status = 'VERIFIED' THEN RETURN 'ALREADY_VERIFIED'; END IF;

  -- UNVERIFIED / REMOTE_PENDING / REJECTED -> VERIFIED (hadir langsung di kelas mengalahkan pengajuan susulan)
  UPDATE identity.voter_eligibility
     SET verification_status = 'VERIFIED',
         verification_method = 'CLASS_PRESENCE',
         verified_by         = p_actor,
         verified_at         = now(),
         rejection_reason    = NULL
   WHERE id = v_elig.id;

  PERFORM core.write_audit(p_actor, 'PETUGAS_KPUM', 'VERIFIKASI_KELAS', 'voter_eligibility', v_elig.id::text, 'SUCCESS',
                           jsonb_build_object('previous_status', v_elig.verification_status));
  RETURN 'OK';
END $$;

-- ---------------------------------------------------------------------
-- 5. check_voter_status tanpa alasan pengajuan/penolakan (publik, hanya butuh NIM)
-- ---------------------------------------------------------------------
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
  -- Sengaja NULL: fungsi ini bisa dipanggil siapa pun yang tahu NIM (tanpa login).
  -- Alasan pengajuan (mis. SAKIT) dan alasan penolakan hanya dilihat petugas.
  remote_reason_category := NULL;
  remote_reason_text     := NULL;
  rejection_reason       := NULL;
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


-- ---------------------------------------------------------------------
-- 4. login_nim (urutan pemeriksaan diperbaiki; REJECTED punya status sendiri;
--    jalur susulan tidak butuh kode sesi kelas)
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
    status_code        := 'REJECTED';
    student_name       := v_stu.full_name;
    masked_nim         := api.mask_nim(v_stu.nim);
    SELECT sp.name INTO prodi_name FROM core.study_programs sp WHERE sp.id = v_stu.study_program_id;
    SELECT c.semester, c.class_name INTO semester_no, class_label FROM core.classes c WHERE c.id = v_stu.class_id;
    RETURN NEXT; RETURN;
  END IF;

  -- Opsional: kode sesi kelas dari BAWASRA/KPUM (disarankan untuk kelas daring).
  -- Pemilih jalur susulan/jarak jauh (verification_method = REMOTE_REQUEST) tidak berada di kelas, jadi dikecualikan.
  IF v_el.require_session_code AND v_elig.verification_method IS DISTINCT FROM 'REMOTE_REQUEST' THEN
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
-- 4b. cast_vote: kanal pemilih jalur susulan dicatat DARING (bukan NULL)
--     agar tidak muncul di daftar "belum bertinta" milik BAWASRA.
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
  -- Pemilih jalur susulan/jarak jauh tidak punya sesi kelas: catat sebagai DARING (tidak diberi tinta jari)
  IF v_channel IS NULL AND v_elig.verification_method = 'REMOTE_REQUEST' THEN v_channel := 'DARING'; END IF;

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

-- ---------------------------------------------------------------------
-- 6. View hierarki per-Pemira (kolom election_id ditambahkan DI AKHIR agar
--    CREATE OR REPLACE VIEW valid; filter dengan WHERE election_id = ...)
-- ---------------------------------------------------------------------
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
              ELSE 0.0 END AS participation_pct,
         el.id AS election_id
    FROM core.elections el
    CROSS JOIN core.departments d
    LEFT JOIN core.study_programs sp ON sp.department_id = d.id
    LEFT JOIN core.classes c ON c.study_program_id = sp.id AND c.is_active
    LEFT JOIN identity.students s ON s.class_id = c.id
    LEFT JOIN identity.voter_eligibility e ON e.student_id = s.id AND e.election_id = el.id
   GROUP BY el.id, d.id, d.name
   ORDER BY d.name;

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
              ELSE 0.0 END AS participation_pct,
         el.id AS election_id
    FROM core.elections el
    CROSS JOIN core.departments d
    JOIN core.study_programs sp ON sp.department_id = d.id
    LEFT JOIN core.classes c ON c.study_program_id = sp.id AND c.is_active
    LEFT JOIN identity.students s ON s.class_id = c.id
    LEFT JOIN identity.voter_eligibility e ON e.student_id = s.id AND e.election_id = el.id
   GROUP BY el.id, d.id, d.name, sp.id, sp.code, sp.name, sp.level
   ORDER BY d.name, sp.name;

CREATE OR REPLACE VIEW api.v_class_hierarchy AS
  WITH latest_session AS (
    SELECT DISTINCT ON (election_id, class_id)
           election_id,
           id AS session_id,
           class_id,
           mode AS session_mode,
           opened_at AS session_opened_at,
           closed_at AS session_closed_at,
           CASE WHEN closed_at IS NULL THEN 'IN_PROGRESS' ELSE 'COMPLETED' END AS session_status
      FROM identity.supervision_sessions
     WHERE class_id IS NOT NULL
     ORDER BY election_id, class_id, opened_at DESC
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
         ls.session_closed_at,
         el.id AS election_id
    FROM core.elections el
    CROSS JOIN core.classes c
    JOIN core.study_programs sp ON sp.id = c.study_program_id
    JOIN core.departments d ON d.id = sp.department_id
    LEFT JOIN latest_session ls ON ls.class_id = c.id AND ls.election_id = el.id
    LEFT JOIN identity.students s ON s.class_id = c.id
    LEFT JOIN identity.voter_eligibility e ON e.student_id = s.id AND e.election_id = el.id
   WHERE c.is_active
   GROUP BY el.id, d.id, d.name, sp.id, sp.name, sp.code, c.id, c.class_name, c.semester,
            ls.session_status, ls.session_id, ls.session_mode, ls.session_opened_at, ls.session_closed_at
   ORDER BY d.name, sp.name, c.class_name;
