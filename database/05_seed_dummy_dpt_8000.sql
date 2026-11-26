-- =====================================================================
-- OPSIONAL — DPT DUMMY ±8.000 mahasiswa untuk uji beban / uji dashboard.
-- JANGAN dipakai di produksi. NIM dummy berawalan 9 (mis. 9000000001).
-- Jalankan setelah 03 dan 04.
-- =====================================================================
BEGIN;

INSERT INTO core.classes(study_program_id, class_name, semester, academic_year)
SELECT sp.id, sp.code || '-' || sem || l, sem, '2026/2027'
  FROM core.study_programs sp
  CROSS JOIN unnest(ARRAY[1,3,5]) AS sem
  CROSS JOIN unnest(ARRAY['A','B','C']) AS l
ON CONFLICT (study_program_id, class_name, academic_year) DO NOTHING;

WITH target AS (SELECT 8000 - (SELECT count(*) FROM identity.students) AS n),
cls AS (SELECT c.id, c.study_program_id, row_number() OVER (ORDER BY c.id) - 1 AS rn, count(*) OVER () AS cnt
          FROM core.classes c WHERE c.class_name ~ '-[135][ABC]$')
INSERT INTO identity.students(nim, full_name, study_program_id, class_id, student_status)
SELECT (9000000000 + g)::text, 'Mahasiswa Uji ' || lpad(g::text, 4, '0'), c.study_program_id, c.id, 'AKTIF'
  FROM target t, generate_series(1, greatest(t.n, 0)) g
  JOIN cls c ON c.rn = g % c.cnt;

INSERT INTO identity.voter_eligibility(election_id, student_id, eligibility_status, verified_at)
SELECT e.id, s.id, 'ELIGIBLE', now()
  FROM core.elections e, identity.students s
 WHERE NOT EXISTS (SELECT 1 FROM identity.voter_eligibility v WHERE v.election_id = e.id AND v.student_id = s.id);

COMMIT;
