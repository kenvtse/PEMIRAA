-- =====================================================================
-- DATA AWAL (SEED) — dihasilkan dari src/data/mockData.ts
-- UNTUK DEMO/UJI SAJA. Pada produksi: prodi, kelas, dan DPT HARUS berasal dari
-- data akademik resmi (SIAKAD) lewat impor DPT, dan kata sandi petugas diganti.
-- Jalankan setelah 01_schema.sql dan 02_functions.sql.
-- =====================================================================
BEGIN;

-- Izin & peran (RBAC) -------------------------------------------------
INSERT INTO core.permissions(permission_key, description) VALUES
 ('kpum.election.manage','Mengatur Pemira, jadwal, status'),
 ('kpum.dpt.import','Impor & validasi DPT'),
 ('kpum.dpt.freeze','Membekukan DPT'),
 ('kpum.dpt.change','Mengajukan perubahan DPT setelah beku'),
 ('kpum.dpt.approve','Menyetujui perubahan DPT (orang berbeda)'),
 ('kpum.candidate.manage','Mengelola paslon'),
 ('kpum.announcement.manage','Mengelola pengumuman'),
 ('kpum.tally.run','Menjalankan rekapitulasi'),
 ('kpum.results.certify','Mengesahkan hasil (bukan orang yang menjalankan rekap)'),
 ('kpum.student.verify','Memverifikasi identitas mahasiswa di kelas atau permohonan susulan'),
 ('kpum.session.manage','Membuka dan menutup sesi pemilihan kelas'),
 ('bawasra.turnout.view','Melihat partisipasi agregat'),
 ('bawasra.voter_status.view','Melihat status sudah/belum memilih (tanpa pilihan)'),
 ('bawasra.session.manage','Membuka/menutup sesi pengawasan kelas'),
 ('bawasra.session.release','Melepas sesi pemilih yang macet'),
 ('bawasra.ink.mark','Mencatat tinta jari'),
 ('bawasra.complaint.manage','Mengelola pengaduan'),
 ('bawasra.audit.view','Melihat audit log'),
 ('admin.users.manage','Mengelola akun petugas'),
 ('admin.ops.manage','Operasional teknis (backup, monitoring)');

INSERT INTO core.roles(role_name, description) VALUES
 ('KPUM_KETUA','Ketua KPUM'),
 ('KPUM_OPERATOR','Operator DPT/Verifikasi KPUM'),
 ('BAWASRA','Pengawas Pemira'),
 ('ADMIN_TEKNIS','Admin teknis — TIDAK punya akses data pemilih/ballot');

INSERT INTO core.role_permissions(role_id, permission_id)
SELECT r.id, p.id FROM core.roles r JOIN core.permissions p ON
 (r.role_name='KPUM_KETUA' AND p.permission_key IN ('kpum.election.manage','kpum.dpt.freeze','kpum.dpt.approve','kpum.candidate.manage','kpum.announcement.manage','kpum.results.certify','bawasra.turnout.view','kpum.student.verify','kpum.session.manage'))
 OR (r.role_name='KPUM_OPERATOR' AND p.permission_key IN ('kpum.dpt.import','kpum.dpt.change','kpum.candidate.manage','kpum.announcement.manage','kpum.tally.run','bawasra.turnout.view','kpum.student.verify','kpum.session.manage'))
 OR (r.role_name='BAWASRA' AND p.permission_key IN ('bawasra.turnout.view','bawasra.voter_status.view','bawasra.session.manage','bawasra.session.release','bawasra.ink.mark','bawasra.complaint.manage','bawasra.audit.view'))
 OR (r.role_name='ADMIN_TEKNIS' AND p.permission_key IN ('admin.users.manage','admin.ops.manage'));

-- Akun petugas DEMO (kata sandi dari README; WAJIB diganti di produksi) ----
INSERT INTO core.users(username, full_name, title, email, password_hash, mfa_enabled) VALUES
 ('kpum','Chairul Umam, S.Tr.','Ketua KPUM Polmed',NULL, crypt('Kpum#2026', gen_salt('bf', 10)), false),
 ('kpum_opr','Operator KPUM 01','Operator DPT & Verifikasi','opr01.pemira@polmed.ac.id', crypt('Operator#2026', gen_salt('bf', 10)), false),
 ('bawasra','Ahmad Ridwan, S.T.','Komisioner BAWASRA',NULL, crypt('Bawasra#2026', gen_salt('bf', 10)), false),
 ('admin','Admin Teknis','Admin Teknis Pemira',NULL, crypt('Admin#2026', gen_salt('bf', 10)), false);
INSERT INTO core.user_roles(user_id, role_id)
SELECT u.id, r.id FROM core.users u JOIN core.roles r ON
 (u.username='kpum' AND r.role_name='KPUM_KETUA') OR (u.username='kpum_opr' AND r.role_name='KPUM_OPERATOR')
 OR (u.username='bawasra' AND r.role_name='BAWASRA') OR (u.username='admin' AND r.role_name='ADMIN_TEKNIS');

-- Jurusan & prodi (kode prodi = contoh; samakan dengan SIAKAD) ---------
INSERT INTO core.departments(name) VALUES ('Teknik Komputer & Informatika'),('Teknik Sipil'),('Akuntansi'),('Administrasi Niaga'),('Teknik Mesin'),('Teknik Elektro');
INSERT INTO core.study_programs(department_id, code, name, level)
SELECT d.id, v.code, v.name, v.level FROM (VALUES
  ('TRPL','D4 Rekayasa Perangkat Lunak','D4','Teknik Komputer & Informatika'),
  ('TK','D3 Teknik Komputer','D3','Teknik Komputer & Informatika'),
  ('MRKG','D4 Manajemen Rekayasa Konstruksi Gedung','D4','Teknik Sipil'),
  ('PJJ','D4 Teknik Perancangan Jalan & Jembatan','D4','Teknik Sipil'),
  ('AKP','D4 Akuntansi Keuangan Publik','D4','Akuntansi'),
  ('PK','D3 Perbankan & Keuangan','D3','Akuntansi'),
  ('ABT','D4 Administrasi Bisnis Terapan','D4','Administrasi Niaga'),
  ('MPI','D4 Manajemen Pemasaran Internasional','D4','Administrasi Niaga'),
  ('TM','D3 Teknik Mesin','D3','Teknik Mesin'),
  ('TRKE','D4 Teknik Rekayasa Konversi Energi','D4','Teknik Mesin'),
  ('TL','D3 Teknik Listrik','D3','Teknik Elektro'),
  ('TE','D3 Teknik Elektronika','D3','Teknik Elektro'),
  ('TT','D3 Teknik Telekomunikasi','D3','Teknik Elektro')
) AS v(code,name,level,dept) JOIN core.departments d ON d.name = v.dept;

-- Kelas (dari data demo) ----------------------------------------------
INSERT INTO core.classes(study_program_id, class_name, semester, academic_year)
SELECT sp.id, v.cn, v.sem, '2026/2027' FROM (VALUES
  ('TRPL','TRPL-5A',5),
  ('TRPL','TRPL-5B',5),
  ('TK','TK-5C',5),
  ('TRKE','TRKE-3A',3),
  ('AKP','AKP-5B',5),
  ('TM','TM-5A',5),
  ('ABT','ABT-3C',3)
) AS v(code,cn,sem) JOIN core.study_programs sp ON sp.code = v.code;

-- Pemira (DEMO: jendela dibuat relatif terhadap waktu instal agar uji suara bisa jalan)
INSERT INTO core.elections(name, election_type, start_at, end_at, status, rules_version, dpt_frozen_at, created_by)
SELECT 'PEMIRA POLMED 2026 — Pemilihan Presma & Wapresma', 'PRESMA_WAPRESMA',
       date_trunc('day', now()), date_trunc('day', now()) + interval '3 days', 'OPEN', 'v1-demo', now(),
       (SELECT id FROM core.users WHERE username='kpum');
-- Mode produksi disarankan: UPDATE core.elections SET require_session_code = true;  (lihat README)

-- Tahapan (dari MOCK_SCHEDULES)
INSERT INTO core.election_phases(election_id, sort_order, phase_name, start_at, end_at, description)
SELECT e.id, v.ord, v.name, v.s::timestamptz, v.e::timestamptz, v.d FROM core.elections e, (VALUES
  (1,'Pemutakhiran & Uji Publik DPT','2026-10-01 08:00:00+07','2026-10-12 17:00:00+07','Pencocokan data akademik mahasiswa dengan pangkalan data SIAKAD Polmed dan pembukaan posko tanggapan mahasiswa.'),
  (2,'Pendaftaran & Verifikasi Berkas Paslon','2026-10-14 09:00:00+07','2026-10-20 16:00:00+07','Penyerahan syarat dukungan KTP/KTM, surat bebas sanksi akademik, dan berkas pencalonan resmi pasangan kandidat.'),
  (3,'Kampanye Terbuka & Debat Kandidat','2026-10-24 08:30:00+07','2026-11-02 18:00:00+07','Penyampaian visi-misi akbar di Gedung Serbaguna Polmed dan siaran langsung kanal YouTube resmi Pemira.'),
  (4,'Masa Tenang & Pembersihan Atribut','2026-11-03 00:01:00+07','2026-11-05 23:59:00+07','Sterilisasi ruang kampus dari propaganda kampanye dan pengujian kelaikan sistem e-voting bersama BAWASRA.'),
  (5,'Pemungutan Suara Elektronik (E-Voting)','2026-11-06 08:00:00+07','2026-11-07 16:00:00+07','Pemberian hak suara secara daring mandiri melalui portal resmi PEMIRA POLMED 2026 dengan verifikasi ganda.'),
  (6,'Rekapitulasi Suara & Sidang Pleno KPUM','2026-11-07 17:00:00+07','2026-11-08 12:00:00+07','Pembukaan kotak suara digital enkripsi oleh KPUM disaksikan saksi pasangan calon dan penandatanganan Berita Acara.')
) AS v(ord,name,s,e,d);

-- Paslon (dari MOCK_CANDIDATES) -------------------------------------
INSERT INTO core.candidate_tickets(election_id, ticket_number, tagline, photo_path, vision_summary, vision, mission_summary, mission, status, registered_at, verified_at)
SELECT e.id, 1, 'Sinergi Harmonis Menuju Polmed Unggul & Berkarakter', '/images/paslon_01_pair_1793937823634.jpg', 'Mewujudkan BEM Politeknik Negeri Medan sebagai lokomotif pergerakan yang inklusif, kolaboratif, dan progresif dalam mencetak insan vokasi berintegritas tinggi.', 'Mewujudkan BEM Politeknik Negeri Medan sebagai lokomotif pergerakan mahasiswa yang inklusif, adaptif, kolaboratif, dan progresif untuk mencetak insan vokasi berdaya saing global serta berintegritas tinggi di era transformasi industri.', ARRAY['Digitalisasi layanan advokasi hak & aspirasi mahasiswa Polmed yang cepat tanggap.','Penguatan inkubasi riset vokasi aplikatif dan kewirausahaan berbasis industri kreatif.','Optimalisasi tata kelola ormawa transparan, akuntabel, dan bebas gratifikasi.']::text[], ARRAY['Membangun sistem kanal advokasi digital 24/7 terintegrasi untuk pendampingan beasiswa, UKT berkeadilan, dan fasilitas kampus.','Mengembangkan pusat talenta vokasi (Polmed Innovation Hub) guna menghubungkan karya mahasiswa dengan dunia usaha dan dunia industri (DUDI).','Meningkatkan transparansi pendanaan ormawa dan keterbukaan informasi publik berbasis dashboard akuntabilitas publik.','Menyediakan program penguatan soft skill, kepekaan sosial kemasyarakatan, serta kelestarian lingkungan kampus hijau.']::text[], 'PUBLISHED', '2026-10-15', now() FROM core.elections e;
INSERT INTO core.candidates(ticket_id, candidate_role, full_name, prodi_text, semester, profile_text) VALUES
 ((SELECT t.id FROM core.candidate_tickets t WHERE t.ticket_number=1),'KETUA','Muhammad Farhan Siregar','D4 Rekayasa Perangkat Lunak',7,'Ketua Himpunan Mahasiswa Jurusan Teknik Informatika 2025, Penerima Penghargaan Mahasiswa Berprestasi Bidang Kepemimpinan Tingkat Politeknik.'),
 ((SELECT t.id FROM core.candidate_tickets t WHERE t.ticket_number=1),'WAKIL','Annisa Putri Ramadhani','D4 Akuntansi Keuangan Publik',5,'Kepala Divisi Advokasi Kesejahteraan Mahasiswa 2025, Aktif dalam advokasi UKT berkeadilan dan pengembangan wirausaha mahasiswa.');
INSERT INTO core.candidate_programs(ticket_id, sort_order, title, description) VALUES
 ((SELECT t.id FROM core.candidate_tickets t WHERE t.ticket_number=1),1,'Polmed EduCare & Sapa Mahasiswa','Layanan terpadu pendampingan bantuan dana darurat akademik, beasiswa alumni, dan mediasi birokrasi kampus.'),
 ((SELECT t.id FROM core.candidate_tickets t WHERE t.ticket_number=1),2,'Vocation Next Hub & Bursa Karir Mandiri','Akselerator sertifikasi kompetensi gratis dan jejaring magang eksklusif kemitraan BUMN dan industri multinasional.'),
 ((SELECT t.id FROM core.candidate_tickets t WHERE t.ticket_number=1),3,'Ruang Suara Transparan','Laporan pertanggungjawaban BEM secara triwulanan terbuka yang dapat diakses publik oleh seluruh civitas akademika.');
INSERT INTO core.candidate_org_history(candidate_id, role_name, org_name, year_label)
SELECT k.id, v.r, v.o, v.y FROM core.candidates k, (VALUES
  ('Ketua Umum','HMJ Teknik Komputer & Informatika','2024–2025'),
  ('Sekretaris Departemen Advokasi','BEM Polmed','2023–2024'),
  ('Koordinator Delegasi','Pekan Ilmiah Politeknik Nasional','2024')
) AS v(r,o,y) WHERE k.ticket_id = (SELECT t.id FROM core.candidate_tickets t WHERE t.ticket_number=1) AND k.candidate_role='KETUA';
INSERT INTO core.candidate_tickets(election_id, ticket_number, tagline, photo_path, vision_summary, vision, mission_summary, mission, status, registered_at, verified_at)
SELECT e.id, 2, 'Berakar pada Integritas, Bertumbuh dalam Prestasi, Berdampak bagi Kampus', '/images/paslon_02_pair_1793937824191.jpg', 'Menjadikan BEM Polmed wadah aspiratif yang humanis, tangkas berinovasi, dan terdepan dalam mengangkat reputasi prestasi mahasiswa di gelanggang nasional.', 'Menjadikan BEM Politeknik Negeri Medan sebagai rumah perjuangan mahasiswa yang humanis, tangkas berinovasi, serta berdaya ledak prestasi tinggi dalam membangun kedaulatan sains, teknologi terapan, dan pemberdayaan civitas akademika.', ARRAY['Peningkatan ekosistem riset terapan dan inovasi teknologi mahasiswa.','Pelayanan birokrasi ormawa satu pintu tanpa hambatan.','Pengembangan kesejahteraan dan ruang kreasi seni-budaya kampus.']::text[], ARRAY['Memfasilitasi pendanaan dan laboratorium riset mahasiswa untuk kompetisi internasional dan program kreativitas mahasiswa (PKM).','Mewujudkan birokrasi kemahasiswaan digital terpadu (Polmed Satu Pintu) untuk perizinan kegiatan ormawa tanpa antre.','Membangun solidaritas antar-jurusan melalui festival karya vokasi, kompetisi olahraga tahunan, dan expo kewirausahaan.','Memperjuangkan perbaikan fasilitas bengkel praktek dan keselamatan kerja (K3) di seluruh laboratorium jurusan.']::text[], 'PUBLISHED', '2026-10-16', now() FROM core.elections e;
INSERT INTO core.candidates(ticket_id, candidate_role, full_name, prodi_text, semester, profile_text) VALUES
 ((SELECT t.id FROM core.candidate_tickets t WHERE t.ticket_number=2),'KETUA','Zaskia Maharani Lubis','D4 Administrasi Bisnis Terapan',7,'Duta Budaya Kampus Polmed 2024, Koordinator Forum Mahasiswa Penggerak Transformasi Digital Politeknik se-Sumatera Utara.'),
 ((SELECT t.id FROM core.candidate_tickets t WHERE t.ticket_number=2),'WAKIL','Rendy Aditya Pratama','D4 Teknik Rekayasa Konversi Energi',7,'Ketua Divisi Riset UKM Robotika & Otomasi Industri Polmed, Juara 2 Kontes Robot Terbang Politeknik Indonesia.');
INSERT INTO core.candidate_programs(ticket_id, sort_order, title, description) VALUES
 ((SELECT t.id FROM core.candidate_tickets t WHERE t.ticket_number=2),1,'Polmed Satu Pintu (Paperless Ormawa)','Sistem pengajuan proposal dan LPJ ormawa daring terpadu dengan SLA pengesahan maksimal 3x24 jam.'),
 ((SELECT t.id FROM core.candidate_tickets t WHERE t.ticket_number=2),2,'Dana Hibah Riset & Inovasi Polmed','Alokasi khusus dana pembinaan untuk kelompok mahasiswa perintis teknologi terapan dan prototipe komersil.'),
 ((SELECT t.id FROM core.candidate_tickets t WHERE t.ticket_number=2),3,'Klinik Kesehatan Mental & Konseling Sahabat','Layanan konsultasi psikologis sebaya gratis dan ruang aman bagi mahasiswa menghadapi tekanan akademik.');
INSERT INTO core.candidate_org_history(candidate_id, role_name, org_name, year_label)
SELECT k.id, v.r, v.o, v.y FROM core.candidates k, (VALUES
  ('Ketua Bidang Minat & Bakat','BEM Polmed','2024–2025'),
  ('Ketua UKM Kesenian & Musik','Politeknik Negeri Medan','2023–2024'),
  ('Relawan Literasi Vokasi','Komunitas Edukasi Sumut','2022–2024')
) AS v(r,o,y) WHERE k.ticket_id = (SELECT t.id FROM core.candidate_tickets t WHERE t.ticket_number=2) AND k.candidate_role='KETUA';
INSERT INTO core.candidate_tickets(election_id, ticket_number, tagline, photo_path, vision_summary, vision, mission_summary, mission, status, registered_at, verified_at)
SELECT e.id, 3, 'Kawal Integritas, Perjuangkan Keadilan, Wujudkan Solidaritas Vokasi', '/images/paslon_03_pair_1793937824111.jpg', 'Membangun iklim demokrasi kampus yang kritis, mengawal keadilan sosial seluruh mahasiswa, dan memperteguh peran Polmed sebagai pelopor pengabdian masyarakat.', 'Mewujudkan BEM Politeknik Negeri Medan yang berdaulat, berintegritas pantang kompromi, kritis solutif, serta selalu membersamai denyut perjuangan mahasiswa dan masyarakat marjinal.', ARRAY['Garda terdepan pengawalan kebijakan kampus yang pro-mahasiswa.','Aksi sosial dan tanggap bencana rutin berbasis keilmuan teknis.','Pemerataan fasilitas belajar dan praktikum bagi seluruh jurusan.']::text[], ARRAY['Mengawal secara kritis transparansi penetapan golongan UKT dan biaya praktikum.','Membentuk Satgas Tanggap Darurat Bencana dan Bakti Desa Vokasi di daerah 3T Sumatera Utara.','Memperkuat kajian akademis strategis dan advokasi hukum ketenagakerjaan bagi calon lulusan politeknik.','Membangun ruang dialektika pemikiran kritis melalui forum mimbar bebas dan festival debat politeknik.']::text[], 'PUBLISHED', '2026-10-18', now() FROM core.elections e;
INSERT INTO core.candidates(ticket_id, candidate_role, full_name, prodi_text, semester, profile_text) VALUES
 ((SELECT t.id FROM core.candidate_tickets t WHERE t.ticket_number=3),'KETUA','Fajar Nugraha Harahap','D4 Manajemen Rekayasa Konstruksi Gedung',7,'Presidium Sidang Kongres Mahasiswa Polmed 2025, Anggota Aktif Ikatan Mahasiswa Teknik Sipil Indonesia Regional 1 Sumatera.'),
 ((SELECT t.id FROM core.candidate_tickets t WHERE t.ticket_number=3),'WAKIL','Satria Dimas Wicaksono','D3 Teknik Elektronika',5,'Ketua UKM Pramuka Pandega Polmed, Koordinator Satuan Tanggap Bencana & Pengabdian Masyarakat Vokasi.');
INSERT INTO core.candidate_programs(ticket_id, sort_order, title, description) VALUES
 ((SELECT t.id FROM core.candidate_tickets t WHERE t.ticket_number=3),1,'Bakti Desa Vokasi Terpadu','Penerapan instalasi energi terbarukan, renovasi fasilitas desa binaan, dan pelatihan pembukuan UMKM oleh mahasiswa.'),
 ((SELECT t.id FROM core.candidate_tickets t WHERE t.ticket_number=3),2,'Audit Fasilitas Praktik & Lab Mahasiswa','Pemetaan komprehensif kelayakan mesin, komputer, dan peralatan bengkel praktek untuk diajukan ke jajaran direksi.'),
 ((SELECT t.id FROM core.candidate_tickets t WHERE t.ticket_number=3),3,'Advokasi Hukum Magang Kerja Industri','Pendampingan hak upah layak, keselamatan kerja, dan perlindungan hukum bagi seluruh mahasiswa magang Polmed.');
INSERT INTO core.candidate_org_history(candidate_id, role_name, org_name, year_label)
SELECT k.id, v.r, v.o, v.y FROM core.candidates k, (VALUES
  ('Koordinator Advokasi Wilayah','Aliansi BEM Seluruh Indonesia Korwil Sumut','2024–2025'),
  ('Menteri Hukum & Kebijakan Kampus','BEM Polmed','2023–2024'),
  ('Ketua Divisi Pengabdian','Himpunan Mahasiswa Teknik Sipil','2023')
) AS v(r,o,y) WHERE k.ticket_id = (SELECT t.id FROM core.candidate_tickets t WHERE t.ticket_number=3) AND k.candidate_role='KETUA';

-- Pengumuman (ann-02 disesuaikan dengan alur NIM-saja) -------------------
INSERT INTO core.announcements(election_id, title, category, summary, content, status, is_important, published_at)
SELECT e.id, v.t, v.c, v.s, v.k, v.st, v.i, v.p::timestamptz FROM core.elections e, (VALUES
  ('Surat Keputusan KPUM No. 08/SK/KPUM-POLMED/X/2026 Tentang Penetapan Paslon Sah','REGULASI','KPUM Polmed menetapkan 3 pasangan calon Ketua dan Wakil Ketua BEM Polmed periode 2026/2027 yang memenuhi kualifikasi syarat administratif dan uji uji berkas.','Berdasarkan rapat pleno verifikasi dokumen pencalonan tanggal 20 Oktober 2026, Komisi Pemilihan Umum Mahasiswa (KPUM) Politeknik Negeri Medan secara resmi menetapkan 3 (tiga) pasangan calon yang berhak mengikuti rangkaian pemilihan raya mahasiswa tahun 2026...','DIPUBLIKASIKAN',true,'2026-10-21 08:00:00+07'),
  ('Panduan Memilih: Login Cukup dengan NIM','SOSIALISASI','Mahasiswa cukup memasukkan NIM untuk langsung memilih. NIM yang sudah dipakai memilih otomatis terkunci. BAWASRA mengawasi dan memberi tinta jari.','Masukkan NIM Anda pada halaman masuk, lalu pilih pasangan calon dan konfirmasi. Setiap NIM hanya dapat dipakai satu kali: setelah suara terkirim, NIM otomatis terkunci. Petugas BAWASRA akan mendatangi kelas, mengawasi pemilihan, dan memberi tinta pada jari sebagai tanda sudah memilih. Mahasiswa kelas daring memilih dalam pengawasan BAWASRA melalui ruang rapat daring. Bila NIM Anda dinyatakan sudah dipakai padahal Anda belum memilih, segera lapor ke BAWASRA.','DIPUBLIKASIKAN',false,'2026-11-02 08:00:00+07'),
  ('Maklumat BAWASRA Terkait Larangan Politik Uang dan Intimidasi Pemilih','REGULASI','Badan Pengawas Pemira mengeluarkan sanksi tegas diskualifikasi bagi pasangan calon atau tim sukses yang terbukti melakukan gratifikasi atau pemaksaan pilihan.','Kerahasiaan suara pemilih dijamin penuh oleh sistem enkripsi server. Tidak ada pihak manapun, termasuk panitia dan dosen, yang dapat mengetahui isi pilihan mahasiswa. Laporkan segala bentuk kecurangan ke posko pengaduan BAWASRA.','DIPUBLIKASIKAN',true,'2026-11-04 08:00:00+07'),
  ('Jadwal dan Akses Posko Daring Bantuan Koreksi Data DPT','TAHAPAN','Layanan asistensi mahasiswa yang mengalami kendala login, NIM tidak tercatat, atau perbaikan identitas beroperasi mulai pukul 07.30 - 17.00 WIB.','Layanan koreksi data dapat diakses melalui portal bantuan dengan melampirkan foto Kartu Tanda Mahasiswa (KTM) atau KRS aktif semester berjalan.','DIPUBLIKASIKAN',false,'2026-11-05 08:00:00+07')
) AS v(t,c,s,k,st,i,p);

-- Contoh anomali (ANOM-003 tentang format tanggal lahir dibuang: sudah tidak relevan)
INSERT INTO core.anomaly_reports(election_id, anomaly_type, detected_at, priority, status, details, source_label, affected_count, findings_note)
SELECT e.id, v.t, v.d::timestamptz, v.p, v.s, v.k, v.src, v.n, v.f FROM core.elections e, (VALUES
  ('PERCOBAAN_BERULANG','2026-11-06 10:48:00+07','TINGGI','PERLU_PENINJAUAN','Terdeteksi 14 kali percobaan login berturut-turut pada 3 NIM berbeda dari rentang IP subnet lab kampus yang sama dalam durasi 90 detik.','10.12.4.88 (Gedung TI Lt. 2)',3,NULL),
  ('LONJAKAN_AKTIVITAS','2026-11-06 10:15:00+07','SEDANG','DALAM_INVESTIGASI','Lonjakan pengiriman login NIM mencapai 185 permintaan per menit pada pergantian jam perkuliahan Jurusan Akuntansi.','Polmed-WiFi-Gateway-04',185,'Telah dikonfirmasi sebagai jeda pergantian jam kuliah tatap muka dosen, trafik kembali normal.'),
  ('PERUBAHAN_DPT','2026-11-05 16:30:00+07','SEDANG','DITINDAKLANJUTI','Penyesuaian 12 data mahasiswa alih jenjang dari status cuti akademik ke aktif oleh Operator KPUM berdasarkan SK Wadir I.','Admin Console (ID: OPR-KPUM-02)',12,'Surat Keputusan Wadir I No. 441/PL5/AK/2026 telah diverifikasi sah oleh BAWASRA.')
) AS v(t,d,p,s,k,src,n,f);

COMMIT;
