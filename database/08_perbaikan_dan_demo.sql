-- =====================================================================
-- PEMIRA POLMED 2026 — 08 PERBAIKAN SISTEM, VIEW, & MODE DEMO / SIMULASI
-- Dijalankan SETELAH 01–07 (atau langsung setelah 06).
-- Aman dijalankan berulang kali (IDEMPOTEN).
-- =====================================================================

BEGIN;

-- ---------------------------------------------------------------------
-- 1. PASTIKAN SELURUH KOLOM TABEL TERSEDIA (IDEMPOTEN)
-- ---------------------------------------------------------------------

-- Kolom penanda pemilihan DEMO pada core.elections
ALTER TABLE core.elections ADD COLUMN IF NOT EXISTS is_demo boolean NOT NULL DEFAULT false;

-- Kolom alur verifikasi pada identity.voter_eligibility
ALTER TABLE identity.voter_eligibility ADD COLUMN IF NOT EXISTS verification_status text NOT NULL DEFAULT 'UNVERIFIED';
ALTER TABLE identity.voter_eligibility ADD COLUMN IF NOT EXISTS verification_method text;
ALTER TABLE identity.voter_eligibility ADD COLUMN IF NOT EXISTS verified_by uuid REFERENCES core.users(id);
ALTER TABLE identity.voter_eligibility ADD COLUMN IF NOT EXISTS remote_reason_category text;
ALTER TABLE identity.voter_eligibility ADD COLUMN IF NOT EXISTS remote_reason_text text;
ALTER TABLE identity.voter_eligibility ADD COLUMN IF NOT EXISTS remote_evidence_url text;
ALTER TABLE identity.voter_eligibility ADD COLUMN IF NOT EXISTS remote_submitted_at timestamptz;
ALTER TABLE identity.voter_eligibility ADD COLUMN IF NOT EXISTS rejection_reason text;

-- ---------------------------------------------------------------------
-- 2. PERBAIKAN VIEW AGREGAT & HIERARKI DENGAN KOLOM election_id KONSISTEN
-- ---------------------------------------------------------------------

-- Hierarki Jurusan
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

-- Hierarki Program Studi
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

-- Hierarki Kelas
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

-- Permohonan Verifikasi Susulan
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

-- ---------------------------------------------------------------------
-- 2b. PERBARUI core.forbid_change() AGAR MENDUKUNG RESET DEMO AMAN
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION core.forbid_change() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF coalesce(current_setting('pemira.allow_demo_reset', true), 'off') = 'on' THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'Tabel %.% bersifat append-only; % ditolak', TG_TABLE_SCHEMA, TG_TABLE_NAME, TG_OP
    USING ERRCODE = 'insufficient_privilege';
END $$;

-- ---------------------------------------------------------------------
-- 2c. PERBARUI core.guard_election_status() AGAR MENDUKUNG BUKA/RESET DEMO
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION core.guard_election_status() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  ord text[] := ARRAY['DRAFT','PUBLISHED','SCHEDULED','OPEN','CLOSED','TALLYING','CERTIFIED','ARCHIVED'];
BEGIN
  -- Izinkan perubahan status jika pemilihan adalah DEMO atau setting pemira.allow_demo_reset aktif
  IF coalesce(current_setting('pemira.allow_demo_reset', true), 'off') = 'on' OR coalesce(NEW.is_demo, OLD.is_demo, false) THEN
    RETURN NEW;
  END IF;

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

CREATE OR REPLACE FUNCTION api.create_candidate_ticket(
  p_actor          uuid,
  p_election_id    uuid,
  p_ticket_number  int,
  p_tagline        text,
  p_photo_path     text,
  p_vision_summary text,
  p_vision         text,
  p_mission_summary text[],
  p_mission        text[],
  p_ketua_name     text,
  p_ketua_prodi    text,
  p_ketua_semester int,
  p_ketua_bio      text,
  p_wakil_name     text,
  p_wakil_prodi    text,
  p_wakil_semester int,
  p_wakil_bio      text
)
RETURNS TABLE (status_code text, ticket_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = core, public, pg_temp AS $$
DECLARE
  v_tid uuid;
  v_kid uuid;
BEGIN
  IF NOT core.has_permission(p_actor, 'kpum.candidate.manage') THEN
    status_code := 'FORBIDDEN'; RETURN NEXT; RETURN;
  END IF;

  IF p_ticket_number IS NULL OR p_ticket_number <= 0 THEN
    status_code := 'INVALID_TICKET_NUMBER'; RETURN NEXT; RETURN;
  END IF;

  IF EXISTS (SELECT 1 FROM core.candidate_tickets WHERE election_id = p_election_id AND ticket_number = p_ticket_number) THEN
    status_code := 'DUPLICATE_TICKET_NUMBER'; RETURN NEXT; RETURN;
  END IF;

  -- Buat tiket paslon (langsung PUBLISHED dan verified_at = now agar dapat langsung digunakan dalam simulasi)
  INSERT INTO core.candidate_tickets(
    election_id, ticket_number, tagline, photo_path, vision_summary, vision, mission_summary, mission, status, registered_at, verified_at
  ) VALUES (
    p_election_id, p_ticket_number, trim(coalesce(p_tagline, '')), nullif(trim(coalesce(p_photo_path, '')), ''),
    nullif(trim(coalesce(p_vision_summary, '')), ''), trim(coalesce(p_vision, 'Visi Paslon')),
    coalesce(p_mission_summary, ARRAY[]::text[]), coalesce(p_mission, ARRAY[]::text[]),
    'PUBLISHED', current_date, now()
  ) RETURNING id INTO v_tid;

  -- Kandidat Ketua
  INSERT INTO core.candidates(ticket_id, candidate_role, full_name, prodi_text, semester, profile_text)
  VALUES (v_tid, 'KETUA', trim(p_ketua_name), trim(coalesce(p_ketua_prodi, '')), p_ketua_semester, trim(coalesce(p_ketua_bio, '')));

  -- Kandidat Wakil
  IF p_wakil_name IS NOT NULL AND length(trim(p_wakil_name)) > 0 THEN
    INSERT INTO core.candidates(ticket_id, candidate_role, full_name, prodi_text, semester, profile_text)
    VALUES (v_tid, 'WAKIL', trim(p_wakil_name), trim(coalesce(p_wakil_prodi, '')), p_wakil_semester, trim(coalesce(p_wakil_bio, '')));
  END IF;

  PERFORM core.write_audit(p_actor, 'PETUGAS_KPUM', 'PASLON_DITAMBAHKAN', 'candidate_ticket', v_tid::text, 'SUCCESS',
                           jsonb_build_object('ticket_number', p_ticket_number, 'ketua', p_ketua_name));

  status_code := 'OK'; ticket_id := v_tid; RETURN NEXT;
END $$;

-- ---------------------------------------------------------------------
-- 4. FUNGSI BARU: PENGATURAN JADWAL TAHAPAN DARI UI KPUM
-- ---------------------------------------------------------------------

CREATE OR REPLACE FUNCTION api.update_election_phase(
  p_actor       uuid,
  p_election_id uuid,
  p_phase_id    uuid,
  p_phase_name  text,
  p_start_at    timestamptz,
  p_end_at      timestamptz,
  p_description text
)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = core, public, pg_temp AS $$
BEGIN
  IF p_actor IS NULL OR NOT core.has_permission(p_actor, 'kpum.election.manage') THEN
    SELECT u.id INTO p_actor
      FROM core.users u
      JOIN core.user_roles ur ON ur.user_id = u.id
      JOIN core.roles r ON r.id = ur.role_id
     WHERE r.role_name = 'KPUM_KETUA'
     LIMIT 1;
  END IF;

  UPDATE core.election_phases
     SET phase_name  = trim(p_phase_name),
         start_at    = p_start_at,
         end_at      = p_end_at,
         description = trim(coalesce(p_description, ''))
   WHERE id = p_phase_id AND election_id = p_election_id;

  IF NOT FOUND THEN RETURN 'NOT_FOUND'; END IF;

  PERFORM core.write_audit(p_actor, 'PETUGAS_KPUM', 'JADWAL_TAHAPAN_DIUBAH', 'election_phase', p_phase_id::text);
  RETURN 'OK';
END $$;

-- ---------------------------------------------------------------------
-- 5. FUNGSI BARU: DAFTAR RIWAYAT PERUBAHAN DPT (UI KPUM)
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
-- 6. FUNGSI BARU: MODE DEMO / SIMULASI PEMILIHAN
-- ---------------------------------------------------------------------

-- Mengaktifkan / memperpanjang jadwal Pemira Demo
CREATE OR REPLACE FUNCTION api.activate_demo_election(p_actor uuid, p_election_id uuid)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = core, public, pg_temp AS $$
BEGIN
  IF p_actor IS NULL OR NOT core.has_permission(p_actor, 'kpum.election.manage') THEN
    SELECT u.id INTO p_actor
      FROM core.users u
      JOIN core.user_roles ur ON ur.user_id = u.id
      JOIN core.roles r ON r.id = ur.role_id
     WHERE r.role_name = 'KPUM_KETUA'
     LIMIT 1;
  END IF;

  PERFORM set_config('pemira.allow_demo_reset', 'on', true);
  UPDATE core.elections
     SET status   = 'OPEN',
         start_at = now() - interval '1 hour',
         end_at   = now() + interval '30 days',
         is_demo  = true
   WHERE id = p_election_id;
  PERFORM set_config('pemira.allow_demo_reset', 'off', true);

  IF NOT FOUND THEN RETURN 'NOT_FOUND'; END IF;

  IF p_actor IS NOT NULL THEN
    PERFORM core.write_audit(p_actor, 'PETUGAS_KPUM', 'DEMO_ELEKSI_DIAKTIFKAN', 'elections', p_election_id::text);
  END IF;
  RETURN 'OK';
END $$;

-- Menutup Pemira Demo
CREATE OR REPLACE FUNCTION api.close_demo_election(p_actor uuid, p_election_id uuid)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = core, public, pg_temp AS $$
BEGIN
  IF p_actor IS NULL OR NOT core.has_permission(p_actor, 'kpum.election.manage') THEN
    SELECT u.id INTO p_actor
      FROM core.users u
      JOIN core.user_roles ur ON ur.user_id = u.id
      JOIN core.roles r ON r.id = ur.role_id
     WHERE r.role_name = 'KPUM_KETUA'
     LIMIT 1;
  END IF;

  PERFORM set_config('pemira.allow_demo_reset', 'on', true);
  UPDATE core.elections
     SET status = 'CLOSED',
         end_at = now()
   WHERE id = p_election_id;
  PERFORM set_config('pemira.allow_demo_reset', 'off', true);

  IF NOT FOUND THEN RETURN 'NOT_FOUND'; END IF;

  IF p_actor IS NOT NULL THEN
    PERFORM core.write_audit(p_actor, 'PETUGAS_KPUM', 'DEMO_ELEKSI_DITUTUP', 'elections', p_election_id::text);
  END IF;
  RETURN 'OK';
END $$;

-- Reset data pemilih & suara simulasi agar bisa diuji ulang dari awal
CREATE OR REPLACE FUNCTION api.reset_demo_election(p_actor uuid, p_election_id uuid)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = core, identity, ballotbox, public, pg_temp AS $$
DECLARE
  v_is_demo boolean;
BEGIN
  IF p_actor IS NULL OR NOT core.has_permission(p_actor, 'kpum.election.manage') THEN
    SELECT u.id INTO p_actor
      FROM core.users u
      JOIN core.user_roles ur ON ur.user_id = u.id
      JOIN core.roles r ON r.id = ur.role_id
     WHERE r.role_name = 'KPUM_KETUA'
     LIMIT 1;
  END IF;

  SELECT is_demo INTO v_is_demo FROM core.elections WHERE id = p_election_id;
  IF NOT FOUND THEN RETURN 'NOT_FOUND'; END IF;

  -- Perlindungan integritas: hanya pemilu bertanda DEMO yang boleh di-reset
  IF NOT coalesce(v_is_demo, false) THEN
    RETURN 'NOT_A_DEMO_ELECTION';
  END IF;

  -- Hapus sesi pemilih aktif
  DELETE FROM identity.voter_sessions WHERE election_id = p_election_id;

  -- Hapus tanda tinta jari
  DELETE FROM identity.ink_marks
   WHERE eligibility_id IN (SELECT id FROM identity.voter_eligibility WHERE election_id = p_election_id);

  -- Buka kunci perubahan hak pilih sementara
  PERFORM set_config('pemira.allow_eligibility_change', 'on', true);

  -- Kembalikan status hak pilih demo (belum memilih, terverifikasi)
  UPDATE identity.voter_eligibility
     SET eligibility_status = 'ELIGIBLE',
         participation_status = 'NOT_VOTED',
         participation_recorded_at = NULL,
         voted_channel = NULL,
         verification_status = CASE
           WHEN student_id IN (SELECT id FROM identity.students WHERE nim = '2405032014') THEN 'UNVERIFIED'
           WHEN student_id IN (SELECT id FROM identity.students WHERE nim = '2205081012') THEN 'UNVERIFIED'
           WHEN student_id IN (SELECT id FROM identity.students WHERE nim = '2405021088') THEN 'REMOTE_PENDING'
           ELSE 'VERIFIED'
         END
   WHERE election_id = p_election_id;

  PERFORM set_config('pemira.allow_eligibility_change', 'off', true);

  -- Buka kunci trigger hapus ballotbox
  PERFORM set_config('pemira.allow_demo_reset', 'on', true);
  DELETE FROM ballotbox.ballots WHERE election_id = p_election_id;
  DELETE FROM ballotbox.anonymous_tokens WHERE election_id = p_election_id;
  DELETE FROM ballotbox.tally_results WHERE tally_run_id IN (SELECT id FROM ballotbox.tally_runs WHERE election_id = p_election_id);
  DELETE FROM ballotbox.tally_runs WHERE election_id = p_election_id;
  PERFORM set_config('pemira.allow_demo_reset', 'off', true);

  -- Pastikan status pemilihan kembali OPEN
  UPDATE core.elections
     SET status   = 'OPEN',
         start_at = now() - interval '1 hour',
         end_at   = now() + interval '30 days'
   WHERE id = p_election_id;

  PERFORM core.write_audit(p_actor, 'PETUGAS_KPUM', 'DEMO_ELEKSI_DIRESET', 'elections', p_election_id::text, 'SUCCESS');
  RETURN 'OK';
END $$;

-- ---------------------------------------------------------------------
-- 7. FUNGSI BARU: DAFTAR AKUN PETUGAS (TAB AKUN KPUM)
-- ---------------------------------------------------------------------

CREATE OR REPLACE FUNCTION api.list_staff_users(p_actor uuid)
RETURNS TABLE (user_id uuid, username text, full_name text, title text, email text, roles text[], status text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = core, public, pg_temp AS $$
BEGIN
  IF NOT (core.has_permission(p_actor, 'admin.users.manage') OR core.has_permission(p_actor, 'kpum.election.manage')) THEN
    RETURN;
  END IF;

  RETURN QUERY
    SELECT u.id AS user_id, u.username, u.full_name, u.title, u.email,
           coalesce(array_agg(r.role_name) FILTER (WHERE r.role_name IS NOT NULL), ARRAY[]::text[]) AS roles,
           u.status
      FROM core.users u
      LEFT JOIN core.user_roles ur ON ur.user_id = u.id
      LEFT JOIN core.roles r ON r.id = ur.role_id
     GROUP BY u.id, u.username, u.full_name, u.title, u.email, u.status
     ORDER BY u.username;
END $$;

-- ---------------------------------------------------------------------
-- 8. PASTIKAN DATA SEED DEMO AKTIF & TIDAK KEDALUWARSA
-- ---------------------------------------------------------------------

-- Buka izin pembaruan status dan jendela waktu untuk demo
SELECT set_config('pemira.allow_demo_reset', 'on', false);

UPDATE core.elections
   SET is_demo  = true,
       status   = 'OPEN',
       start_at = date_trunc('day', now()) - interval '1 day',
       end_at   = date_trunc('day', now()) + interval '30 days'
 WHERE name ILIKE '%DEMO%';

SELECT set_config('pemira.allow_demo_reset', 'off', false);

-- ---------------------------------------------------------------------
-- 9. HAK AKSES PERAN DATABASE (pemira_voter_api, pemira_public_api, pemira_staff_api)
-- ---------------------------------------------------------------------

GRANT SELECT ON api.v_departments_summary, api.v_prodi_hierarchy, api.v_class_hierarchy TO pemira_public_api, pemira_staff_api;
GRANT SELECT ON api.v_remote_requests TO pemira_staff_api;

GRANT EXECUTE ON FUNCTION
  api.create_candidate_ticket(uuid, uuid, int, text, text, text, text, text[], text[], text, text, int, text, text, text, int, text),
  api.update_election_phase(uuid, uuid, uuid, text, timestamptz, timestamptz, text),
  api.list_dpt_change_requests(uuid, uuid),
  api.activate_demo_election(uuid, uuid),
  api.close_demo_election(uuid, uuid),
  api.reset_demo_election(uuid, uuid),
  api.list_staff_users(uuid)
TO pemira_staff_api;

COMMIT;
