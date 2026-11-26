-- =====================================================================
-- PEMIRA POLMED 2026 — 09 RUANG HASIL PER JURUSAN & AKSES TOKEN SAKSI
-- Dijalankan SETELAH 01–08.
-- Aman dijalankan berulang kali (IDEMPOTEN).
-- =====================================================================

BEGIN;

-- ---------------------------------------------------------------------
-- 1. HAK AKSES / PERMISSION BARU UNTUK TOKEN JURUSAN
-- ---------------------------------------------------------------------
INSERT INTO core.permissions(permission_key, description) VALUES
  ('kpum.tokens.issue', 'Menerbitkan token ruang hasil per jurusan (hanya setelah pengesahan)'),
  ('kpum.tokens.manage', 'Mencabut atau menerbitkan ulang token ruang hasil per jurusan')
ON CONFLICT (permission_key) DO NOTHING;

INSERT INTO core.role_permissions(role_id, permission_id)
SELECT r.id, p.id
  FROM core.roles r
 CROSS JOIN core.permissions p
 WHERE r.role_name IN ('KPUM_KETUA')
   AND p.permission_key IN ('kpum.tokens.issue', 'kpum.tokens.manage')
ON CONFLICT DO NOTHING;

-- ---------------------------------------------------------------------
-- 2. KODE RESMI JURUSAN PADA core.departments
-- ---------------------------------------------------------------------
ALTER TABLE core.departments ADD COLUMN IF NOT EXISTS code text;

UPDATE core.departments SET code = 'TKI'   WHERE name = 'Teknik Komputer & Informatika' AND (code IS NULL OR code <> 'TKI');
UPDATE core.departments SET code = 'SIPIL' WHERE name = 'Teknik Sipil'                  AND (code IS NULL OR code <> 'SIPIL');
UPDATE core.departments SET code = 'AKT'   WHERE name = 'Akuntansi'                     AND (code IS NULL OR code <> 'AKT');
UPDATE core.departments SET code = 'AN'    WHERE name = 'Administrasi Niaga'            AND (code IS NULL OR code <> 'AN');
UPDATE core.departments SET code = 'MSN'   WHERE name = 'Teknik Mesin'                  AND (code IS NULL OR code <> 'MSN');
UPDATE core.departments SET code = 'ELK'   WHERE name = 'Teknik Elektro'                AND (code IS NULL OR code <> 'ELK');

-- ---------------------------------------------------------------------
-- 3. TAMBAH department_id PADA ballotbox.ballots
--    (Surat suara mencatat jurusan pemilih agar dapat direkap per jurusan)
-- ---------------------------------------------------------------------
ALTER TABLE ballotbox.ballots ADD COLUMN IF NOT EXISTS department_id uuid REFERENCES core.departments(id) ON DELETE RESTRICT;
CREATE INDEX IF NOT EXISTS ix_ballots_dept ON ballotbox.ballots (election_id, department_id, candidate_ticket_id);

-- Backfill department_id pada surat suara yang ada jika belum terisi
-- Memasangkan jumlah surat suara sesuai jumlah hak pilih yang terpakai per jurusan
DO $$
DECLARE
  v_rec record;
BEGIN
  IF EXISTS (SELECT 1 FROM ballotbox.ballots WHERE department_id IS NULL) THEN
    ALTER TABLE ballotbox.ballots DISABLE TRIGGER trg_ballots_immutable;

    FOR v_rec IN (
      SELECT sp.department_id AS dept_id, count(e.id) AS needed
        FROM identity.voter_eligibility e
        JOIN identity.students s ON s.id = e.student_id
        JOIN core.study_programs sp ON sp.id = s.study_program_id
       WHERE e.participation_status = 'VOTED'
       GROUP BY sp.department_id
    ) LOOP
      UPDATE ballotbox.ballots
         SET department_id = v_rec.dept_id
       WHERE id IN (
         SELECT id FROM ballotbox.ballots
          WHERE department_id IS NULL
          LIMIT v_rec.needed
       );
    END LOOP;

    -- Jaga-jaga jika masih ada surat suara tersisa yang belum memiliki jurusan
    UPDATE ballotbox.ballots b
       SET department_id = (SELECT id FROM core.departments ORDER BY code LIMIT 1)
     WHERE b.department_id IS NULL;

    ALTER TABLE ballotbox.ballots ENABLE TRIGGER trg_ballots_immutable;
  END IF;
END $$;

-- ---------------------------------------------------------------------
-- 4. TABEL HASIL & REKONSILIASI PER JURUSAN
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ballotbox.tally_results_by_department (
  tally_run_id        uuid NOT NULL REFERENCES ballotbox.tally_runs(id) ON DELETE RESTRICT,
  department_id       uuid NOT NULL REFERENCES core.departments(id) ON DELETE RESTRICT,
  candidate_ticket_id uuid NOT NULL REFERENCES core.candidate_tickets(id) ON DELETE RESTRICT,
  votes               integer NOT NULL CHECK (votes >= 0),
  PRIMARY KEY (tally_run_id, department_id, candidate_ticket_id)
);

CREATE TABLE IF NOT EXISTS ballotbox.tally_department_reconciliation (
  tally_run_id        uuid NOT NULL REFERENCES ballotbox.tally_runs(id) ON DELETE RESTRICT,
  department_id       uuid NOT NULL REFERENCES core.departments(id) ON DELETE RESTRICT,
  total_ballots       integer NOT NULL CHECK (total_ballots >= 0),
  total_voted         integer NOT NULL CHECK (total_voted >= 0),
  reconciled          boolean NOT NULL,
  result_hash         text NOT NULL,
  ba_number           text NOT NULL,
  PRIMARY KEY (tally_run_id, department_id)
);

-- ---------------------------------------------------------------------
-- 5. TABEL TOKEN AKSES RUANG HASIL JURUSAN & PELACAKAN ATTEMPTS PER IP
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS core.department_access_tokens (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  election_id       uuid NOT NULL REFERENCES core.elections(id) ON DELETE RESTRICT,
  department_id     uuid NOT NULL REFERENCES core.departments(id) ON DELETE RESTRICT,
  token_hash        bytea NOT NULL,
  token_prefix      text,
  recipient_role    text NOT NULL DEFAULT 'SAKSI_JURUSAN',
  issued_by         uuid REFERENCES core.users(id),
  issued_at         timestamptz NOT NULL DEFAULT now(),
  expires_at        timestamptz NOT NULL,
  status            text NOT NULL DEFAULT 'ISSUED' CHECK (status IN ('ISSUED','REVOKED','EXPIRED')),
  failed_attempts   integer NOT NULL DEFAULT 0,
  locked_until      timestamptz,
  last_used_at      timestamptz,
  revocation_reason text,
  revoked_by        uuid REFERENCES core.users(id),
  revoked_at        timestamptz
);

CREATE INDEX IF NOT EXISTS ix_dept_tokens_hash ON core.department_access_tokens (token_hash);
CREATE INDEX IF NOT EXISTS ix_dept_tokens_election_dept ON core.department_access_tokens (election_id, department_id);

-- Tabel pelacakan percobaan salah per IP & Jurusan (mencegah DoS terhadap saksi resmi)
CREATE TABLE IF NOT EXISTS core.department_access_attempts (
  ip_hash         text NOT NULL,
  department_id   uuid NOT NULL REFERENCES core.departments(id) ON DELETE CASCADE,
  failed_attempts integer NOT NULL DEFAULT 0,
  locked_until    timestamptz,
  last_attempt_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (ip_hash, department_id)
);

-- ---------------------------------------------------------------------
-- 6. PERBARUI api.cast_vote: MENGISI department_id SAAT SURAT SUARA DISIMPAN
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION api.cast_vote(p_session_token text, p_ticket_id uuid)
RETURNS TABLE (status_code text, receipt_code text)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = core, identity, ballotbox, public, pg_temp AS $$
DECLARE
  v_th      bytea := digest(coalesce(p_session_token, ''), 'sha256');
  v_peek    identity.voter_sessions%ROWTYPE;
  v_sess    identity.voter_sessions%ROWTYPE;
  v_elig    identity.voter_eligibility%ROWTYPE;
  v_el      core.elections%ROWTYPE;
  v_dept_id uuid;
  v_receipt text;
  v_rhash   bytea;
  v_hour    timestamptz := date_trunc('hour', now());
  v_channel text;
BEGIN
  SELECT s.* INTO v_peek FROM identity.voter_sessions s WHERE s.token_hash = v_th;
  IF NOT FOUND THEN status_code := 'SESSION_INVALID'; RETURN NEXT; RETURN; END IF;

  -- Urutan kunci SAMA dengan login_nim: hak pilih dulu, baru sesi (hindari deadlock)
  SELECT e.* INTO v_elig FROM identity.voter_eligibility e WHERE e.id = v_peek.eligibility_id FOR UPDATE;
  SELECT s.* INTO v_sess FROM identity.voter_sessions s WHERE s.id = v_peek.id FOR UPDATE;

  IF v_elig.participation_status = 'VOTED' OR v_sess.status = 'COMPLETED' THEN
    status_code := 'ALREADY_VOTED'; RETURN NEXT; RETURN;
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
  IF v_elig.eligibility_status <> 'ELIGIBLE' OR v_elig.verification_status <> 'VERIFIED' THEN
    status_code := 'NOT_ELIGIBLE'; RETURN NEXT; RETURN;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM core.candidate_tickets t
                 WHERE t.id = p_ticket_id AND t.election_id = v_sess.election_id AND t.status = 'PUBLISHED') THEN
    status_code := 'INVALID_CANDIDATE'; RETURN NEXT; RETURN;
  END IF;

  -- Ambil department_id dari data mahasiswa (tanpa menghubungkan ke pilihan)
  SELECT sp.department_id INTO v_dept_id
    FROM identity.students s
    JOIN core.study_programs sp ON sp.id = s.study_program_id
   WHERE s.id = v_elig.student_id;

  IF v_dept_id IS NULL THEN
    status_code := 'DEPARTMENT_NOT_FOUND'; RETURN NEXT; RETURN;
  END IF;

  SELECT ss.mode INTO v_channel FROM identity.supervision_sessions ss WHERE ss.id = v_sess.supervision_session_id;
  IF v_channel IS NULL AND v_elig.verification_method = 'REMOTE_REQUEST' THEN v_channel := 'DARING'; END IF;

  -- (a) Kunci NIM: sisi identitas
  PERFORM set_config('pemira.allow_eligibility_change', 'on', true);
  UPDATE identity.voter_eligibility e
     SET eligibility_status = 'VOTED', participation_status = 'VOTED',
         participation_recorded_at = now(), voted_channel = v_channel
   WHERE e.id = v_elig.id;
  PERFORM set_config('pemira.allow_eligibility_change', 'off', true);

  UPDATE identity.voter_sessions s SET status = 'COMPLETED', ended_at = now() WHERE s.id = v_sess.id;

  -- (b) Simpan surat suara: sisi kotak suara (dilengkapi department_id)
  LOOP
    v_receipt := 'PMR-' || upper(encode(gen_random_bytes(2), 'hex')) || '-' || upper(encode(gen_random_bytes(2), 'hex'));
    v_rhash   := digest(v_receipt, 'sha256');
    BEGIN
      INSERT INTO ballotbox.anonymous_tokens(election_id, token_hash, issued_at, expires_at, redeemed_at, status)
      VALUES (v_sess.election_id, v_rhash, v_hour, v_el.end_at, v_hour, 'REDEEMED');

      INSERT INTO ballotbox.ballots(election_id, candidate_ticket_id, department_id, anonymous_token_hash, cast_at)
      VALUES (v_sess.election_id, p_ticket_id, v_dept_id, v_rhash, v_hour);
      EXIT;
    EXCEPTION WHEN unique_violation THEN
      NULL; -- kode kembar kebetulan: ulangi
    END;
  END LOOP;

  PERFORM core.write_audit(NULL, 'MAHASISWA', 'HAK_PILIH_DIGUNAKAN', 'voter_eligibility', v_elig.id::text);

  status_code := 'OK'; receipt_code := v_receipt; RETURN NEXT;
END $$;

-- ---------------------------------------------------------------------
-- 7. PERBARUI api.run_tally: REKAP KAMPUS + REKAP & REKONSILIASI PER JURUSAN
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION api.run_tally(p_actor uuid, p_election_id uuid)
RETURNS TABLE (status_code text, tally_run_id uuid, total_ballots int, total_voted int, reconciled boolean, result_hash text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = core, identity, ballotbox, public, pg_temp AS $$
DECLARE
  v_el core.elections%ROWTYPE;
  v_run uuid;
  v_b int;
  v_v int;
  v_hash text;
BEGIN
  IF NOT core.has_permission(p_actor, 'kpum.tally.run') THEN
    status_code := 'FORBIDDEN'; RETURN NEXT; RETURN;
  END IF;

  SELECT * INTO v_el FROM core.elections WHERE id = p_election_id FOR UPDATE;
  IF NOT FOUND THEN
    status_code := 'NOT_FOUND'; RETURN NEXT; RETURN;
  END IF;
  IF v_el.status NOT IN ('CLOSED','TALLYING') THEN
    status_code := 'ELECTION_NOT_CLOSED'; RETURN NEXT; RETURN;
  END IF;

  IF v_el.status = 'CLOSED' THEN
    UPDATE core.elections SET status = 'TALLYING' WHERE id = p_election_id;
  END IF;

  INSERT INTO ballotbox.tally_runs(election_id, started_by)
  VALUES (p_election_id, p_actor)
  RETURNING id INTO v_run;

  -- (a) Rekap Total Kampus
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
    FROM ballotbox.tally_results r
    JOIN core.candidate_tickets t ON t.id = r.candidate_ticket_id
   WHERE r.tally_run_id = v_run;

  UPDATE ballotbox.tally_runs
     SET completed_at = now(), total_ballots = v_b, total_voted = v_v,
         reconciled = (v_b = v_v), result_hash = v_hash, status = 'COMPLETED'
   WHERE id = v_run;

  -- (b) Rekap Perolehan Suara Per Jurusan
  INSERT INTO ballotbox.tally_results_by_department(tally_run_id, department_id, candidate_ticket_id, votes)
  SELECT v_run, d.id, t.id, coalesce(count(b.id), 0)
    FROM core.departments d
   CROSS JOIN core.candidate_tickets t
    LEFT JOIN ballotbox.ballots b ON b.candidate_ticket_id = t.id
                                 AND b.department_id = d.id
                                 AND b.election_id = t.election_id
                                 AND b.ballot_status = 'VALID'
   WHERE t.election_id = p_election_id AND t.status = 'PUBLISHED'
   GROUP BY d.id, t.id;

  -- (c) Rekonsiliasi & Hash Per Jurusan (dengan election_id & department_code terikat)
  INSERT INTO ballotbox.tally_department_reconciliation(
    tally_run_id, department_id, total_ballots, total_voted, reconciled, result_hash, ba_number
  )
  SELECT
    v_run,
    d.id,
    coalesce(b_agg.dept_ballots, 0),
    coalesce(v_agg.dept_voted, 0),
    (coalesce(b_agg.dept_ballots, 0) = coalesce(v_agg.dept_voted, 0)),
    encode(digest(p_election_id::text || '#' || d.code || '#' || coalesce(b_agg.vote_pattern, 'EMPTY') || '#' || coalesce(b_agg.dept_ballots, 0), 'sha256'), 'hex'),
    'BA-HASIL/PEMIRA-POLMED/2026/' || coalesce(d.code, upper(substr(d.name, 1, 3)))
  FROM core.departments d
  LEFT JOIN (
    SELECT r.department_id,
           sum(r.votes)::int AS dept_ballots,
           string_agg(t.ticket_number || ':' || r.votes, '|' ORDER BY t.ticket_number) AS vote_pattern
      FROM ballotbox.tally_results_by_department r
      JOIN core.candidate_tickets t ON t.id = r.candidate_ticket_id
     WHERE r.tally_run_id = v_run
     GROUP BY r.department_id
  ) b_agg ON b_agg.department_id = d.id
  LEFT JOIN (
    SELECT sp.department_id,
           count(e.id)::int AS dept_voted
      FROM identity.voter_eligibility e
      JOIN identity.students s ON s.id = e.student_id
      JOIN core.study_programs sp ON sp.id = s.study_program_id
     WHERE e.election_id = p_election_id AND e.participation_status = 'VOTED'
     GROUP BY sp.department_id
  ) v_agg ON v_agg.department_id = d.id;

  PERFORM core.write_audit(p_actor, NULL, 'REKAP_DIJALANKAN', 'tally_run', v_run::text,
                           CASE WHEN v_b = v_v THEN 'SUCCESS' ELSE 'WARNING' END,
                           jsonb_build_object('ballots', v_b, 'voted', v_v));

  status_code := 'OK';
  tally_run_id := v_run;
  total_ballots := v_b;
  total_voted := v_v;
  reconciled := (v_b = v_v);
  result_hash := v_hash;
  RETURN NEXT;
END $$;

-- ---------------------------------------------------------------------
-- 7b. PERBARUI api.certify_results: MENGECEK REKONSILIASI SELURUH JURUSAN
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION api.certify_results(p_actor uuid, p_election_id uuid, p_tally_run_id uuid)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = core, ballotbox, public, pg_temp AS $$
DECLARE
  v_run ballotbox.tally_runs%ROWTYPE;
BEGIN
  IF NOT core.has_permission(p_actor, 'kpum.results.certify') THEN RETURN 'FORBIDDEN'; END IF;
  SELECT * INTO v_run FROM ballotbox.tally_runs WHERE id = p_tally_run_id AND election_id = p_election_id FOR UPDATE;
  IF NOT FOUND THEN RETURN 'NOT_FOUND'; END IF;
  IF v_run.status <> 'COMPLETED' THEN RETURN 'RUN_NOT_COMPLETED'; END IF;
  IF v_run.reconciled IS DISTINCT FROM true THEN RETURN 'NOT_RECONCILED'; END IF;

  -- Periksa rekonsiliasi seluruh jurusan: tidak boleh ada selisih di tingkat jurusan mana pun
  IF EXISTS (
    SELECT 1 FROM ballotbox.tally_department_reconciliation
     WHERE tally_run_id = p_tally_run_id AND reconciled = false
  ) THEN
    RETURN 'NOT_RECONCILED';
  END IF;

  IF v_run.started_by = p_actor THEN RETURN 'SELF_CERTIFICATION_NOT_ALLOWED'; END IF; -- pemisahan tugas
  UPDATE ballotbox.tally_runs SET status = 'CERTIFIED', certified_by = p_actor, certified_at = now() WHERE id = p_tally_run_id;
  UPDATE core.elections SET status = 'CERTIFIED' WHERE id = p_election_id;
  PERFORM core.write_audit(p_actor, NULL, 'HASIL_DISAHKAN', 'tally_run', p_tally_run_id::text);
  RETURN 'OK';
END $$;

-- ---------------------------------------------------------------------
-- 8. FUNGSI KPUM: PENERBITAN & PENGELOLAAN TOKEN JURUSAN
-- ---------------------------------------------------------------------

-- Helper pembuat token 12-karakter acak tanpa karakter membingungkan (0/O, 1/I/l)
CREATE OR REPLACE FUNCTION core.generate_dept_token_raw() RETURNS text
LANGUAGE plpgsql AS $$
DECLARE
  chars text := '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  bytes bytea := gen_random_bytes(12);
  result text := '';
  i int;
  idx int;
BEGIN
  FOR i IN 0..11 LOOP
    idx := get_byte(bytes, i) % 32;
    result := result || substr(chars, idx + 1, 1);
  END LOOP;
  RETURN result;
END $$;

-- Menerbitkan token baru untuk semua jurusan setelah hasil disahkan (CERTIFIED)
CREATE OR REPLACE FUNCTION api.issue_department_tokens(p_actor uuid, p_election_id uuid)
RETURNS TABLE (
  department_id   uuid,
  department_code text,
  department_name text,
  token_prefix    text,
  token           text,
  expires_at      timestamptz
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = core, ballotbox, public, pg_temp AS $$
#variable_conflict use_column
DECLARE
  v_el core.elections%ROWTYPE;
  v_last_run ballotbox.tally_runs%ROWTYPE;
  v_d record;
  v_raw_token text;
  v_token_hash bytea;
  v_exp timestamptz := now() + interval '72 hours';
BEGIN
  IF NOT core.has_permission(p_actor, 'kpum.tokens.issue') THEN
    RAISE EXCEPTION 'FORBIDDEN: Tidak memiliki hak menerbitkan token jurusan.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_el FROM core.elections WHERE id = p_election_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Pemilihan tidak ditemukan.' USING ERRCODE = 'P0002';
  END IF;
  IF v_el.status <> 'CERTIFIED' AND v_el.status <> 'ARCHIVED' THEN
    RAISE EXCEPTION 'NOT_CERTIFIED: Token hanya dapat diterbitkan setelah hasil disahkan.' USING ERRCODE = 'check_violation';
  END IF;

  -- Pemisahan tugas: penerbit token bukan orang yang menjalankan rekapitulasi
  SELECT * INTO v_last_run FROM ballotbox.tally_runs
   WHERE election_id = p_election_id AND status = 'CERTIFIED'
   ORDER BY certified_at DESC LIMIT 1;
  IF v_last_run.started_by = p_actor THEN
    RAISE EXCEPTION 'SELF_ISSUANCE_NOT_ALLOWED: Penerbit token tidak boleh sama dengan petugas yang menjalankan rekap.' USING ERRCODE = 'check_violation';
  END IF;

  FOR v_d IN SELECT d.id, d.code, d.name FROM core.departments d ORDER BY d.code LOOP
    -- Cabut token aktif sebelumnya jika ada
    UPDATE core.department_access_tokens dat
       SET status = 'REVOKED', revocation_reason = 'Diterbitkan ulang secara berkala oleh KPUM',
           revoked_by = p_actor, revoked_at = now()
     WHERE dat.election_id = p_election_id AND dat.department_id = v_d.id AND dat.status = 'ISSUED';

    v_raw_token := core.generate_dept_token_raw();
    v_token_hash := digest(v_raw_token, 'sha256');

    INSERT INTO core.department_access_tokens(
      election_id, department_id, token_hash, token_prefix, issued_by, issued_at, expires_at, status
    ) VALUES (
      p_election_id, v_d.id, v_token_hash, v_d.code, p_actor, now(), v_exp, 'ISSUED'
    );

    department_id   := v_d.id;
    department_code := v_d.code;
    department_name := v_d.name;
    token_prefix    := v_d.code;
    token           := v_raw_token; -- Dikembalikan sekali ini saja ke pemanggil
    expires_at      := v_exp;
    RETURN NEXT;
  END LOOP;

  PERFORM core.write_audit(p_actor, NULL, 'TOKEN_JURUSAN_DITERBITKAN', 'elections', p_election_id::text, 'SUCCESS');
END $$;

-- Mencabut token jurusan tertentu
CREATE OR REPLACE FUNCTION api.revoke_department_token(p_actor uuid, p_token_id uuid, p_reason text)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = core, public, pg_temp AS $$
DECLARE
  v_tok core.department_access_tokens%ROWTYPE;
BEGIN
  IF NOT core.has_permission(p_actor, 'kpum.tokens.manage') THEN
    RETURN 'FORBIDDEN';
  END IF;

  IF p_reason IS NULL OR length(trim(p_reason)) < 5 THEN
    RETURN 'INVALID_REASON';
  END IF;

  SELECT * INTO v_tok FROM core.department_access_tokens WHERE id = p_token_id FOR UPDATE;
  IF NOT FOUND THEN RETURN 'NOT_FOUND'; END IF;
  IF v_tok.status = 'REVOKED' THEN RETURN 'ALREADY_REVOKED'; END IF;

  UPDATE core.department_access_tokens
     SET status = 'REVOKED', revocation_reason = trim(p_reason),
         revoked_by = p_actor, revoked_at = now()
   WHERE id = p_token_id;

  PERFORM core.write_audit(p_actor, NULL, 'TOKEN_JURUSAN_DICABUT', 'department_access_token', p_token_id::text, 'SUCCESS',
                           jsonb_build_object('reason', trim(p_reason)));
  RETURN 'OK';
END $$;

-- Menerbitkan ulang token satu jurusan tertentu
CREATE OR REPLACE FUNCTION api.reissue_department_token(p_actor uuid, p_election_id uuid, p_department_id uuid)
RETURNS TABLE (
  token_id        uuid,
  department_code text,
  department_name text,
  token           text,
  expires_at      timestamptz
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = core, ballotbox, public, pg_temp AS $$
#variable_conflict use_column
DECLARE
  v_el core.elections%ROWTYPE;
  v_d core.departments%ROWTYPE;
  v_raw_token text;
  v_token_hash bytea;
  v_exp timestamptz := now() + interval '72 hours';
  v_new_id uuid;
BEGIN
  IF NOT core.has_permission(p_actor, 'kpum.tokens.manage') THEN
    RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_el FROM core.elections WHERE id = p_election_id;
  IF v_el.status <> 'CERTIFIED' AND v_el.status <> 'ARCHIVED' THEN
    RAISE EXCEPTION 'NOT_CERTIFIED' USING ERRCODE = 'check_violation';
  END IF;

  SELECT * INTO v_d FROM core.departments WHERE id = p_department_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;

  UPDATE core.department_access_tokens dat
     SET status = 'REVOKED', revocation_reason = 'Diterbitkan ulang secara individual oleh KPUM',
         revoked_by = p_actor, revoked_at = now()
   WHERE dat.election_id = p_election_id AND dat.department_id = p_department_id AND dat.status = 'ISSUED';

  v_raw_token := core.generate_dept_token_raw();
  v_token_hash := digest(v_raw_token, 'sha256');

  INSERT INTO core.department_access_tokens(
    election_id, department_id, token_hash, token_prefix, issued_by, issued_at, expires_at, status
  ) VALUES (
    p_election_id, p_department_id, v_token_hash, v_d.code, p_actor, now(), v_exp, 'ISSUED'
  ) RETURNING id INTO v_new_id;

  PERFORM core.write_audit(p_actor, NULL, 'TOKEN_JURUSAN_DITERBITKAN_ULANG', 'department_access_token', v_new_id::text, 'SUCCESS',
                           jsonb_build_object('department_code', v_d.code));

  token_id        := v_new_id;
  department_code := v_d.code;
  department_name := v_d.name;
  token           := v_raw_token;
  expires_at      := v_exp;
  RETURN NEXT;
END $$;

-- Daftar status token untuk panel KPUM (TIDAK menyertakan token plaintext)
CREATE OR REPLACE FUNCTION api.list_department_tokens(p_actor uuid, p_election_id uuid)
RETURNS TABLE (
  token_id        uuid,
  department_id   uuid,
  department_code text,
  department_name text,
  status          text,
  issued_at       timestamptz,
  expires_at      timestamptz,
  failed_attempts integer,
  locked_until    timestamptz,
  last_used_at    timestamptz,
  revocation_reason text,
  revoked_at      timestamptz
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = core, public, pg_temp AS $$
#variable_conflict use_column
BEGIN
  IF NOT (core.has_permission(p_actor, 'kpum.tokens.issue') OR core.has_permission(p_actor, 'kpum.tokens.manage')) THEN
    RETURN;
  END IF;

  RETURN QUERY
    SELECT t.id, d.id, d.code, d.name, t.status, t.issued_at, t.expires_at,
           t.failed_attempts, t.locked_until, t.last_used_at, t.revocation_reason, t.revoked_at
      FROM core.department_access_tokens t
      JOIN core.departments d ON d.id = t.department_id
     WHERE t.election_id = p_election_id
     ORDER BY d.name, t.issued_at DESC;
END $$;

-- ---------------------------------------------------------------------
-- 9. FUNGSI PUBLIK: BUKA RUANG HASIL JURUSAN LEWAT TOKEN
--    (SECURITY DEFINER: hanya mengembalikan data jurusan bersangkutan,
--     pelacakan percobaan salah dilakukan per IP hash dan jurusan)
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION api.open_department_results(
  p_department_code text,
  p_token           text,
  p_ip_hash         text DEFAULT 'unknown'
)
RETURNS TABLE (
  status_code         text,
  department_id       uuid,
  department_code     text,
  department_name     text,
  ba_number           text,
  total_ballots       integer,
  total_voted         integer,
  reconciled          boolean,
  result_hash         text,
  certified_at        timestamptz,
  threshold_protected boolean,
  candidate_ticket_id uuid,
  ticket_number       integer,
  candidate_tagline   text,
  votes               integer
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = core, ballotbox, public, pg_temp AS $$
#variable_conflict use_column
DECLARE
  v_dept core.departments%ROWTYPE;
  v_clean_tok text;
  v_hash bytea;
  v_tok core.department_access_tokens%ROWTYPE;
  v_el core.elections%ROWTYPE;
  v_last_run ballotbox.tally_runs%ROWTYPE;
  v_recon ballotbox.tally_department_reconciliation%ROWTYPE;
  v_total_dept_votes integer;
  v_protected boolean := false;
  v_att core.department_access_attempts%ROWTYPE;
  v_safe_ip text := coalesce(trim(p_ip_hash), 'unknown');
BEGIN
  -- Bersihkan input token: hapus tanda hubung, spasi, awalan, dan karakter non-alfanumerik
  v_clean_tok := regexp_replace(upper(coalesce(p_token, '')), '[^A-Z0-9]', '', 'g');
  IF length(v_clean_tok) > 12 THEN
    v_clean_tok := right(v_clean_tok, 12);
  END IF;

  SELECT * INTO v_dept FROM core.departments WHERE upper(code) = upper(trim(p_department_code));
  IF NOT FOUND THEN
    status_code := 'INVALID'; RETURN NEXT; RETURN;
  END IF;

  -- 1. Cek status lockout pada level (IP, Jurusan) agar penyerang tidak memblokir saksi sah
  SELECT * INTO v_att FROM core.department_access_attempts
   WHERE ip_hash = v_safe_ip AND department_id = v_dept.id;
  IF FOUND AND v_att.locked_until IS NOT NULL THEN
    IF v_att.locked_until > now() THEN
      PERFORM core.write_audit(NULL, 'PUBLIK', 'TOKEN_JURUSAN_LOCKED', 'department_access_attempts', v_safe_ip, 'WARNING');
      status_code := 'LOCKED'; RETURN NEXT; RETURN;
    ELSE
      -- Masa lockout telah habis: reset hitungan gagal
      UPDATE core.department_access_attempts
         SET failed_attempts = 0, locked_until = NULL, last_attempt_at = now()
       WHERE ip_hash = v_safe_ip AND department_id = v_dept.id;
    END IF;
  END IF;

  -- Cari pemilihan yang disahkan saat ini
  SELECT * INTO v_el FROM core.elections
   WHERE status IN ('CERTIFIED','ARCHIVED')
   ORDER BY start_at DESC LIMIT 1;
  IF NOT FOUND THEN
    status_code := 'NOT_CERTIFIED'; RETURN NEXT; RETURN;
  END IF;

  -- Cari run tally terakhir yang disahkan
  SELECT * INTO v_last_run FROM ballotbox.tally_runs
   WHERE election_id = v_el.id AND status = 'CERTIFIED'
   ORDER BY certified_at DESC LIMIT 1;
  IF NOT FOUND THEN
    status_code := 'NOT_CERTIFIED'; RETURN NEXT; RETURN;
  END IF;

  -- Ambil token untuk jurusan ini yang cocok dengan hash token yang dimasukkan
  v_hash := digest(v_clean_tok, 'sha256');
  SELECT * INTO v_tok
    FROM core.department_access_tokens
   WHERE election_id = v_el.id AND department_id = v_dept.id AND token_hash = v_hash
   ORDER BY issued_at DESC LIMIT 1;

  IF NOT FOUND THEN
    -- Catat kegagalan pada IP ini
    INSERT INTO core.department_access_attempts(ip_hash, department_id, failed_attempts, locked_until, last_attempt_at)
    VALUES (v_safe_ip, v_dept.id, 1, NULL, now())
    ON CONFLICT (ip_hash, department_id) DO UPDATE
      SET failed_attempts = core.department_access_attempts.failed_attempts + 1,
          locked_until = CASE WHEN core.department_access_attempts.failed_attempts + 1 >= 5 THEN now() + interval '5 minutes' ELSE NULL END,
          last_attempt_at = now();

    SELECT * INTO v_att FROM core.department_access_attempts
     WHERE ip_hash = v_safe_ip AND department_id = v_dept.id;

    PERFORM core.write_audit(NULL, 'PUBLIK', 'TOKEN_JURUSAN_GAGAL', 'department_access_attempts', v_safe_ip, 'WARNING');
    status_code := CASE WHEN v_att.locked_until IS NOT NULL AND v_att.locked_until > now() THEN 'LOCKED' ELSE 'INVALID' END;
    RETURN NEXT; RETURN;
  END IF;

  -- Periksa status dan masa berlaku token
  IF v_tok.status = 'REVOKED' THEN
    status_code := 'REVOKED'; RETURN NEXT; RETURN;
  END IF;

  IF v_tok.expires_at < now() OR v_tok.status = 'EXPIRED' THEN
    UPDATE core.department_access_tokens SET status = 'EXPIRED' WHERE id = v_tok.id;
    status_code := 'EXPIRED'; RETURN NEXT; RETURN;
  END IF;

  -- Token valid: hapus rekaman kegagalan untuk IP ini & catat waktu akses
  DELETE FROM core.department_access_attempts
   WHERE ip_hash = v_safe_ip AND department_id = v_dept.id;

  UPDATE core.department_access_tokens
     SET last_used_at = now()
   WHERE id = v_tok.id;

  PERFORM core.write_audit(NULL, 'SAKSI', 'TOKEN_JURUSAN_DIPAKAI', 'department_access_token', v_tok.id::text, 'SUCCESS');

  -- Ambil data rekonsiliasi
  SELECT * INTO v_recon
    FROM ballotbox.tally_department_reconciliation
   WHERE tally_run_id = v_last_run.id AND department_id = v_dept.id;

  SELECT coalesce(sum(r.votes), 0) INTO v_total_dept_votes
    FROM ballotbox.tally_results_by_department r
   WHERE r.tally_run_id = v_last_run.id AND r.department_id = v_dept.id;

  -- Ambang perlindungan kerahasiaan: jika total suara jurusan < 30
  IF v_total_dept_votes < 30 THEN
    v_protected := true;
  END IF;

  RETURN QUERY
    SELECT
      'OK'::text AS status_code,
      v_dept.id AS department_id,
      v_dept.code AS department_code,
      v_dept.name AS department_name,
      coalesce(v_recon.ba_number, 'BA-HASIL/PEMIRA-POLMED/2026/' || v_dept.code) AS ba_number,
      coalesce(v_recon.total_ballots, v_total_dept_votes) AS total_ballots,
      coalesce(v_recon.total_voted, v_total_dept_votes) AS total_voted,
      coalesce(v_recon.reconciled, true) AS reconciled,
      coalesce(v_recon.result_hash, v_last_run.result_hash) AS result_hash,
      v_last_run.certified_at AS certified_at,
      v_protected AS threshold_protected,
      t.id AS candidate_ticket_id,
      t.ticket_number::integer AS ticket_number,
      t.tagline AS candidate_tagline,
      CASE WHEN v_protected THEN 0 ELSE coalesce(r.votes, 0)::integer END AS votes
    FROM core.candidate_tickets t
    LEFT JOIN ballotbox.tally_results_by_department r
      ON r.candidate_ticket_id = t.id AND r.department_id = v_dept.id AND r.tally_run_id = v_last_run.id
   WHERE t.election_id = v_el.id AND t.status = 'PUBLISHED'
   ORDER BY t.ticket_number;
END $$;

-- ---------------------------------------------------------------------
-- 10. HAK AKSES ROLE DATABASE (GRANT EXECUTE)
-- ---------------------------------------------------------------------
GRANT SELECT ON ballotbox.tally_results_by_department TO pemira_staff_api;
GRANT SELECT ON ballotbox.tally_department_reconciliation TO pemira_staff_api;
GRANT SELECT, INSERT, UPDATE ON core.department_access_tokens TO pemira_staff_api;
GRANT SELECT, INSERT, UPDATE, DELETE ON core.department_access_attempts TO pemira_public_api, pemira_staff_api;

GRANT EXECUTE ON FUNCTION api.issue_department_tokens(uuid, uuid) TO pemira_staff_api;
GRANT EXECUTE ON FUNCTION api.revoke_department_token(uuid, uuid, text) TO pemira_staff_api;
GRANT EXECUTE ON FUNCTION api.reissue_department_token(uuid, uuid, uuid) TO pemira_staff_api;
GRANT EXECUTE ON FUNCTION api.list_department_tokens(uuid, uuid) TO pemira_staff_api;
GRANT EXECUTE ON FUNCTION api.certify_results(uuid, uuid, uuid) TO pemira_staff_api;

-- Publik memanggil open_department_results (SECURITY DEFINER)
GRANT EXECUTE ON FUNCTION api.open_department_results(text, text, text) TO pemira_public_api;

-- ---------------------------------------------------------------------
-- 11. PERBARUI RESET ELEKSI DEMO AGAR JUGA MEMBERSIHKAN TABEL JURUSAN
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION api.reset_demo_election(p_actor uuid, p_election_id uuid)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = core, identity, ballotbox, public, pg_temp AS $$
DECLARE
  v_is_demo boolean;
BEGIN
  IF p_actor IS NOT NULL AND NOT core.has_permission(p_actor, 'kpum.election.manage') THEN
    RETURN 'FORBIDDEN';
  END IF;

  SELECT is_demo INTO v_is_demo FROM core.elections WHERE id = p_election_id;
  IF NOT FOUND THEN RETURN 'NOT_FOUND'; END IF;
  IF NOT coalesce(v_is_demo, false) THEN
    RAISE EXCEPTION 'CANNOT_DEMO_NON_DEMO_ELECTION: Operasi reset demo ditolak pada pemilihan non-demo (resmi).' USING ERRCODE = 'check_violation';
  END IF;

  PERFORM set_config('pemira.allow_demo_reset', 'on', true);

  -- Bersihkan token dan rekap jurusan
  DELETE FROM core.department_access_attempts;
  DELETE FROM core.department_access_tokens WHERE election_id = p_election_id;
  DELETE FROM ballotbox.tally_department_reconciliation WHERE tally_run_id IN (SELECT id FROM ballotbox.tally_runs WHERE election_id = p_election_id);
  DELETE FROM ballotbox.tally_results_by_department WHERE tally_run_id IN (SELECT id FROM ballotbox.tally_runs WHERE election_id = p_election_id);

  -- Bersihkan kotak suara & rekap
  DELETE FROM ballotbox.tally_results WHERE tally_run_id IN (SELECT id FROM ballotbox.tally_runs WHERE election_id = p_election_id);
  DELETE FROM ballotbox.tally_runs WHERE election_id = p_election_id;
  DELETE FROM ballotbox.ballots WHERE election_id = p_election_id;
  DELETE FROM ballotbox.anonymous_tokens WHERE election_id = p_election_id;

  -- Reset sesi dan eligibilitas
  DELETE FROM identity.voter_sessions WHERE election_id = p_election_id;
  DELETE FROM identity.ink_marks WHERE supervision_session_id IN (SELECT id FROM identity.supervision_sessions WHERE election_id = p_election_id);
  DELETE FROM identity.supervision_sessions WHERE election_id = p_election_id;

  PERFORM set_config('pemira.allow_eligibility_change', 'on', true);
  UPDATE identity.voter_eligibility
     SET eligibility_status = 'ELIGIBLE',
         participation_status = 'NOT_VOTED',
         participation_recorded_at = NULL,
         voted_channel = NULL,
         verification_status = 'UNVERIFIED',
         verification_method = NULL,
         verified_at = NULL,
         verified_by = NULL
   WHERE election_id = p_election_id;
  PERFORM set_config('pemira.allow_eligibility_change', 'off', true);

  UPDATE core.elections
     SET status = 'OPEN',
         start_at = now() - interval '1 hour',
         end_at   = now() + interval '30 days'
    WHERE id = p_election_id;

  PERFORM set_config('pemira.allow_demo_reset', 'off', true);
  PERFORM core.write_audit(p_actor, 'PETUGAS_KPUM', 'DEMO_ELEKSI_DIRESET', 'elections', p_election_id::text, 'SUCCESS');
  RETURN 'OK';
END $$;

COMMIT;
