-- =====================================================================
-- PEMIRA POLMED 2026 — AKSES APLIKASI (tahap integrasi backend)
-- Dijalankan SETELAH 01–02 (dan 03–05 bila memakai data demo).
--
-- Isi:
--   A. Tiga akun LOGIN untuk backend (bukan superuser, tanpa SELECT ke tabel)
--   B. View publik tambahan: detail paslon, tahapan, pengumuman, daftar kelas
--   C. Fungsi tambahan untuk panel petugas (semua memeriksa izin pengguna)
--
-- Cara menjalankan (kata sandi diberikan lewat variabel psql, TIDAK ditulis di file):
--   sudo -u postgres psql -X -d pemira -v ON_ERROR_STOP=1 \
--     -v voter_pw='...' -v public_pw='...' -v staff_pw='...' -f 06_app_access.sql
--
-- Aman dijalankan ulang (idempoten); kata sandi akun akan diperbarui.
-- =====================================================================

-- ---------------------------------------------------------------------
-- A. AKUN LOGIN BACKEND
-- ---------------------------------------------------------------------
SELECT format('CREATE ROLE %I LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD %L', 'pemira_app_voter', :'voter_pw')
 WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'pemira_app_voter') \gexec
SELECT format('CREATE ROLE %I LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD %L', 'pemira_app_public', :'public_pw')
 WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'pemira_app_public') \gexec
SELECT format('CREATE ROLE %I LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD %L', 'pemira_app_staff', :'staff_pw')
 WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'pemira_app_staff') \gexec

SELECT format('ALTER ROLE %I PASSWORD %L', 'pemira_app_voter',  :'voter_pw')  \gexec
SELECT format('ALTER ROLE %I PASSWORD %L', 'pemira_app_public', :'public_pw') \gexec
SELECT format('ALTER ROLE %I PASSWORD %L', 'pemira_app_staff',  :'staff_pw')  \gexec

GRANT pemira_voter_api  TO pemira_app_voter;
GRANT pemira_public_api TO pemira_app_public;
GRANT pemira_staff_api  TO pemira_app_staff;

-- ---------------------------------------------------------------------
-- B. VIEW TAMBAHAN (dibaca lewat schema api, tanpa membuka tabel core)
-- ---------------------------------------------------------------------

-- Detail paslon untuk halaman pemilih/publik: profil, program unggulan, riwayat organisasi
CREATE OR REPLACE VIEW api.v_candidates_detail AS
  SELECT t.election_id, t.id AS ticket_id, t.ticket_number, t.tagline, t.photo_path,
         t.vision_summary, t.vision, t.mission_summary, t.mission, t.registered_at,
         k.full_name AS ketua_name, k.prodi_text AS ketua_prodi, k.semester AS ketua_semester, k.profile_text AS ketua_profile,
         w.full_name AS wakil_name, w.prodi_text AS wakil_prodi, w.semester AS wakil_semester, w.profile_text AS wakil_profile,
         coalesce((SELECT jsonb_agg(jsonb_build_object('title', p.title, 'description', p.description) ORDER BY p.sort_order)
                     FROM core.candidate_programs p WHERE p.ticket_id = t.id), '[]'::jsonb) AS programs,
         coalesce((SELECT jsonb_agg(jsonb_build_object('role', h.role_name, 'org', h.org_name, 'year', h.year_label) ORDER BY h.year_label DESC, h.role_name)
                     FROM core.candidate_org_history h WHERE h.candidate_id = k.id), '[]'::jsonb) AS org_history
    FROM core.candidate_tickets t
    LEFT JOIN core.candidates k ON k.ticket_id = t.id AND k.candidate_role = 'KETUA'
    LEFT JOIN core.candidates w ON w.ticket_id = t.id AND w.candidate_role = 'WAKIL'
   WHERE t.status = 'PUBLISHED';

CREATE OR REPLACE VIEW api.v_election_phases AS
  SELECT p.election_id, p.id AS phase_id, p.sort_order, p.phase_name, p.start_at, p.end_at, p.description
    FROM core.election_phases p JOIN core.elections e ON e.id = p.election_id
   WHERE e.status <> 'DRAFT';

CREATE OR REPLACE VIEW api.v_announcements_public AS
  SELECT a.election_id, a.id AS announcement_id, a.title, a.category, a.summary, a.content,
         a.is_important, a.published_at
    FROM core.announcements a
   WHERE a.status = 'DIPUBLIKASIKAN';

CREATE OR REPLACE VIEW api.v_classes AS
  SELECT c.id AS class_id, sp.name AS prodi, c.class_name, c.semester
    FROM core.classes c JOIN core.study_programs sp ON sp.id = c.study_program_id
   WHERE c.is_active;

GRANT SELECT ON api.v_candidates_detail TO pemira_voter_api, pemira_public_api, pemira_staff_api;
GRANT SELECT ON api.v_election_phases, api.v_announcements_public TO pemira_voter_api, pemira_public_api, pemira_staff_api;
GRANT SELECT ON api.v_classes, api.v_departments_summary, api.v_prodi_hierarchy, api.v_class_hierarchy, api.v_remote_requests TO pemira_staff_api;
GRANT SELECT ON api.v_departments_summary, api.v_prodi_hierarchy, api.v_class_hierarchy TO pemira_public_api;
GRANT EXECUTE ON FUNCTION api.check_voter_status(uuid, text), api.submit_remote_verification(uuid, text, text, text, text) TO pemira_voter_api;
GRANT EXECUTE ON FUNCTION api.verify_student_in_class(uuid, uuid, text, uuid), api.review_remote_verification(uuid, uuid, text, text, text), api.get_class_students(uuid, uuid, uuid) TO pemira_staff_api;

-- ---------------------------------------------------------------------
-- C. FUNGSI PETUGAS TAMBAHAN
-- ---------------------------------------------------------------------

-- Pencarian pemilih untuk BAWASRA/KPUM (status saja, tanpa pilihan). Maks 500 baris.
CREATE OR REPLACE FUNCTION api.search_voters(p_actor uuid, p_election_id uuid, p_q text DEFAULT NULL, p_limit int DEFAULT 200)
RETURNS TABLE (nim text, full_name text, prodi text, class_name text, eligibility_status text,
               participation_status text, participation_recorded_at timestamptz, voted_channel text, ink_marked boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = core, identity, api, public, pg_temp AS $$
DECLARE v_q text := nullif(trim(coalesce(p_q, '')), '');
BEGIN
  IF NOT (core.has_permission(p_actor, 'bawasra.voter_status.view') OR core.has_permission(p_actor, 'kpum.dpt.import')) THEN
    RETURN;   -- tidak berwenang: hasil kosong
  END IF;
  RETURN QUERY
    SELECT v.nim, v.full_name, v.prodi, v.class_name, v.eligibility_status, v.participation_status,
           v.participation_recorded_at, v.voted_channel, v.ink_marked
      FROM api.v_voter_status v
     WHERE v.election_id = p_election_id
       AND (v_q IS NULL OR v.nim LIKE v_q || '%' OR v.full_name ILIKE '%' || v_q || '%')
     ORDER BY v.participation_recorded_at DESC NULLS LAST, v.nim
     LIMIT least(greatest(coalesce(p_limit, 200), 1), 500);
END $$;

-- Audit log (tanpa metadata); KPUM dan BAWASRA berwenang
CREATE OR REPLACE FUNCTION api.list_audit_logs(p_actor uuid, p_limit int DEFAULT 100)
RETURNS TABLE (id bigint, created_at timestamptz, actor text, actor_role text, action text, object_type text, outcome text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = core, public, pg_temp AS $$
BEGIN
  IF NOT (core.has_permission(p_actor, 'bawasra.audit.view') OR core.has_permission(p_actor, 'kpum.election.manage')
          OR core.has_permission(p_actor, 'kpum.dpt.import')) THEN
    RETURN;
  END IF;
  RETURN QUERY
    SELECT a.id, a.created_at,
           coalesce(u.full_name, a.actor_label, 'SISTEM'),
           coalesce((SELECT r.role_name FROM core.user_roles ur JOIN core.roles r ON r.id = ur.role_id
                      WHERE ur.user_id = a.actor_user_id ORDER BY r.role_name LIMIT 1), 'SISTEM'),
           a.action, a.object_type, a.outcome
      FROM core.audit_logs a LEFT JOIN core.users u ON u.id = a.actor_user_id
     ORDER BY a.id DESC
     LIMIT least(greatest(coalesce(p_limit, 100), 1), 500);
END $$;

CREATE OR REPLACE FUNCTION api.list_anomalies(p_actor uuid, p_election_id uuid)
RETURNS TABLE (id uuid, anomaly_type text, detected_at timestamptz, priority text, status text,
               details text, source_label text, affected_count int, findings_note text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = core, public, pg_temp AS $$
BEGIN
  IF NOT core.has_permission(p_actor, 'bawasra.turnout.view') THEN RETURN; END IF;
  RETURN QUERY
    SELECT r.id, r.anomaly_type, r.detected_at, r.priority, r.status, r.details, r.source_label,
           r.affected_count, r.findings_note
      FROM core.anomaly_reports r WHERE r.election_id = p_election_id
     ORDER BY r.detected_at DESC;
END $$;

-- Catat temuan BAWASRA pada anomali (mengubah status menjadi DITINDAKLANJUTI)
CREATE OR REPLACE FUNCTION api.record_anomaly_finding(p_actor uuid, p_anomaly_id uuid, p_note text)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = core, public, pg_temp AS $$
BEGIN
  IF NOT core.has_permission(p_actor, 'bawasra.complaint.manage') THEN RETURN 'FORBIDDEN'; END IF;
  IF p_note IS NULL OR length(trim(p_note)) < 5 THEN RETURN 'NOTE_REQUIRED'; END IF;
  UPDATE core.anomaly_reports SET findings_note = trim(p_note), status = 'DITINDAKLANJUTI', handled_by = p_actor
   WHERE id = p_anomaly_id;
  IF NOT FOUND THEN RETURN 'NOT_FOUND'; END IF;
  PERFORM core.write_audit(p_actor, NULL, 'TEMUAN_DICATAT', 'anomaly_report', p_anomaly_id::text);
  RETURN 'OK';
END $$;

-- Terbitkan pengumuman (KPUM)
CREATE OR REPLACE FUNCTION api.create_announcement(
  p_actor uuid, p_election_id uuid, p_title text, p_category text, p_summary text, p_content text, p_important boolean DEFAULT false
) RETURNS TABLE (status_code text, announcement_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = core, public, pg_temp AS $$
DECLARE v_id uuid;
BEGIN
  IF NOT core.has_permission(p_actor, 'kpum.announcement.manage') THEN status_code := 'FORBIDDEN'; RETURN NEXT; RETURN; END IF;
  IF p_category NOT IN ('TAHAPAN','PEMBERITAHUAN','REGULASI','SOSIALISASI','HASIL')
     OR p_title IS NULL OR length(trim(p_title)) = 0 OR p_content IS NULL OR length(trim(p_content)) = 0 THEN
    status_code := 'INVALID'; RETURN NEXT; RETURN;
  END IF;
  INSERT INTO core.announcements(election_id, title, category, summary, content, status, is_important, published_at, published_by)
  VALUES (p_election_id, trim(p_title), p_category, nullif(trim(coalesce(p_summary, '')), ''), trim(p_content),
          'DIPUBLIKASIKAN', coalesce(p_important, false), now(), p_actor)
  RETURNING id INTO v_id;
  PERFORM core.write_audit(p_actor, NULL, 'PENGUMUMAN_DITERBITKAN', 'announcement', v_id::text);
  status_code := 'OK'; announcement_id := v_id; RETURN NEXT;
END $$;

-- Staging impor DPT (jembatan menuju validate_dpt_import -> commit_dpt_import).
-- p_rows: array JSON [{nim, full_name, study_program_code, semester, class_name, student_status}]
CREATE OR REPLACE FUNCTION api.stage_dpt_import(p_actor uuid, p_election_id uuid, p_filename text, p_rows jsonb)
RETURNS TABLE (status_code text, batch_id uuid, total_rows int)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = core, identity, public, pg_temp AS $$
DECLARE v_id uuid; v_n int;
BEGIN
  IF NOT core.has_permission(p_actor, 'kpum.dpt.import') THEN status_code := 'FORBIDDEN'; RETURN NEXT; RETURN; END IF;
  IF p_rows IS NULL OR jsonb_typeof(p_rows) <> 'array' OR jsonb_array_length(p_rows) = 0 THEN
    status_code := 'EMPTY'; RETURN NEXT; RETURN;
  END IF;
  IF jsonb_array_length(p_rows) > 30000 THEN status_code := 'TOO_LARGE'; RETURN NEXT; RETURN; END IF;
  IF NOT EXISTS (SELECT 1 FROM core.elections WHERE id = p_election_id) THEN status_code := 'NOT_FOUND'; RETURN NEXT; RETURN; END IF;

  INSERT INTO identity.dpt_import_batches(election_id, filename, checksum_sha256, uploaded_by)
  VALUES (p_election_id, left(coalesce(nullif(trim(p_filename), ''), 'import.json'), 200),
          encode(digest(p_rows::text, 'sha256'), 'hex'), p_actor)
  RETURNING id INTO v_id;

  INSERT INTO identity.dpt_import_rows(batch_id, row_no, nim, full_name, study_program_code, semester, class_name, student_status)
  SELECT v_id, t.ord::int, nullif(trim(t.r->>'nim'), ''), t.r->>'full_name', t.r->>'study_program_code',
         CASE WHEN (t.r->>'semester') ~ '^[0-9]{1,2}$' THEN (t.r->>'semester')::int END,
         nullif(trim(t.r->>'class_name'), ''), upper(nullif(trim(t.r->>'student_status'), ''))
    FROM jsonb_array_elements(p_rows) WITH ORDINALITY AS t(r, ord);
  GET DIAGNOSTICS v_n = ROW_COUNT;

  PERFORM core.write_audit(p_actor, NULL, 'DPT_DI_STAGING', 'dpt_import_batch', v_id::text, 'SUCCESS', jsonb_build_object('rows', v_n));
  status_code := 'OK'; batch_id := v_id; total_rows := v_n; RETURN NEXT;
END $$;

-- Ringkasan batch impor DPT + contoh baris yang ditolak (untuk ditinjau sebelum commit)
CREATE OR REPLACE FUNCTION api.dpt_import_summary(p_actor uuid, p_batch_id uuid)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = core, identity, public, pg_temp AS $$
DECLARE v_b identity.dpt_import_batches%ROWTYPE;
BEGIN
  IF NOT core.has_permission(p_actor, 'kpum.dpt.import') THEN RETURN jsonb_build_object('status_code', 'FORBIDDEN'); END IF;
  SELECT * INTO v_b FROM identity.dpt_import_batches WHERE id = p_batch_id;
  IF NOT FOUND THEN RETURN jsonb_build_object('status_code', 'NOT_FOUND'); END IF;
  RETURN jsonb_build_object(
    'status_code', 'OK', 'batch_status', v_b.status, 'total', v_b.total_rows, 'valid', v_b.valid_rows, 'rejected', v_b.rejected_rows,
    'rejected_sample', coalesce((SELECT jsonb_agg(jsonb_build_object('row', r.row_no, 'nim', r.nim, 'error', r.error_message) ORDER BY r.row_no)
                                  FROM (SELECT * FROM identity.dpt_import_rows WHERE batch_id = p_batch_id AND validation_status = 'REJECTED'
                                         ORDER BY row_no LIMIT 20) r), '[]'::jsonb));
END $$;

REVOKE ALL ON FUNCTION api.search_voters(uuid, uuid, text, int),
                       api.list_audit_logs(uuid, int),
                       api.list_anomalies(uuid, uuid),
                       api.record_anomaly_finding(uuid, uuid, text),
                       api.create_announcement(uuid, uuid, text, text, text, text, boolean),
                       api.stage_dpt_import(uuid, uuid, text, jsonb),
                       api.dpt_import_summary(uuid, uuid) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION
  api.search_voters(uuid, uuid, text, int),
  api.list_audit_logs(uuid, int),
  api.list_anomalies(uuid, uuid),
  api.record_anomaly_finding(uuid, uuid, text),
  api.create_announcement(uuid, uuid, text, text, text, text, boolean),
  api.stage_dpt_import(uuid, uuid, text, jsonb),
  api.dpt_import_summary(uuid, uuid)
TO pemira_staff_api;
