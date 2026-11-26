import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import fs from 'fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = fileURLToPath(new URL('../', import.meta.url));
const db = new PGlite({ extensions: { pgcrypto } });
let pass = 0, fail = 0;
const ok = (c, msg) => { if (c) { pass++; console.log('  ✔', msg); } else { fail++; console.log('  ✘ FAIL:', msg); } };
const q = async (sql, params) => (await db.query(sql, params)).rows;
const one = async (sql, params) => (await q(sql, params))[0];
const throws = async (sql, re, msg) => { try { await db.exec(sql); ok(false, msg + ' (tidak error!)'); } catch (e) { ok(!re || re.test(e.message), msg + '  → ' + e.message.slice(0, 80)); } };

await db.exec('CREATE EXTENSION IF NOT EXISTS pgcrypto');
for (const f of ['01_schema.sql','02_functions.sql','03_seed_reference.sql','04_seed_demo_students.sql','05_seed_dummy_dpt_8000.sql','07_perbaikan_verifikasi.sql','08_perbaikan_dan_demo.sql','09_hasil_per_jurusan.sql','10_perbaikan_pra_launch.sql']) {
  const t0 = Date.now();
await db.exec(fs.readFileSync(path.join(dir, f), 'utf8'));
console.log('loaded', f, (Date.now()-t0)+'ms');
}
const EL = (await one(`SELECT id FROM core.elections`)).id;
const uid = async (u) => (await one(`SELECT id FROM core.users WHERE username=$1`, [u])).id;
const KPUM = await uid('kpum'), OPR = await uid('kpum_opr'), BAW = await uid('bawasra'), ADM = await uid('admin');
const login = (nim, dev='dev1', ip='ip1', code=null) => one(`SELECT * FROM api.login_nim($1,$2,$3,$4,$5)`, [EL, nim, dev, ip, code]);
const cast = (tok, t) => one(`SELECT * FROM api.cast_vote($1,$2)`, [tok, t]);
const T1 = (await one(`SELECT id FROM core.candidate_tickets WHERE ticket_number=1`)).id;
const T2 = (await one(`SELECT id FROM core.candidate_tickets WHERE ticket_number=2`)).id;

console.log('\n[1] Data awal');
ok((await one(`SELECT count(*)::int n FROM identity.students`)).n === 8000, 'DPT 8000 mahasiswa (7 demo + dummy)');
ok((await one(`SELECT count(*)::int n FROM core.candidate_tickets WHERE status='PUBLISHED'`)).n === 3, '3 paslon terpublikasi');
const cols = await q(`SELECT column_name FROM information_schema.columns WHERE table_schema='identity' AND table_name='students'`);
ok(!cols.some(c => /birth|lahir|phone|email/.test(c.column_name)), 'students TIDAK menyimpan tanggal lahir/kontak');

console.log('\n[2] Login NIM saja');
let r = await login('2305092001');
ok(r.status_code === 'OK' && r.session_token?.length === 64, 'NIM Budi → OK + token sesi');
ok(r.masked_nim === '230509••••' && r.student_name.startsWith('Budi') && r.class_label === 'TRPL-5A', 'profil minimum: nama, NIM tersamarkan, kelas');
const budiTok = r.session_token;
ok((await login('2305092001','devX','ipX')).status_code === 'SESSION_ACTIVE', 'perangkat lain memakai NIM yang sedang memilih → SESSION_ACTIVE (anti-iseng)');
const r2 = await login('2305092001','dev1','ip1');
ok(r2.status_code === 'OK' && r2.session_token !== budiTok, 'perangkat yang sama boleh lanjut (sesi lama dicabut)');
ok((await cast(budiTok, T1)).status_code === 'SESSION_INVALID', 'token sesi lama tidak berlaku lagi');
const budiTok2 = r2.session_token;
ok((await login('2305092045')).status_code === 'ALREADY_VOTED', 'NIM Siti (sudah memilih) → ALREADY_VOTED, terkunci');
ok((await login('2405032014')).status_code === 'NOT_ELIGIBLE', 'status data "Perlu Perbaikan" → NOT_ELIGIBLE');
ok((await login('1234567890')).status_code === 'NOT_FOUND', 'NIM tidak ada → NOT_FOUND');
ok((await login('12ab')).status_code === 'INVALID_FORMAT', 'format salah → INVALID_FORMAT');

console.log('\n[3] Kirim suara atomik & NIM terkunci otomatis');
ok((await cast('bukan-token', T1)).status_code === 'SESSION_INVALID', 'token palsu ditolak');
ok((await cast(budiTok2, '00000000-0000-0000-0000-000000000000')).status_code === 'INVALID_CANDIDATE', 'paslon fiktif ditolak (sesi tetap aktif)');
const before = (await one(`SELECT count(*)::int n FROM ballotbox.ballots`)).n;
const v = await cast(budiTok2, T2);
ok(v.status_code === 'OK' && /^PMR-[0-9A-F]{4}-[0-9A-F]{4}$/.test(v.receipt_code), 'suara terkirim, tanda terima ' + v.receipt_code);
ok((await one(`SELECT count(*)::int n FROM ballotbox.ballots`)).n === before + 1, 'tepat 1 ballot bertambah');
ok((await cast(budiTok2, T1)).status_code === 'ALREADY_VOTED', 'kirim kedua dengan token sama → ALREADY_VOTED');
ok((await one(`SELECT count(*)::int n FROM ballotbox.ballots`)).n === before + 1, 'tetap 1 ballot (tidak ada suara ganda)');
ok((await login('2305092001','dev9','ip9')).status_code === 'ALREADY_VOTED', 'login ulang NIM Budi dari mana pun → ALREADY_VOTED (terkunci otomatis)');
ok((await one(`SELECT api.verify_receipt($1,$2) AS ok`, [EL, v.receipt_code])).ok === true, 'verify_receipt benar');
ok((await one(`SELECT api.verify_receipt($1,'PMR-0000-0000') AS ok`, [EL])).ok === false, 'verify_receipt kode asal → false');

console.log('\n[4] Kerahasiaan suara');
const fks = await q(`SELECT conrelid::regclass::text AS src, confrelid::regclass::text AS dst FROM pg_constraint WHERE contype='f' AND connamespace='ballotbox'::regnamespace`);
ok(fks.every(f => !/identity\./.test(f.dst)), 'tidak ada foreign key ballotbox → identity (' + fks.map(f=>f.src+'→'+f.dst).join(', ') + ')');
const bcols = await q(`SELECT table_name||'.'||column_name c FROM information_schema.columns WHERE table_schema='ballotbox'`);
ok(!bcols.some(c => /student|nim|eligib|session|user/.test(c.c.replace('anonymous_tokens','').replace('tally_runs.started_by','').replace('tally_runs.certified_by',''))), 'tidak ada kolom identitas di ballotbox (selain petugas rekap)');
const dump = JSON.stringify(await q(`SELECT to_jsonb(t) FROM identity.voter_eligibility t`)) + JSON.stringify(await q(`SELECT to_jsonb(t) FROM identity.voter_sessions t`)) + JSON.stringify(await q(`SELECT to_jsonb(t) FROM core.audit_logs t`));
ok(!dump.includes(v.receipt_code), 'kode tanda terima TIDAK tersimpan di tabel identitas/sesi/audit');
ok(!/ticket|candidate/i.test(JSON.stringify(await q(`SELECT metadata_redacted FROM core.audit_logs`))), 'audit log tidak memuat pilihan kandidat');
const b = await one(`SELECT cast_at FROM ballotbox.ballots ORDER BY cast_at DESC LIMIT 1`);
ok(new Date(b.cast_at).getUTCMinutes() === 0 && new Date(b.cast_at).getUTCSeconds() === 0, 'cast_at dibulatkan ke jam (cegah korelasi waktu)');
await db.exec('SET ROLE pemira_voter_api');
await throws(`SELECT * FROM ballotbox.ballots`, /permission denied/, 'peran voter-API tidak bisa membaca ballots');
await throws(`SELECT * FROM identity.students`, /permission denied/, 'peran voter-API tidak bisa membaca students');
await throws(`SELECT * FROM api.v_turnout`, /permission denied/, 'peran voter-API tidak bisa membaca statistik');
await throws(`SELECT * FROM api.mark_ink('${BAW}','${EL}','2305092045')`, /permission denied/, 'peran voter-API tidak bisa memanggil fungsi petugas');
ok((await q(`SELECT * FROM api.v_candidates_public`)).length === 3, 'voter-API boleh melihat daftar paslon');
await db.exec('RESET ROLE');
await db.exec('SET ROLE pemira_public_api');
ok((await one(`SELECT total_dpt::int t, voted::int v FROM api.v_turnout`)).v === 3, 'dashboard publik: agregat partisipasi (3 sudah memilih)');
await throws(`SELECT * FROM ballotbox.ballots`, /permission denied/, 'peran publik tidak bisa membaca ballots');
await throws(`SELECT * FROM api.v_voter_status`, /permission denied/, 'peran publik tidak bisa melihat status per-NIM');
ok((await q(`SELECT * FROM api.v_public_results`)).length === 0, 'tidak ada perolehan suara sementara selama pemungutan');
await db.exec('RESET ROLE');

console.log('\n[5] Kekebalan data (immutable)');
await throws(`UPDATE ballotbox.ballots SET candidate_ticket_id='${T1}'`, /append-only/, 'ballot tidak bisa diubah');
await throws(`DELETE FROM ballotbox.ballots`, /append-only/, 'ballot tidak bisa dihapus');
await throws(`TRUNCATE ballotbox.ballots`, /append-only/, 'ballot tidak bisa di-TRUNCATE');
await throws(`UPDATE core.audit_logs SET action='x'`, /append-only/, 'audit log tidak bisa diubah');
await throws(`DELETE FROM core.audit_logs`, /append-only/, 'audit log tidak bisa dihapus');
await throws(`UPDATE identity.voter_eligibility SET eligibility_status='ELIGIBLE', participation_status='NOT_VOTED', participation_recorded_at=NULL WHERE participation_status='VOTED'`, /tidak dapat diubah/, 'NIM yang sudah VOTED tidak bisa dibuka lagi walau lewat SQL langsung');
await throws(`UPDATE identity.voter_eligibility SET eligibility_status='SUSPENDED' WHERE participation_status='NOT_VOTED' AND id=(SELECT id FROM identity.voter_eligibility WHERE participation_status='NOT_VOTED' LIMIT 1)`, /prosedur resmi/, 'status hak pilih tidak bisa diubah sembarangan lewat SQL langsung');
await throws(`UPDATE core.elections SET status='DRAFT'`, /tidak boleh mundur/, 'status Pemira tidak boleh mundur');

console.log('\n[6] BAWASRA: cek status, tinta, lepas sesi');
let lk = await one(`SELECT * FROM api.bawasra_lookup($1,$2,'2305092045')`, [BAW, EL]);
ok(lk.status_code === 'OK' && lk.has_voted === true && lk.ink_marked === false, 'lookup Siti: sudah memilih, belum bertinta');
ok((await one(`SELECT api.mark_ink($1,$2,'2305011099') r`, [BAW, EL])).r === 'NOT_VOTED', 'tinta untuk yang BELUM memilih ditolak (NOT_VOTED)');
ok((await one(`SELECT api.mark_ink($1,$2,'2305092045') r`, [BAW, EL])).r === 'OK', 'tinta Siti dicatat');
ok((await one(`SELECT api.mark_ink($1,$2,'2305092045') r`, [BAW, EL])).r === 'ALREADY_MARKED', 'tinta ganda ditolak');
ok((await one(`SELECT api.mark_ink($1,$2,'2305092001') r`, [KPUM, EL])).r === 'FORBIDDEN', 'KPUM tidak punya izin mencatat tinta');
ok((await one(`SELECT api.bawasra_lookup($1,$2,'2305092045') r`, [ADM, EL])).r.includes('FORBIDDEN'), 'admin teknis tidak boleh melihat status pemilih');
ok((await q(`SELECT 1 FROM api.v_ink_pending`)).length >= 2, 'daftar "sudah memilih tapi belum bertinta" tersedia (Budi, Melisa)');
const rz = await login('2205081012','devR','ipR');
ok(rz.status_code === 'OK', 'Rizky login');
ok((await login('2205081012','devOther','ipO')).status_code === 'SESSION_ACTIVE', 'Rizky diblokir dari perangkat lain');
ok((await one(`SELECT api.release_voter_session($1,$2,'2205081012','HP mati saat memilih') r`, [BAW, EL])).r === 'OK', 'BAWASRA melepas sesi macet');
ok((await login('2205081012','devOther','ipO')).status_code === 'OK', 'Rizky bisa login lagi setelah dilepas');
ok((await one(`SELECT api.release_voter_session($1,$2,'2205081012','x') r`, [BAW, EL])).r === 'REASON_REQUIRED', 'melepas sesi wajib beralasan');

console.log('\n[7] Rate limit (anti tebak NIM)');
let last; for (let i = 0; i < 60; i++) last = await login('9999999' + String(i).padStart(3,'0'), 'devZ', 'ipZ');
ok(last.status_code === 'NOT_FOUND', '60 percobaan gagal masih dijawab NOT_FOUND');
ok((await login('2305092001', 'devZ', 'ipZ')).status_code === 'RATE_LIMITED', 'percobaan ke-61 dari IP/perangkat sama → RATE_LIMITED');
ok((await login('2305011099', 'devOK', 'ipOK')).status_code === 'OK', 'perangkat lain tidak terpengaruh');

console.log('\n[8] Mode kode sesi kelas (opsional, untuk kelas daring)');
await db.exec(`UPDATE core.elections SET require_session_code = true`);
const cls = (await one(`SELECT id FROM core.classes WHERE class_name='TM-5A'`)).id;
const clsOther = (await one(`SELECT id FROM core.classes WHERE class_name='AKP-5B'`)).id;
ok((await login('2405021088','dS1','iS1')).status_code === 'SESSION_CODE_INVALID', 'tanpa kode sesi → ditolak');
const ss = await one(`SELECT * FROM api.start_supervision_session($1,$2,$3,'DARING','Zoom kelas TM-5A')`, [BAW, EL, cls]);
ok(ss.status_code === 'OK' && /^[A-Z2-9]{6}$/.test(ss.session_code), 'BAWASRA membuka sesi kelas, kode ' + ss.session_code);
ok((await one(`SELECT status_code FROM api.start_supervision_session($1,$2,$3,'LURING',NULL)`, [KPUM, EL, cls])).status_code === 'FORBIDDEN', 'KPUM tidak boleh membuka sesi pengawasan');
ok((await login('2305011099','devOK','ipOK', ss.session_code)).status_code === 'OK', 'NIM kelas TM-5A + kode sesi → OK');
ok((await login('2405021088','dS3','iS3', ss.session_code)).status_code === 'WRONG_CLASS', 'NIM kelas lain memakai kode kelas ini → WRONG_CLASS');
const tmTok = (await login('2305011099','devOK','ipOK', ss.session_code)).session_token;
const vv = await cast(tmTok, T1);
ok(vv.status_code === 'OK', 'suara dari sesi daring tercatat');
ok((await one(`SELECT voted_channel FROM identity.voter_eligibility e JOIN identity.students s ON s.id=e.student_id WHERE s.nim='2305011099'`)).voted_channel === 'DARING', 'kanal DARING tercatat di sisi identitas');
ok((await one(`SELECT api.mark_ink($1,$2,'2305011099',$3) r`, [BAW, EL, ss.supervision_session_id])).r === 'NOT_APPLICABLE_DARING', 'kelas daring tidak diberi tinta');
await db.exec(`UPDATE core.elections SET require_session_code = false`);

console.log('\n[9] Statistik & privasi kelompok kecil');
await db.exec(`UPDATE core.elections SET min_group_size_public = 100000 WHERE id='${EL}'`);
const pr = await q(`SELECT prodi, total::int, voted FROM api.v_turnout_by_prodi WHERE prodi='D4 Rekayasa Perangkat Lunak'`);
ok(pr.length === 1 && pr[0].voted === null, 'kelompok < 10 → jumlah sudah memilih disembunyikan');
await db.exec(`UPDATE core.elections SET min_group_size_public = 10 WHERE id='${EL}'`);
const pr2 = await q(`SELECT voted FROM api.v_turnout_by_prodi WHERE prodi='D4 Rekayasa Perangkat Lunak'`);
ok(pr2[0].voted !== null, 'kelompok besar (>= ambang) → angka ditampilkan');
ok((await q(`SELECT * FROM api.v_turnout_hourly`)).length >= 1, 'tren per jam tersedia (dari sisi identitas)');

console.log('\n[10] Login petugas');
ok((await one(`SELECT * FROM api.staff_login('kpum','Kpum#2026')`)).status_code === 'OK', 'kpum login benar');
const bl = await one(`SELECT * FROM api.staff_login('bawasra','Bawasra#2026')`);
ok(bl.status_code === 'OK' && bl.roles.includes('BAWASRA'), 'bawasra login, peran BAWASRA');
ok((await one(`SELECT status_code FROM api.staff_login('kpum','salah')`)).status_code === 'INVALID', 'sandi salah → INVALID');
ok((await one(`SELECT status_code FROM api.staff_login('tidakada','x')`)).status_code === 'INVALID', 'username tidak ada → pesan sama');
for (let i = 0; i < 5; i++) await q(`SELECT * FROM api.staff_login('admin','salah')`);
ok((await one(`SELECT status_code FROM api.staff_login('admin','Admin#2026')`)).status_code === 'LOCKED', '5x salah → akun terkunci sementara');

console.log('\n[11] Impor DPT (Pemira kedua) & perubahan DPT 2-orang');
const E2 = (await one(`INSERT INTO core.elections(name,start_at,end_at,status) VALUES ('Uji Impor', now()+interval '1 day', now()+interval '2 days','DRAFT') RETURNING id`)).id;
const B = (await one(`INSERT INTO identity.dpt_import_batches(election_id, filename, checksum_sha256, uploaded_by) VALUES ($1,'dpt.csv','abc',$2) RETURNING id`, [E2, OPR])).id;
await db.exec(`INSERT INTO identity.dpt_import_rows(batch_id,row_no,nim,full_name,study_program_code,semester,class_name,student_status) VALUES
 ('${B}',1,'2401010001','Baru Satu','TRPL',3,'TRPL-3A','AKTIF'),
 ('${B}',2,'2401010001','Duplikat','TRPL',3,'TRPL-3A','AKTIF'),
 ('${B}',3,'abc','NIM Salah','TRPL',3,'TRPL-3A','AKTIF'),
 ('${B}',4,'2401010004','Prodi Salah','XXX',3,'TRPL-3A','AKTIF'),
 ('${B}',5,'2401010005','Kelas Salah','TRPL',3,'NGAWUR','AKTIF'),
 ('${B}',6,'2401010006','Nonaktif','TRPL',3,'TRPL-3B','NONAKTIF')`);
ok((await one(`SELECT api.validate_dpt_import($1,$2) r`, [KPUM, B])).r === 'FORBIDDEN', 'Ketua KPUM tanpa izin impor → FORBIDDEN (pemisahan tugas)');
ok((await one(`SELECT api.validate_dpt_import($1,$2) r`, [OPR, B])).r === 'OK', 'validasi impor');
const bs = await one(`SELECT total_rows, valid_rows, rejected_rows FROM identity.dpt_import_batches WHERE id=$1`, [B]);
ok(bs.total_rows === 6 && bs.valid_rows === 1 && bs.rejected_rows === 5, 'ringkasan: 6 baris, 1 valid, 5 ditolak (NIM kembar kedua-duanya ditolak) → ' + JSON.stringify(bs));
ok((await one(`SELECT api.commit_dpt_import($1,$2) r`, [OPR, B])).r === 'OK', 'commit DPT');
ok((await one(`SELECT count(*)::int n FROM identity.voter_eligibility WHERE election_id=$1`, [E2])).n === 1, '1 hak pilih terbentuk di Pemira kedua');
ok((await one(`SELECT eligibility_status s FROM identity.voter_eligibility e JOIN identity.students s ON s.id=e.student_id WHERE s.nim='2401010006' AND e.election_id=$1`, [E2])).s === 'INELIGIBLE', 'mahasiswa nonaktif → INELIGIBLE');
ok((await one(`SELECT api.freeze_dpt($1,$2) r`, [KPUM, EL])).r.startsWith('ALREADY'), 'DPT Pemira utama sudah beku');
const cr = await one(`SELECT * FROM api.request_dpt_change($1,$2,'2305011099','SUSPENDED','Surat SK sanksi akademik')`, [OPR, EL]);
ok(cr.status_code === 'ALREADY_VOTED', 'perubahan untuk yang sudah memilih ditolak');
const cr2 = await one(`SELECT * FROM api.request_dpt_change($1,$2,'2405021088','SUSPENDED','Surat SK sanksi akademik')`, [OPR, EL]);
ok(cr2.status_code === 'OK', 'pengajuan perubahan DPT');
ok((await one(`SELECT api.approve_dpt_change($1,$2) r`, [OPR, cr2.request_id])).r === 'FORBIDDEN', 'operator tak punya izin menyetujui');
ok((await one(`SELECT api.approve_dpt_change($1,$2) r`, [KPUM, cr2.request_id])).r === 'OK', 'Ketua KPUM menyetujui');
ok((await login('2405021088','dq','iq')).status_code === 'NOT_ELIGIBLE', 'NIM yang ditangguhkan tidak bisa login');

console.log('\n[12] Alur Verifikasi Mahasiswa & Pengajuan Susulan (KPUM)');
// Buat 1 mahasiswa uji baru dengan status UNVERIFIED
const dummyClassId = (await one(`SELECT id FROM core.classes WHERE class_name='TRPL-5A'`)).id;
const dummyProdiId = (await one(`SELECT id FROM core.study_programs WHERE code='TRPL'`)).id;
const newStu = await one(`INSERT INTO identity.students(nim, full_name, study_program_id, class_id, student_status)
VALUES ('2305092999', 'Mahasiswa Uji Verifikasi', $1, $2, 'AKTIF') RETURNING id`, [dummyProdiId, dummyClassId]);
await db.exec(`INSERT INTO identity.voter_eligibility(election_id, student_id, eligibility_status, verification_status)
VALUES ('${EL}', '${newStu.id}', 'ELIGIBLE', 'UNVERIFIED')`);

const cvs = await one(`SELECT * FROM api.check_voter_status($1, '2305092999')`, [EL]);
ok(cvs.status_code === 'UNVERIFIED' && cvs.student_name === 'Mahasiswa Uji Verifikasi', 'check_voter_status unverified → UNVERIFIED');
const waitLog = await login('2305092999');
ok(waitLog.status_code === 'WAITING_VERIFICATION' && waitLog.session_token === null, 'mahasiswa belum diverifikasi → WAITING_VERIFICATION');

// Pengajuan verifikasi susulan (magang)
ok((await one(`SELECT api.submit_remote_verification($1, '2305092999', 'MAGANG', 'Magang di Industri Batam') r`, [EL])).r === 'OK', 'mahasiswa mengajukan verifikasi susulan (MAGANG)');
ok((await one(`SELECT verification_status FROM identity.voter_eligibility WHERE election_id=$1 AND student_id=$2`, [EL, newStu.id])).verification_status === 'REMOTE_PENDING', 'status menjadi REMOTE_PENDING');
const remLog = await login('2305092999');
ok(remLog.status_code === 'REMOTE_SUBMITTED', 'login saat pengajuan diproses → REMOTE_SUBMITTED');

// KPUM meninjau dan menyetujui pengajuan susulan
ok((await one(`SELECT api.review_remote_verification($1, $2, '2305092999', 'APPROVE', 'Video call + KTM, konfirmasi pembimbing magang') r`, [KPUM, EL])).r === 'OK', 'KPUM menyetujui permohonan susulan (dengan dasar verifikasi)');
ok((await one(`SELECT verification_status FROM identity.voter_eligibility WHERE election_id=$1 AND student_id=$2`, [EL, newStu.id])).verification_status === 'VERIFIED', 'status mahasiswa berubah menjadi VERIFIED');

console.log('\n[12b] Perbaikan alur verifikasi (audit tahap lanjutan)');
// 1. mahasiswa yang SUDAH VERIFIED tidak boleh diturunkan lagi oleh pengajuan tanpa login
ok((await one(`SELECT api.submit_remote_verification($1, '2305092999', 'SAKIT', 'coba turunkan status') r`, [EL])).r === 'ALREADY_VERIFIED', 'pengajuan susulan pada pemilih VERIFIED ditolak (ALREADY_VERIFIED)');
ok((await one(`SELECT verification_status FROM identity.voter_eligibility e JOIN identity.students s ON s.id=e.student_id WHERE s.nim='2305092999' AND e.election_id=$1`, [EL])).verification_status === 'VERIFIED', 'status tetap VERIFIED');
// 2. data mahasiswa baru untuk skenario susulan lain
const mk = async (nim, name) => {
  const st = await one(`INSERT INTO identity.students(nim, full_name, study_program_id, class_id, student_status) VALUES ($1,$2,$3,$4,'AKTIF') RETURNING id`, [nim, name, dummyProdiId, dummyClassId]);
  await db.exec(`INSERT INTO identity.voter_eligibility(election_id, student_id, eligibility_status, verification_status) VALUES ('${EL}','${st.id}','ELIGIBLE','UNVERIFIED')`);
  return st.id;
};
await mk('2305092991', 'Uji Susulan A'); await mk('2305092992', 'Uji Susulan B');
const stKelas = await mk('2305092990', 'Uji Jalur Kelas');
await db.exec(`UPDATE identity.voter_eligibility SET verification_status='VERIFIED', verification_method='CLASS_PRESENCE', verified_at=now() WHERE student_id='${stKelas}' AND election_id='${EL}'`);
const sub = (nim, cat, why, url = null) => one(`SELECT api.submit_remote_verification($1,$2,$3,$4,$5) r`, [EL, nim, cat, why, url]).then((x) => x.r);
ok(await sub('2305092991', 'SAKIT', 'ab') === 'REASON_TOO_SHORT', 'alasan < 5 karakter ditolak');
ok(await sub('2305092991', 'LIBURAN', 'jalan-jalan') === 'INVALID_CATEGORY', 'kategori tidak sah ditolak');
ok(await sub('2305092991', 'SAKIT', 'sakit tipes', 'javascript:alert(1)') === 'INVALID_EVIDENCE_URL', 'tautan bukti javascript: ditolak (cegah XSS di panel KPUM)');
ok(await sub('2305092991', 'SAKIT', 'sakit tipes', 'https://contoh.id/surat.pdf') === 'OK', 'pengajuan sah dengan tautan https');
ok(await sub('2305092991', 'SAKIT', 'sakit tipes lagi') === 'ALREADY_PENDING', 'pengajuan ganda saat masih diproses → ALREADY_PENDING');
// 3. alasan/penolakan tidak bocor lewat check_voter_status (tanpa login)
const cv2 = await one(`SELECT * FROM api.check_voter_status($1,'2305092991')`, [EL]);
ok(cv2.status_code === 'REMOTE_SUBMITTED' && cv2.remote_reason_text === null && cv2.remote_reason_category === null, 'check_voter_status tidak membocorkan alasan pengajuan (SAKIT)');
// 4. peninjauan: wajib catatan, hanya REMOTE_PENDING
ok((await one(`SELECT api.review_remote_verification($1,$2,'2305092991','APPROVE') r`, [KPUM, EL])).r === 'NOTE_REQUIRED', 'persetujuan tanpa dasar verifikasi ditolak (NOTE_REQUIRED)');
ok((await one(`SELECT api.review_remote_verification($1,$2,'2305092992','APPROVE','dasar cukup') r`, [KPUM, EL])).r === 'NOT_PENDING', 'meninjau mahasiswa yang tidak mengajukan → NOT_PENDING');
ok((await one(`SELECT api.review_remote_verification($1,$2,'2305092999','REJECT','mencabut verifikasi') r`, [KPUM, EL])).r === 'NOT_PENDING', 'tidak bisa mencabut verifikasi lewat jalur tinjau susulan');
ok((await one(`SELECT api.review_remote_verification($1,$2,'2305092991','APPROVE','dasar cukup') r`, [BAW, EL])).r === 'FORBIDDEN', 'BAWASRA tidak boleh menyetujui');
ok((await one(`SELECT api.review_remote_verification($1,$2,'2305092991','REJECT','bukti tidak jelas') r`, [KPUM, EL])).r === 'OK', 'KPUM menolak dengan alasan');
const rj = await login('2305092991', 'dRej', 'iRej');
ok(rj.status_code === 'REJECTED' && rj.session_token === null, 'login pemilih ditolak → REJECTED (bukan "data diperiksa")');
ok(await sub('2305092991', 'SAKIT', 'melampirkan surat dokter') === 'OK', 'yang ditolak boleh mengajukan ulang (hak pilih tidak hilang)');
ok((await one(`SELECT api.review_remote_verification($1,$2,'2305092991','APPROVE','Video call + KTM + konfirmasi dokter') r`, [KPUM, EL])).r === 'OK', 'pengajuan ulang disetujui');
const meta = await one(`SELECT metadata_redacted m FROM core.audit_logs WHERE action='SETUJUI_VERIFIKASI_SUSULAN' ORDER BY id DESC LIMIT 1`);
ok(/Video call/.test(JSON.stringify(meta.m)), 'dasar pemeriksaan identitas tercatat di audit log');

// 5. kode sesi wajib: jalur susulan dikecualikan, jalur kelas tetap wajib
await db.exec(`UPDATE core.elections SET require_session_code = true`);
const remoteLogin = await login('2305092991', 'dRem', 'iRem');
ok(remoteLogin.status_code === 'OK', 'pemilih jalur susulan yang disetujui bisa masuk TANPA kode sesi kelas');
ok((await login('2305092990', 'dCls', 'iCls')).status_code === 'SESSION_CODE_INVALID', 'pemilih jalur kelas tetap wajib kode sesi');
ok((await login('2305092992', 'dUn', 'iUn')).status_code === 'WAITING_VERIFICATION', 'belum diverifikasi → melihat status menunggu (bukan error kode sesi)');
await db.exec(`UPDATE core.elections SET require_session_code = false`);

// 6. suara jalur susulan dicatat DARING, tidak muncul sebagai "belum bertinta"
const rv = await cast(remoteLogin.session_token, T1);
ok(rv.status_code === 'OK', 'pemilih jalur susulan dapat memberikan suara');
ok((await one(`SELECT voted_channel c FROM identity.voter_eligibility e JOIN identity.students s ON s.id=e.student_id WHERE s.nim='2305092991' AND e.election_id=$1`, [EL])).c === 'DARING', 'kanal suara jalur susulan = DARING');
ok((await q(`SELECT 1 FROM api.v_ink_pending WHERE nim='2305092991'`)).length === 0, 'tidak masuk daftar belum bertinta');
ok(await sub('2305092991', 'SAKIT', 'sudah memilih') === 'ALREADY_VOTED', 'pengajuan setelah memilih ditolak');

// 7. verifikasi di kelas memeriksa sesi
const sOpen = await one(`SELECT * FROM api.start_class_session($1,$2,$3,'LURING')`, [KPUM, EL, dummyClassId]);
const otherCls = (await one(`SELECT id FROM core.classes WHERE class_name='TM-5A'`)).id;
const sOther = await one(`SELECT * FROM api.start_class_session($1,$2,$3,'LURING')`, [KPUM, EL, otherCls]);
ok((await one(`SELECT api.verify_student_in_class($1,$2,'2305092992',$3) r`, [KPUM, EL, sOther.session_id])).r === 'WRONG_CLASS', 'verifikasi memakai sesi kelas lain → WRONG_CLASS');
await db.exec(`SELECT api.close_class_session('${KPUM}','${sOther.session_id}')`);
ok((await one(`SELECT api.verify_student_in_class($1,$2,'2305011099',$3) r`, [KPUM, EL, sOther.session_id])).r === 'SESSION_CLOSED', 'verifikasi pada sesi yang sudah ditutup → SESSION_CLOSED');
ok((await one(`SELECT api.verify_student_in_class($1,$2,'2305092992',$3) r`, [KPUM, EL, sOpen.session_id])).r === 'OK', 'verifikasi di sesi kelas yang benar → OK');
ok((await one(`SELECT api.verify_student_in_class($1,$2,'2305092992',$3) r`, [KPUM, EL, sOpen.session_id])).r === 'ALREADY_VERIFIED', 'verifikasi ulang → ALREADY_VERIFIED (idempoten)');
ok((await one(`SELECT api.verify_student_in_class($1,$2,'2305092992',$3) r`, [BAW, EL, sOpen.session_id])).r === 'FORBIDDEN', 'BAWASRA tidak boleh memverifikasi');
await db.exec(`SELECT api.close_class_session('${KPUM}','${sOpen.session_id}')`);

// 8. hierarki dibatasi per Pemira (E2 punya hak pilih sendiri, tidak boleh menggandakan angka E1)
const tot1 = (await one(`SELECT sum(total_dpt)::int n FROM api.v_departments_summary WHERE election_id=$1`, [EL])).n;
const tot2 = (await one(`SELECT sum(total_dpt)::int n FROM api.v_departments_summary WHERE election_id=$1`, [E2]) ).n;
ok(tot1 === (await one(`SELECT count(*)::int n FROM identity.voter_eligibility WHERE election_id=$1 AND student_id IN (SELECT id FROM identity.students WHERE class_id IS NOT NULL)`, [EL])).n, 'ringkasan jurusan Pemira utama = jumlah hak pilih Pemira itu saja');
ok(tot2 === null || tot2 <= 1, 'ringkasan jurusan Pemira kedua tidak ikut menghitung hak pilih Pemira utama (' + tot2 + ')');

console.log('\n[13] Manajemen Sesi Pemilihan Kelas & Verifikasi di Kelas (KPUM)');
const clsSess = await one(`SELECT * FROM api.start_class_session($1, $2, $3, 'LURING')`, [KPUM, EL, dummyClassId]);
ok(clsSess.status_code === 'OK' && clsSess.session_id, 'KPUM membuka sesi pemilihan kelas TRPL-5A');

// Mahasiswa kedua untuk verifikasi di kelas
const newStu2 = await one(`INSERT INTO identity.students(nim, full_name, study_program_id, class_id, student_status)
VALUES ('2305092998', 'Mahasiswa Hadir di Kelas', $1, $2, 'AKTIF') RETURNING id`, [dummyProdiId, dummyClassId]);
await db.exec(`INSERT INTO identity.voter_eligibility(election_id, student_id, eligibility_status, verification_status)
VALUES ('${EL}', '${newStu2.id}', 'ELIGIBLE', 'UNVERIFIED')`);

ok((await one(`SELECT api.verify_student_in_class($1, $2, '2305092998', $3) r`, [KPUM, EL, clsSess.session_id])).r === 'OK', 'KPUM memverifikasi mahasiswa di kelas');
ok((await one(`SELECT verification_status FROM identity.voter_eligibility WHERE election_id=$1 AND student_id=$2`, [EL, newStu2.id])).verification_status === 'VERIFIED', 'status mahasiswa terverifikasi di kelas');
ok((await one(`SELECT api.close_class_session($1, $2, 'Sesi kelas selesai') r`, [KPUM, clsSess.session_id])).r === 'OK', 'KPUM menutup sesi kelas');

console.log('\n[14] Hirarki 6 Jurusan Resmi Polmed & Pemantauan Kelas');
const depts = await q(`SELECT * FROM api.v_departments_summary WHERE election_id = $1`, [EL]);
ok(depts.length === 6, 'tepat 6 jurusan resmi Polmed tersedia');
const clHier = await one(`SELECT * FROM api.v_class_hierarchy WHERE class_id = $1 AND election_id = $2`, [dummyClassId, EL]);
ok(clHier && clHier.department_name && clHier.prodi_name && clHier.class_name === 'TRPL-5A', 'hirarki kelas memuat jurusan, prodi, dan kelas');
ok(clHier.total_dpt >= 2 && clHier.verified_count >= 2, 'rekap kelas memuat total DPT dan verified count');
const stList = await q(`SELECT * FROM api.get_class_students($1, $2, $3)`, [KPUM, EL, dummyClassId]);
ok(stList.length >= 2, 'daftar mahasiswa kelas tersedia untuk KPUM');
ok(!stList[0].candidate_ticket_id, 'daftar mahasiswa TIDAK memuat pilihan paslon');

console.log('\n[15] Penutupan, rekap, pengesahan');
ok((await one(`SELECT status_code FROM api.run_tally($1,$2)`, [OPR, EL])).status_code === 'ELECTION_NOT_CLOSED', 'rekap ditolak selama pemilihan masih OPEN');
const openTok = (await login('2305092001','dz','iz')); // sudah memilih -> bukan sesi
await db.exec(`UPDATE core.elections SET status='CLOSED' WHERE id='${EL}'`);
ok((await login('2305011099','dc','ic')).status_code === 'CLOSED', 'login setelah ditutup → CLOSED');
await throws(`INSERT INTO ballotbox.ballots(election_id,candidate_ticket_id,anonymous_token_hash,cast_at) VALUES ('${EL}','${T1}', digest('x','sha256'), now())`, /tidak sedang dibuka/, 'insert ballot langsung setelah ditutup ditolak oleh trigger');
const rtt = await one(`SELECT * FROM api.run_tally($1,$2)`, [OPR, EL]);
ok(rtt.status_code === 'OK' && rtt.reconciled === true && rtt.total_ballots === rtt.total_voted, `rekap: ${rtt.total_ballots} ballot = ${rtt.total_voted} hak pilih terpakai, hash ${rtt.result_hash.slice(0,12)}…`);
ok((await one(`SELECT api.certify_results($1,$2,$3) r`, [OPR, EL, rtt.tally_run_id])).r === 'FORBIDDEN', 'operator tidak punya izin mengesahkan');
ok((await one(`SELECT api.certify_results($1,$2,$3) r`, [KPUM, EL, rtt.tally_run_id])).r === 'OK', 'Ketua KPUM (orang berbeda) mengesahkan');
await db.exec('SET ROLE pemira_public_api');
const res = await q(`SELECT ticket_number, votes::int v FROM api.v_public_results ORDER BY ticket_number`);
ok(res.length === 3 && res.reduce((a, x) => a + x.v, 0) === rtt.total_ballots, 'hasil publik muncul setelah disahkan: ' + JSON.stringify(res));
await db.exec('RESET ROLE');

console.log('\n[16] Ruang Hasil Per Jurusan, Token Saksi, & Mitigasi DoS (09)');
// 1. Penerbitan token hanya bisa dilakukan oleh KPUM setelah pengesahan
await throws(`SELECT * FROM api.issue_department_tokens('${OPR}', '${EL}')`, /FORBIDDEN|SELF_ISSUANCE/, 'operator rekap tidak boleh menerbitkan token saksi');
await throws(`SELECT * FROM api.issue_department_tokens('${BAW}', '${EL}')`, /FORBIDDEN/, 'BAWASRA tidak boleh menerbitkan token saksi');

// KPUM menerbitkan token untuk semua jurusan
const issuedTokens = await q(`SELECT * FROM api.issue_department_tokens($1, $2)`, [KPUM, EL]);
ok(issuedTokens.length === 6, 'tepat 6 token jurusan diterbitkan untuk 6 jurusan');
const tkiToken = issuedTokens.find(t => t.department_code === 'TKI');
const sipilToken = issuedTokens.find(t => t.department_code === 'SIPIL');
ok(tkiToken && tkiToken.token && tkiToken.token.length === 12, 'token TKI terbit sepanjang 12 karakter');

// 2. Daftar token di panel KPUM tidak membocorkan plaintext
const tokenList = await q(`SELECT * FROM api.list_department_tokens($1, $2)`, [KPUM, EL]);
ok(tokenList.length === 6, 'panel KPUM melihat daftar 6 token');
ok(!tokenList[0].token, 'panel KPUM TIDAK memuat token plaintext (zero-knowledge di database)');

// 3. Akses publik / saksi dengan token valid
await db.exec('SET ROLE pemira_public_api');
const rawTok = tkiToken.token;
const openRes1 = await q(`SELECT * FROM api.open_department_results('TKI', $1, 'ip-witness-1')`, [rawTok]);
ok(openRes1.length === 3, 'saksi TKI berhasil membuka ruang hasil (3 baris paslon)');
ok(openRes1[0].status_code === 'OK' && typeof openRes1[0].ticket_number === 'number', 'status OK dan ticket_number adalah integer (Bug 2 teratasi)');
ok(openRes1[0].ba_number.includes('TKI') && openRes1[0].result_hash, 'BA number dan result hash tersedia');

// 4. Fleksibilitas format token (Bug 3 teratasi)
const hyphenTok = `${rawTok.slice(0, 4)}-${rawTok.slice(4, 8)}-${rawTok.slice(8, 12)}`;
const openResHyphen = await q(`SELECT * FROM api.open_department_results('TKI', $1, 'ip-witness-1')`, [hyphenTok]);
ok(openResHyphen[0].status_code === 'OK', 'token dengan format hyphen (XXXX-XXXX-XXXX) diterima');

const prefixedTok = `TKI-${hyphenTok}`;
const openResPrefixed = await q(`SELECT * FROM api.open_department_results('TKI', $1, 'ip-witness-1')`, [prefixedTok]);
ok(openResPrefixed[0].status_code === 'OK', 'token dengan awalan jurusan (TKI-XXXX-XXXX-XXXX) diterima');

const messyTok = `  tki - ${rawTok.toLowerCase()}  `;
const openResMessy = await q(`SELECT * FROM api.open_department_results('TKI', $1, 'ip-witness-1')`, [messyTok]);
ok(openResMessy[0].status_code === 'OK', 'token huruf kecil dengan spasi diterima');

// 5. Pencegahan IDOR: token jurusan TKI tidak bisa membuka jurusan SIPIL
const idorRes = await q(`SELECT * FROM api.open_department_results('SIPIL', $1, 'ip-witness-1')`, [rawTok]);
ok(idorRes[0].status_code === 'INVALID', 'IDOR dicegah: token TKI ditolak untuk jurusan SIPIL');

// 6. Mitigasi DoS: Lockout hanya berlaku per (IP, Jurusan) (Bug 4 teratasi)
// Attacker mencoba 5 kali salah di TKI
for (let i = 0; i < 4; i++) {
  const failRes = await one(`SELECT status_code FROM api.open_department_results('TKI', 'SALAH1234567', 'ip-attacker')`);
  ok(failRes.status_code === 'INVALID', `percobaan penyerang ke-${i+1} ditolak (INVALID)`);
}
const lockRes = await one(`SELECT status_code FROM api.open_department_results('TKI', 'SALAH1234567', 'ip-attacker')`);
ok(lockRes.status_code === 'LOCKED', 'percobaan ke-5 penyerang mengunci IP penyerang (LOCKED)');

// Saksi sah di IP lain TETAP BISA masuk (tidak terkena DoS!)
const legRes = await one(`SELECT status_code FROM api.open_department_results('TKI', $1, 'ip-witness-2')`, [rawTok]);
ok(legRes.status_code === 'OK', 'saksi sah di IP berbeda tetap bisa mengakses walau penyerang terkunci (anti-DoS terbukti)');

// Reset lockout setelah waktu berlalu
await db.exec('RESET ROLE');
await db.exec(`UPDATE core.department_access_attempts SET locked_until = now() - interval '1 second' WHERE ip_hash = 'ip-attacker'`);
await db.exec('SET ROLE pemira_public_api');

// Percobaan 1 kali salah setelah masa kunci selesai TIDAK langsung mengunci lagi
const afterExpiryRes = await one(`SELECT status_code FROM api.open_department_results('TKI', 'SALAHBARULAGI', 'ip-attacker')`);
ok(afterExpiryRes.status_code === 'INVALID', 'setelah lockout kedaluwarsa, 1 salah tidak langsung terkunci (reset berjalan)');
await db.exec('RESET ROLE');

// 7. Penerbitan ulang token satu jurusan (reissue)
const reissued = await one(`SELECT * FROM api.reissue_department_token($1, $2, $3)`, [KPUM, EL, tkiToken.department_id]);
ok(reissued.token && reissued.token !== rawTok, 'token baru berhasil diterbitkan');
await db.exec('SET ROLE pemira_public_api');
ok((await one(`SELECT status_code FROM api.open_department_results('TKI', $1, 'ip-witness-1')`, [rawTok])).status_code === 'REVOKED', 'token lama langsung REVOKED');
ok((await one(`SELECT status_code FROM api.open_department_results('TKI', $1, 'ip-witness-1')`, [reissued.token])).status_code === 'OK', 'token baru dapat digunakan');
await db.exec('RESET ROLE');

// 8. Rekonsiliasi & integritas rekap per jurusan (Bug 5)
const deptRecon = await q(`SELECT * FROM ballotbox.tally_department_reconciliation WHERE tally_run_id = $1`, [rtt.tally_run_id]);
ok(deptRecon.length === 6 && deptRecon.every(r => r.reconciled === true), 'semua 6 jurusan terekonsiliasi');
const sumDeptBallots = deptRecon.reduce((a, b) => a + b.total_ballots, 0);
ok(sumDeptBallots === rtt.total_ballots, `jumlah total surat suara jurusan (${sumDeptBallots}) = total suara kampus (${rtt.total_ballots})`);

// 9. Penolakan pengesahan jika ada jurusan yang belum terekonsiliasi
const fakeRun = (await one(`INSERT INTO ballotbox.tally_runs(election_id, started_by, total_ballots, total_voted, reconciled, status)
VALUES ('${EL}', '${OPR}', 10, 10, true, 'COMPLETED') RETURNING id`)).id;
await db.exec(`INSERT INTO ballotbox.tally_department_reconciliation(tally_run_id, department_id, total_ballots, total_voted, reconciled, result_hash, ba_number)
VALUES ('${fakeRun}', '${tkiToken.department_id}', 10, 8, false, 'fakehash', 'BA-TEST')`);
ok((await one(`SELECT api.certify_results($1, $2, $3) r`, [KPUM, EL, fakeRun])).r === 'NOT_RECONCILED', 'pengesahan ditolak jika salah satu jurusan tidak reconciled');

console.log('\n[14] Perbaikan Pra-Launch POLMED 2026');

// 1. Verifikasi kelengkapan master data: 27 program studi di 6 jurusan Polmed
const prodiCount = (await one(`SELECT count(*)::int n FROM core.study_programs`)).n;
ok(prodiCount >= 27, `seluruh program studi Polmed terdaftar (total: ${prodiCount})`);

// 2. Query perubahan DPT tidak error kolom r.status
const dptChanges = await q(`SELECT * FROM api.list_dpt_change_requests($1, $2)`, [KPUM, EL]);
ok(Array.isArray(dptChanges), 'api.list_dpt_change_requests berjalan tanpa error kolom');

// 3. Isolasi Demo: Pemilihan non-demo ditolak keras oleh fungsi demo
const nonDemoEl = (await one(`INSERT INTO core.elections (name, start_at, end_at, status, is_demo)
VALUES ('Pemira Resmi Non-Demo', now(), now() + interval '1 day', 'SCHEDULED', false) RETURNING id`)).id;

await throws(`SELECT api.activate_demo_election('${KPUM}'::uuid, '${nonDemoEl}'::uuid)`, /CANNOT_DEMO_NON_DEMO_ELECTION/, 'activate_demo_election menolak pemilihan non-demo');
await throws(`SELECT api.close_demo_election('${KPUM}'::uuid, '${nonDemoEl}'::uuid)`, /CANNOT_DEMO_NON_DEMO_ELECTION/, 'close_demo_election menolak pemilihan non-demo');
await throws(`SELECT api.reset_demo_election('${KPUM}'::uuid, '${nonDemoEl}'::uuid)`, /CANNOT_DEMO_NON_DEMO_ELECTION/, 'reset_demo_election menolak pemilihan non-demo');

// 4. Staff Lockout: Tiered delay & auto-reset upon expiry
const testUser = await one(`SELECT * FROM api.create_staff_user($1, 'opr_test', 'Operator Pengujian', 'Staff', 'test@polmed.ac.id', 'KPUM_OPERATOR', 'Katasandi#123')`, [KPUM]);
ok(testUser.status_code === 'OK', 'create_staff_user berhasil membuat operator baru');

// 5 kali salah -> terkunci
for (let i = 0; i < 4; i++) {
  const lFail = await one(`SELECT * FROM api.staff_login('opr_test', 'SalahPassword')`);
  ok(lFail.status_code === 'INVALID', `login salah ke-${i+1} ditolak`);
}
const lLock = await one(`SELECT * FROM api.staff_login('opr_test', 'SalahPassword')`);
ok(lLock.status_code === 'LOCKED', 'login salah ke-5 mengunci akun staff (LOCKED)');

// Uji unlock_staff_user
const unlockRes = await one(`SELECT api.unlock_staff_user($1, $2) code`, [KPUM, testUser.user_id]);
ok(unlockRes.code === 'OK', 'unlock_staff_user oleh KPUM berhasil membuka akun');
const lAfterUnlock = await one(`SELECT * FROM api.staff_login('opr_test', 'Katasandi#123')`);
ok(lAfterUnlock.status_code === 'OK', 'staff berhasil login setelah dibuka kuncinya');

// Uji change_staff_password
const chgPass = await one(`SELECT api.change_staff_password($1, 'Katasandi#123', 'PasswordBaru#456') code`, [testUser.user_id]);
ok(chgPass.code === 'OK', 'change_staff_password berhasil memperbarui kata sandi');
const lOldPass = await one(`SELECT * FROM api.staff_login('opr_test', 'Katasandi#123')`);
ok(lOldPass.status_code === 'INVALID', 'kata sandi lama tidak lagi berlaku');
const lNewPass = await one(`SELECT * FROM api.staff_login('opr_test', 'PasswordBaru#456')`);
ok(lNewPass.status_code === 'OK', 'login dengan kata sandi baru berhasil');

// Uji unlock_department_tokens
const deptTok = await one(`SELECT id FROM core.department_access_tokens WHERE department_id = '${tkiToken.department_id}' LIMIT 1`);
// Buat token terkunci
await db.exec(`UPDATE core.department_access_tokens SET locked_until = now() + interval '1 hour', failed_attempts = 5 WHERE id = '${deptTok.id}'`);
const unlockDept = await one(`SELECT api.unlock_department_tokens($1, $2) code`, [KPUM, deptTok.id]);
ok(unlockDept.code === 'OK', 'unlock_department_tokens oleh KPUM berhasil mereset lockout token');
const deptAfterUnlock = await one(`SELECT failed_attempts, locked_until FROM core.department_access_tokens WHERE id = '${deptTok.id}'`);
ok(deptAfterUnlock.failed_attempts === 0 && deptAfterUnlock.locked_until === null, 'failed_attempts direset ke 0 dan locked_until null');

console.log('\n[15] Jaga-jaga: tidak ada pemilih ber-sesi ACTIVE ganda');
ok((await one(`SELECT count(*)::int n FROM (SELECT eligibility_id FROM identity.voter_sessions WHERE status='ACTIVE' GROUP BY 1 HAVING count(*)>1) x`)).n === 0, 'maks 1 sesi aktif per NIM');

console.log(`\nHASIL: ${pass} lulus, ${fail} gagal`);
process.exit(fail ? 1 : 0);
