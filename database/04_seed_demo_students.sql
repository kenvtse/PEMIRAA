-- =====================================================================
-- MAHASISWA DEMO (dari MOCK_STUDENTS). Tanpa tanggal lahir & kontak.
-- Siti & Melisa dibuat SUDAH MEMILIH (NIM terkunci) sebagai contoh.
-- =====================================================================
BEGIN;
INSERT INTO identity.students(nim, full_name, study_program_id, class_id, student_status)
SELECT v.nim, v.nm, sp.id, c.id, 'AKTIF' FROM (VALUES
  ('2305092001','Budi Pratama Hasibuan','TRPL','TRPL-5A'),
  ('2305092045','Siti Nurhaliza Tarigan','TRPL','TRPL-5B'),
  ('2205081012','Rizky Ananda Tambunan','TK','TK-5C'),
  ('2405021088','Kevin Jonathan Sinaga','TRKE','TRKE-3A'),
  ('2305072033','Melisa Putri Ginting','AKP','AKP-5B'),
  ('2305011099','Ahmad Fauzi Siregar','TM','TM-5A'),
  ('2405032014','Dewi Sartika Simanjuntak','ABT','ABT-3C')
) AS v(nim,nm,code,cn)
JOIN core.study_programs sp ON sp.code = v.code
JOIN core.classes c ON c.study_program_id = sp.id AND c.class_name = v.cn;

-- Hak pilih & status verifikasi awal (demo seed: terverifikasi agar uji coba dapat langsung memilih; di produksi diisi dari impor DPT dengan status UNVERIFIED)
INSERT INTO identity.voter_eligibility(
  election_id, student_id, eligibility_status, verification_status, verification_method, verified_at
)
SELECT e.id, s.id,
       CASE WHEN s.nim IN ('2405032014') THEN 'PENDING_REVIEW' ELSE 'ELIGIBLE' END,
       CASE WHEN s.nim IN ('2405032014') THEN 'UNVERIFIED' ELSE 'VERIFIED' END,
       CASE WHEN s.nim IN ('2405032014') THEN NULL ELSE 'CLASS_PRESENCE' END,
       CASE WHEN s.nim IN ('2405032014') THEN NULL ELSE now() END
  FROM core.elections e, identity.students s;

-- Yang sudah memilih pada mock: lewat prosedur resmi (kunci NIM + ballot anonim, tanpa tautan)
DO $$
DECLARE r record; t uuid;
BEGIN
  PERFORM set_config('pemira.allow_eligibility_change','on', true);
  FOR r IN SELECT e.id FROM identity.voter_eligibility e JOIN identity.students s ON s.id = e.student_id
            WHERE s.nim IN ('2305092045','2305072033') LOOP
    UPDATE identity.voter_eligibility SET eligibility_status='VOTED', participation_status='VOTED',
           participation_recorded_at = now() - interval '2 hours', voted_channel='LURING' WHERE id = r.id;
    SELECT id INTO t FROM core.candidate_tickets ORDER BY random() LIMIT 1;
    INSERT INTO ballotbox.anonymous_tokens(election_id, token_hash, issued_at, expires_at, redeemed_at, status)
    SELECT election_id, digest(gen_random_bytes(16),'sha256'), date_trunc('hour', now()), now()+interval '1 day', date_trunc('hour', now()), 'REDEEMED'
      FROM identity.voter_eligibility WHERE id = r.id;
    INSERT INTO ballotbox.ballots(election_id, candidate_ticket_id, anonymous_token_hash, cast_at)
    SELECT election_id, t, digest(gen_random_bytes(16),'sha256'), date_trunc('hour', now()-interval '2 hours')
      FROM identity.voter_eligibility WHERE id = r.id;
  END LOOP;
  PERFORM set_config('pemira.allow_eligibility_change','off', true);
END $$;
COMMIT;
