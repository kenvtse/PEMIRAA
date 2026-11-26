import crypto from 'node:crypto';

export interface MockStore {
  election: {
    id: string;
    name: string;
    status: 'DRAFT' | 'PUBLISHED' | 'SCHEDULED' | 'OPEN' | 'CLOSED' | 'TALLYING' | 'CERTIFIED' | 'ARCHIVED';
    start_at: Date;
    end_at: Date;
    is_demo: boolean;
  };
  departments: { id: string; code: string; name: string }[];
  studyPrograms: { id: string; deptId: string; code: string; name: string; level: string }[];
  classes: { id: string; prodiId: string; className: string; semester: number }[];
  candidates: {
    ticketId: string;
    ticketNumber: number;
    tagline: string;
    photoPath: string;
    visionSummary: string;
    vision: string;
    missionSummary: string[];
    mission: string[];
    status: 'PUBLISHED' | 'DRAFT';
    registeredAt: string;
    ketuaName: string;
    ketuaProdi: string;
    ketuaSemester: number;
    ketuaBio: string;
    wakilName: string;
    wakilProdi: string;
    wakilSemester: number;
    wakilBio: string;
    programs: { title: string; description: string }[];
    orgHistory: { role: string; org: string; year: string }[];
  }[];
  students: {
    id: string;
    nim: string;
    fullName: string;
    prodiId: string;
    classId: string;
    studentStatus: 'AKTIF' | 'CUTI' | 'NONAKTIF';
    eligibilityStatus: 'ELIGIBLE' | 'INELIGIBLE' | 'PENDING_REVIEW' | 'VOTED';
    verificationStatus: 'UNVERIFIED' | 'VERIFIED' | 'REMOTE_PENDING' | 'REJECTED';
    verificationMethod: string | null;
    verifiedAt: string | null;
    verifiedBy: string | null;
    participationStatus: 'NOT_VOTED' | 'VOTED';
    participationRecordedAt: string | null;
    votedChannel: string | null;
    remoteReasonCategory: string | null;
    remoteReasonText: string | null;
    remoteEvidenceUrl: string | null;
    remoteSubmittedAt: string | null;
    rejectionReason: string | null;
    inkMarked: boolean;
  }[];
  staffUsers: {
    id: string;
    username: string;
    passwordPlain: string;
    fullName: string;
    title: string;
    email: string | null;
    roles: string[];
    status: string;
  }[];
  classSessions: {
    id: string;
    classId: string;
    mode: 'LURING' | 'DARING';
    location: string;
    sessionCode: string;
    openedAt: string;
    closedAt: string | null;
  }[];
  voterSessions: {
    id: string;
    studentId: string;
    token: string;
    expiresAt: Date;
    status: 'ACTIVE' | 'COMPLETED' | 'EXPIRED';
  }[];
  ballots: {
    id: string;
    ticketId: string;
    departmentId?: string;
    tokenHash: string;
    receiptCode: string;
    castAt: string;
  }[];
  departmentTokens: {
    id: string;
    electionId: string;
    departmentId: string;
    tokenHash: string;
    tokenPrefix: string;
    clearToken?: string;
    recipientRole: string;
    issuedBy: string;
    issuedAt: string;
    expiresAt: string;
    status: 'ISSUED' | 'REVOKED' | 'EXPIRED';
    failedAttempts: number;
    lockedUntil: string | null;
    lastUsedAt: string | null;
    revocationReason: string | null;
    revokedBy?: string | null;
    revokedAt?: string | null;
  }[];
  tallyRuns: {
    id: string;
    status: 'RUNNING' | 'COMPLETED' | 'CERTIFIED';
    totalBallots: number;
    totalVoted: number;
    reconciled: boolean;
    resultHash: string;
    startedAt: string;
    certifiedAt: string | null;
    results: { ticketId: string; votes: number }[];
  }[];
  auditLogs: {
    id: string;
    timestamp: string;
    actor: string;
    role: string;
    actionType: string;
    targetType: string;
    targetId: string;
    status: string;
    metadata: any;
  }[];
  anomalies: {
    id: string;
    type: string;
    detectedAt: string;
    priority: string;
    status: string;
    details: string;
    source: string;
    affectedCount: number;
    findingsNote: string | null;
  }[];
  dptChangeRequests: {
    id: string;
    studentId: string;
    oldStatus: string;
    newStatus: string;
    reason: string;
    status: 'PENDING' | 'APPROVED' | 'REJECTED';
    requestedBy: string;
    requestedAt: string;
    decidedBy: string | null;
    decidedAt: string | null;
  }[];
  phases: {
    id: string;
    sortOrder: number;
    phaseName: string;
    startAt: string;
    endAt: string;
    description: string;
  }[];
  announcements: {
    id: string;
    title: string;
    category: string;
    summary: string;
    content: string;
    status: string;
    isImportant: boolean;
    publishedAt: string;
    author: string;
  }[];
}

export function createInitialMockStore(): MockStore {
  const elId = '00000000-0000-0000-0000-000000000001';

  const depts = [
    { id: '10000000-0000-0000-0000-000000000001', code: 'TKI', name: 'Teknik Komputer & Informatika' },
    { id: '10000000-0000-0000-0000-000000000002', code: 'SIPIL', name: 'Teknik Sipil' },
    { id: '10000000-0000-0000-0000-000000000003', code: 'AKT', name: 'Akuntansi' },
    { id: '10000000-0000-0000-0000-000000000004', code: 'AN', name: 'Administrasi Niaga' },
    { id: '10000000-0000-0000-0000-000000000005', code: 'MSN', name: 'Teknik Mesin' },
    { id: '10000000-0000-0000-0000-000000000006', code: 'ELK', name: 'Teknik Elektro' },
  ];

  const prodis = [
    { id: '20000000-0000-0000-0000-000000000001', deptId: depts[0].id, code: 'TRPL', name: 'D4 Rekayasa Perangkat Lunak', level: 'D4' },
    { id: '20000000-0000-0000-0000-000000000002', deptId: depts[0].id, code: 'TK', name: 'D3 Teknik Komputer', level: 'D3' },
    { id: '20000000-0000-0000-0000-000000000003', deptId: depts[1].id, code: 'MRKG', name: 'D4 Manajemen Rekayasa Konstruksi Gedung', level: 'D4' },
    { id: '20000000-0000-0000-0000-000000000004', deptId: depts[2].id, code: 'AKP', name: 'D4 Akuntansi Keuangan Publik', level: 'D4' },
    { id: '20000000-0000-0000-0000-000000000005', deptId: depts[3].id, code: 'ABT', name: 'D4 Administrasi Bisnis Terapan', level: 'D4' },
    { id: '20000000-0000-0000-0000-000000000006', deptId: depts[4].id, code: 'TM', name: 'D3 Teknik Mesin', level: 'D3' },
    { id: '20000000-0000-0000-0000-000000000007', deptId: depts[4].id, code: 'TRKE', name: 'D4 Teknik Rekayasa Konversi Energi', level: 'D4' },
  ];

  const classes = [
    { id: '30000000-0000-0000-0000-000000000001', prodiId: prodis[0].id, className: 'TRPL-5A', semester: 5 },
    { id: '30000000-0000-0000-0000-000000000002', prodiId: prodis[0].id, className: 'TRPL-5B', semester: 5 },
    { id: '30000000-0000-0000-0000-000000000003', prodiId: prodis[1].id, className: 'TK-5C', semester: 5 },
    { id: '30000000-0000-0000-0000-000000000004', prodiId: prodis[6].id, className: 'TRKE-3A', semester: 3 },
    { id: '30000000-0000-0000-0000-000000000005', prodiId: prodis[3].id, className: 'AKP-5B', semester: 5 },
    { id: '30000000-0000-0000-0000-000000000006', prodiId: prodis[5].id, className: 'TM-5A', semester: 5 },
    { id: '30000000-0000-0000-0000-000000000007', prodiId: prodis[4].id, className: 'ABT-3C', semester: 3 },
  ];

  const candidates: MockStore['candidates'] = [
    {
      ticketId: '40000000-0000-0000-0000-000000000001',
      ticketNumber: 1,
      tagline: 'Kolaborasi Nyata, Vokasi Berdaya Saing Global',
      photoPath: '/images/paslon_01_pair_1793937823634.jpg',
      visionSummary: 'Mewujudkan BEM Polmed yang inklusif, progresif, dan menjadi katalisator inovasi sains-terapan bereputasi internasional.',
      vision: 'Menjadikan Badan Eksekutif Mahasiswa Politeknik Negeri Medan sebagai lokomotif pergerakan mahasiswa yang solutif, independen, menjunjung tinggi nilai integritas akademik, serta proaktif dalam menjembatani potensi vokasi menuju panggung kejuaraan global.',
      missionSummary: [
        'Revitalisasi fungsi advokasi mahasiswa yang cepat tanggap dan transparan.',
        'Penguatan sinergi ormawa berbasis digital dan kolaborasi lintas disiplin ilmu.',
        'Inkubasi riset terapan dan fasilitasi kewirausahaan mandiri mahasiswa.',
      ],
      mission: [
        'Membangun kanal terintegrasi Polmed Bersuara untuk mendampingi isu biaya kuliah tunggal (UKT), fasilitas sarana lab, dan perlindungan hukum mahasiswa.',
        'Mengadakan kompetisi teknologi vokasi tahunan berstandar industri dengan menggandeng mitra BUMN dan multinasional.',
        'Mendorong transparansi laporan pertanggungjawaban ormawa dan kemudahan akses dana pembinaan ormawa.',
        'Memperluas jejaring pertukaran pelajar dan magang bersertifikat luar negeri bagi mahasiswa vokasi.',
      ],
      status: 'PUBLISHED',
      registeredAt: '2026-10-15',
      ketuaName: 'Muhammad Fathur Rahman',
      ketuaProdi: 'D4 Rekayasa Perangkat Lunak',
      ketuaSemester: 7,
      ketuaBio: 'Ketua Divisi PSDM Himpunan Mahasiswa TI Polmed 2024, Delegasi Asian Youth Innovation Summit 2025.',
      wakilName: 'Anisa Rahmadani',
      wakilProdi: 'D4 Akuntansi Keuangan Publik',
      wakilSemester: 7,
      wakilBio: 'Koordinator Riset Forum Ilmiah Mahasiswa Vokasi Sumatera Utara, Peraih Medali Perunggu OBA Nasional 2024.',
      programs: [
        { title: 'Kanal Advokasi "Polmed Bersuara"', description: 'Layanan terpadu pendampingan UKT dan asistensi beasiswa berkeadilan berbasis transparansi data.' },
        { title: 'Pusat Inkubasi Vokasi Berdaya', description: 'Pendampingan sertifikasi kompetensi industri internasional dan prototipe karya tugas akhir bernilai jual.' },
        { title: 'Pekan Raya Ormawa Terbuka', description: 'Festival tahunan unjuk prestasi riset, pertunjukan seni budaya, dan bursa kerja khusus diploma.' },
      ],
      orgHistory: [
        { role: 'Ketua Umum', org: 'Himpunan Mahasiswa Komputer & TI Polmed', year: '2024–2025' },
        { role: 'Koordinator Advokasi Kampus', org: 'Aliansi Mahasiswa Vokasi Medan', year: '2023–2024' },
      ],
    },
    {
      ticketId: '40000000-0000-0000-0000-000000000002',
      ticketNumber: 2,
      tagline: 'Berakar pada Integritas, Bertumbuh dalam Prestasi, Berdampak bagi Kampus',
      photoPath: '/images/paslon_02_pair_1793937824191.jpg',
      visionSummary: 'Menjadikan BEM Polmed wadah aspiratif yang humanis, tangkas berinovasi, dan terdepan dalam mengangkat reputasi prestasi mahasiswa di gelanggang nasional.',
      vision: 'Menjadikan BEM Politeknik Negeri Medan sebagai rumah perjuangan mahasiswa yang humanis, tangkas berinovasi, serta berdaya ledak prestasi tinggi dalam membangun kedaulatan sains, teknologi terapan, dan pemberdayaan civitas akademika.',
      missionSummary: [
        'Peningkatan ekosistem riset terapan dan inovasi teknologi mahasiswa.',
        'Pelayanan birokrasi ormawa satu pintu tanpa hambatan.',
        'Pengembangan kesejahteraan dan ruang kreasi seni-budaya kampus.',
      ],
      mission: [
        'Memfasilitasi pendanaan dan laboratorium riset mahasiswa untuk kompetisi internasional dan PKM.',
        'Mewujudkan birokrasi kemahasiswaan digital terpadu (Polmed Satu Pintu) untuk perizinan kegiatan ormawa tanpa antre.',
        'Membangun solidaritas antar-jurusan melalui festival karya vokasi, kompetisi olahraga tahunan, dan expo kewirausahaan.',
        'Memperjuangkan perbaikan fasilitas bengkel praktek dan keselamatan kerja (K3) di seluruh laboratorium jurusan.',
      ],
      status: 'PUBLISHED',
      registeredAt: '2026-10-16',
      ketuaName: 'Zaskia Maharani Lubis',
      ketuaProdi: 'D4 Administrasi Bisnis Terapan',
      ketuaSemester: 7,
      ketuaBio: 'Duta Budaya Kampus Polmed 2024, Koordinator Forum Mahasiswa Penggerak Transformasi Digital Politeknik se-Sumatera Utara.',
      wakilName: 'Rendy Aditya Pratama',
      wakilProdi: 'D4 Teknik Rekayasa Konversi Energi',
      wakilSemester: 7,
      wakilBio: 'Ketua Divisi Riset UKM Robotika & Otomasi Industri Polmed, Juara 2 Kontes Robot Terbang Politeknik Indonesia.',
      programs: [
        { title: 'Polmed Satu Pintu (Paperless Ormawa)', description: 'Sistem pengajuan proposal dan LPJ ormawa daring terpadu dengan SLA pengesahan maksimal 3x24 jam.' },
        { title: 'Dana Hibah Riset & Inovasi Polmed', description: 'Alokasi khusus dana pembinaan untuk kelompok mahasiswa perintis teknologi terapan dan prototipe komersil.' },
        { title: 'Klinik Kesehatan Mental & Konseling Sahabat', description: 'Layanan konsultasi psikologis sebaya gratis dan ruang aman bagi mahasiswa menghadapi tekanan akademik.' },
      ],
      orgHistory: [
        { role: 'Ketua Bidang Minat & Bakat', org: 'BEM Polmed', year: '2024–2025' },
        { role: 'Ketua UKM Kesenian & Musik', org: 'Politeknik Negeri Medan', year: '2023–2024' },
      ],
    },
    {
      ticketId: '40000000-0000-0000-0000-000000000003',
      ticketNumber: 3,
      tagline: 'Kawal Integritas, Perjuangkan Keadilan, Wujudkan Solidaritas Vokasi',
      photoPath: '/images/paslon_03_pair_1793937824111.jpg',
      visionSummary: 'Membangun iklim demokrasi kampus yang kritis, mengawal keadilan sosial seluruh mahasiswa, dan memperteguh peran Polmed sebagai pelopor pengabdian masyarakat.',
      vision: 'Mewujudkan BEM Politeknik Negeri Medan yang berdaulat, berintegritas pantang kompromi, kritis solutif, serta selalu membersamai denyut perjuangan mahasiswa dan masyarakat marjinal.',
      missionSummary: [
        'Garda terdepan pengawalan kebijakan kampus yang pro-mahasiswa.',
        'Aksi sosial dan tanggap bencana rutin berbasis keilmuan teknis.',
        'Pemerataan fasilitas belajar dan praktikum bagi seluruh jurusan.',
      ],
      mission: [
        'Mengawal secara kritis transparansi penetapan golongan UKT dan biaya praktikum.',
        'Membentuk Satgas Tanggap Darurat Bencana dan Bakti Desa Vokasi di daerah 3T Sumatera Utara.',
        'Memperkuat kajian akademis strategis dan advokasi hukum ketenagakerjaan bagi calon lulusan politeknik.',
        'Membangun ruang dialektika pemikiran kritis melalui forum mimbar bebas dan festival debat politeknik.',
      ],
      status: 'PUBLISHED',
      registeredAt: '2026-10-18',
      ketuaName: 'Fajar Nugraha Harahap',
      ketuaProdi: 'D4 Manajemen Rekayasa Konstruksi Gedung',
      ketuaSemester: 7,
      ketuaBio: 'Presidium Sidang Kongres Mahasiswa Polmed 2025, Anggota Aktif Ikatan Mahasiswa Teknik Sipil Indonesia Regional 1 Sumatera.',
      wakilName: 'Satria Dimas Wicaksono',
      wakilProdi: 'D3 Teknik Elektronika',
      wakilSemester: 5,
      wakilBio: 'Ketua UKM Pramuka Pandega Polmed, Koordinator Satuan Tanggap Bencana & Pengabdian Masyarakat Vokasi.',
      programs: [
        { title: 'Bakti Desa Vokasi Terpadu', description: 'Penerapan instalasi energi terbarukan, renovasi fasilitas desa binaan, dan pelatihan pembukuan UMKM oleh mahasiswa.' },
        { title: 'Audit Fasilitas Praktik & Lab Mahasiswa', description: 'Pemetaan komprehensif kelayakan mesin, komputer, dan peralatan bengkel praktek untuk diajukan ke jajaran direksi.' },
        { title: 'Advokasi Hukum Magang Kerja Industri', description: 'Pendampingan hak upah layak, keselamatan kerja, dan perlindungan hukum bagi seluruh mahasiswa magang Polmed.' },
      ],
      orgHistory: [
        { role: 'Koordinator Advokasi Wilayah', org: 'Aliansi BEM Seluruh Indonesia Korwil Sumut', year: '2024–2025' },
        { role: 'Menteri Hukum & Kebijakan Kampus', org: 'BEM Polmed', year: '2023–2024' },
      ],
    },
  ];

  const students: MockStore['students'] = [
    {
      id: '50000000-0000-0000-0000-000000000001',
      nim: '2305092001',
      fullName: 'Budi Pratama Hasibuan',
      prodiId: prodis[0].id,
      classId: classes[0].id,
      studentStatus: 'AKTIF',
      eligibilityStatus: 'ELIGIBLE',
      verificationStatus: 'VERIFIED',
      verificationMethod: 'CLASS_PRESENCE',
      verifiedAt: new Date(Date.now() - 3600_000).toISOString(),
      verifiedBy: 'kpum',
      participationStatus: 'NOT_VOTED',
      participationRecordedAt: null,
      votedChannel: null,
      remoteReasonCategory: null,
      remoteReasonText: null,
      remoteEvidenceUrl: null,
      remoteSubmittedAt: null,
      rejectionReason: null,
      inkMarked: false,
    },
    {
      id: '50000000-0000-0000-0000-000000000002',
      nim: '2305092045',
      fullName: 'Siti Nurhaliza Tarigan',
      prodiId: prodis[0].id,
      classId: classes[1].id,
      studentStatus: 'AKTIF',
      eligibilityStatus: 'VOTED',
      verificationStatus: 'VERIFIED',
      verificationMethod: 'CLASS_PRESENCE',
      verifiedAt: new Date(Date.now() - 7200_000).toISOString(),
      verifiedBy: 'kpum',
      participationStatus: 'VOTED',
      participationRecordedAt: new Date(Date.now() - 3600_000).toISOString(),
      votedChannel: 'LURING',
      remoteReasonCategory: null,
      remoteReasonText: null,
      remoteEvidenceUrl: null,
      remoteSubmittedAt: null,
      rejectionReason: null,
      inkMarked: false,
    },
    {
      id: '50000000-0000-0000-0000-000000000003',
      nim: '2205081012',
      fullName: 'Rizky Ananda Tambunan',
      prodiId: prodis[1].id,
      classId: classes[2].id,
      studentStatus: 'AKTIF',
      eligibilityStatus: 'ELIGIBLE',
      verificationStatus: 'UNVERIFIED',
      verificationMethod: null,
      verifiedAt: null,
      verifiedBy: null,
      participationStatus: 'NOT_VOTED',
      participationRecordedAt: null,
      votedChannel: null,
      remoteReasonCategory: null,
      remoteReasonText: null,
      remoteEvidenceUrl: null,
      remoteSubmittedAt: null,
      rejectionReason: null,
      inkMarked: false,
    },
    {
      id: '50000000-0000-0000-0000-000000000004',
      nim: '2405021088',
      fullName: 'Kevin Jonathan Sinaga',
      prodiId: prodis[6].id,
      classId: classes[3].id,
      studentStatus: 'AKTIF',
      eligibilityStatus: 'ELIGIBLE',
      verificationStatus: 'REMOTE_PENDING',
      verificationMethod: null,
      verifiedAt: null,
      verifiedBy: null,
      participationStatus: 'NOT_VOTED',
      participationRecordedAt: null,
      votedChannel: null,
      remoteReasonCategory: 'MAGANG',
      remoteReasonText: 'Sedang menjalani program magang industri bersertifikat di PT Inalum selama 6 bulan.',
      remoteEvidenceUrl: 'https://polmed.ac.id/surat-magang-kevin.pdf',
      remoteSubmittedAt: new Date(Date.now() - 1800_000).toISOString(),
      rejectionReason: null,
      inkMarked: false,
    },
    {
      id: '50000000-0000-0000-0000-000000000005',
      nim: '2305072033',
      fullName: 'Melisa Putri Ginting',
      prodiId: prodis[3].id,
      classId: classes[4].id,
      studentStatus: 'AKTIF',
      eligibilityStatus: 'VOTED',
      verificationStatus: 'VERIFIED',
      verificationMethod: 'CLASS_PRESENCE',
      verifiedAt: new Date(Date.now() - 5400_000).toISOString(),
      verifiedBy: 'kpum',
      participationStatus: 'VOTED',
      participationRecordedAt: new Date(Date.now() - 1800_000).toISOString(),
      votedChannel: 'LURING',
      remoteReasonCategory: null,
      remoteReasonText: null,
      remoteEvidenceUrl: null,
      remoteSubmittedAt: null,
      rejectionReason: null,
      inkMarked: true,
    },
    {
      id: '50000000-0000-0000-0000-000000000006',
      nim: '2305011099',
      fullName: 'Ahmad Fauzi Siregar',
      prodiId: prodis[5].id,
      classId: classes[5].id,
      studentStatus: 'AKTIF',
      eligibilityStatus: 'ELIGIBLE',
      verificationStatus: 'VERIFIED',
      verificationMethod: 'CLASS_PRESENCE',
      verifiedAt: new Date(Date.now() - 7200_000).toISOString(),
      verifiedBy: 'kpum',
      participationStatus: 'NOT_VOTED',
      participationRecordedAt: null,
      votedChannel: null,
      remoteReasonCategory: null,
      remoteReasonText: null,
      remoteEvidenceUrl: null,
      remoteSubmittedAt: null,
      rejectionReason: null,
      inkMarked: false,
    },
    {
      id: '50000000-0000-0000-0000-000000000007',
      nim: '2405032014',
      fullName: 'Dewi Sartika Simanjuntak',
      prodiId: prodis[4].id,
      classId: classes[6].id,
      studentStatus: 'AKTIF',
      eligibilityStatus: 'PENDING_REVIEW',
      verificationStatus: 'UNVERIFIED',
      verificationMethod: null,
      verifiedAt: null,
      verifiedBy: null,
      participationStatus: 'NOT_VOTED',
      participationRecordedAt: null,
      votedChannel: null,
      remoteReasonCategory: null,
      remoteReasonText: null,
      remoteEvidenceUrl: null,
      remoteSubmittedAt: null,
      rejectionReason: null,
      inkMarked: false,
    },
  ];

  const staffUsers: MockStore['staffUsers'] = [
    {
      id: '60000000-0000-0000-0000-000000000001',
      username: 'kpum',
      passwordPlain: 'Kpum#2026',
      fullName: 'Chairul Umam, S.Tr.',
      title: 'Ketua KPUM Polmed',
      email: 'kpum@polmed.ac.id',
      roles: ['KPUM_KETUA'],
      status: 'ACTIVE',
    },
    {
      id: '60000000-0000-0000-0000-000000000002',
      username: 'kpum_opr',
      passwordPlain: 'Operator#2026',
      fullName: 'Operator KPUM 01',
      title: 'Operator DPT & Verifikasi',
      email: 'opr01.pemira@polmed.ac.id',
      roles: ['KPUM_OPERATOR'],
      status: 'ACTIVE',
    },
    {
      id: '60000000-0000-0000-0000-000000000003',
      username: 'bawasra',
      passwordPlain: 'Bawasra#2026',
      fullName: 'Ahmad Ridwan, S.T.',
      title: 'Komisioner BAWASRA',
      email: 'bawasra@polmed.ac.id',
      roles: ['BAWASRA'],
      status: 'ACTIVE',
    },
    {
      id: '60000000-0000-0000-0000-000000000004',
      username: 'admin',
      passwordPlain: 'Admin#2026',
      fullName: 'Admin Teknis',
      title: 'Admin Teknis Pemira',
      email: 'admin.pemira@polmed.ac.id',
      roles: ['ADMIN_TEKNIS'],
      status: 'ACTIVE',
    },
  ];

  const phases: MockStore['phases'] = [
    {
      id: '70000000-0000-0000-0000-000000000001',
      sortOrder: 1,
      phaseName: 'Pemutakhiran & Uji Publik DPT',
      startAt: '2026-10-01 08:00:00+07',
      endAt: '2026-10-12 17:00:00+07',
      description: 'Pencocokan data akademik mahasiswa dengan pangkalan data SIAKAD Polmed dan pembukaan posko tanggapan mahasiswa.',
    },
    {
      id: '70000000-0000-0000-0000-000000000002',
      sortOrder: 2,
      phaseName: 'Pendaftaran & Verifikasi Berkas Paslon',
      startAt: '2026-10-14 09:00:00+07',
      endAt: '2026-10-20 16:00:00+07',
      description: 'Penyerahan syarat dukungan KTP/KTM, surat bebas sanksi akademik, dan berkas pencalonan resmi pasangan kandidat.',
    },
    {
      id: '70000000-0000-0000-0000-000000000003',
      sortOrder: 3,
      phaseName: 'Kampanye Terbuka & Debat Kandidat',
      startAt: '2026-10-24 08:30:00+07',
      endAt: '2026-11-02 18:00:00+07',
      description: 'Penyampaian visi-misi akbar di Gedung Serbaguna Polmed dan siaran langsung kanal YouTube resmi Pemira.',
    },
    {
      id: '70000000-0000-0000-0000-000000000004',
      sortOrder: 4,
      phaseName: 'Pemungutan & Penghitungan Suara (E-Voting)',
      startAt: new Date(Date.now() - 3600_000).toISOString(),
      endAt: new Date(Date.now() + 30 * 86400_000).toISOString(),
      description: 'Pelaksanaan e-voting terdistribusi per kelas serta verifikasi pengawasan bersama KPUM dan BAWASRA.',
    },
  ];

  const announcements: MockStore['announcements'] = [
    {
      id: '80000000-0000-0000-0000-000000000001',
      title: 'Surat Keputusan KPUM No. 08/SK/KPUM-POLMED/X/2026 Tentang Penetapan Paslon Sah',
      category: 'REGULASI',
      summary: 'KPUM Polmed menetapkan 3 pasangan calon Ketua dan Wakil Ketua BEM Polmed periode 2026/2027 yang memenuhi kualifikasi syarat administratif dan verifikasi berkas.',
      content: 'Berdasarkan rapat pleno verifikasi dokumen pencalonan, Komisi Pemilihan Umum Mahasiswa (KPUM) Politeknik Negeri Medan secara resmi menetapkan 3 (tiga) pasangan calon yang berhak mengikuti kontestasi Pemira 2026.',
      status: 'DIPUBLIKASIKAN',
      isImportant: true,
      publishedAt: '2026-10-21 08:00:00+07',
      author: 'KPUM Polmed',
    },
    {
      id: '80000000-0000-0000-0000-000000000002',
      title: 'Panduan Memilih: Cukup Masukkan NIM & Verifikasi di Kelas',
      category: 'SOSIALISASI',
      summary: 'Mahasiswa cukup memasukkan NIM untuk memilih. Status verifikasi di kelas atau permohonan susulan wajib disetujui sebelum surat suara dibuka.',
      content: 'Mahasiswa cukup memasukkan NIM pada halaman masuk. Jika identitas telah diverifikasi oleh petugas KPUM di kelas, Anda dapat langsung memilih pasangan calon. Mahasiswa yang berhalangan hadir dapat mengajukan verifikasi susulan melalui sistem.',
      status: 'DIPUBLIKASIKAN',
      isImportant: false,
      publishedAt: '2026-11-02 08:00:00+07',
      author: 'KPUM Polmed',
    },
    {
      id: '80000000-0000-0000-0000-000000000003',
      title: 'Maklumat BAWASRA Terkait Larangan Politik Uang dan Intimidasi',
      category: 'REGULASI',
      summary: 'Badan Pengawas Pemira mengeluarkan sanksi tegas pembatalan paslon atau tim sukses yang terbukti melakukan gratifikasi atau pemaksaan pilihan.',
      content: 'Kerahasiaan suara pemilih dijamin penuh oleh sistem kriptografi dan anonimitas server. Tidak ada pihak manapun yang dapat mengetahui isi pilihan mahasiswa. Laporkan segala bentuk pelanggaran ke posko pengawasan BAWASRA.',
      status: 'DIPUBLIKASIKAN',
      isImportant: true,
      publishedAt: '2026-11-04 08:00:00+07',
      author: 'BAWASRA Polmed',
    },
  ];

  const auditLogs: MockStore['auditLogs'] = [
    {
      id: '90000000-0000-0000-0000-000000000001',
      timestamp: new Date(Date.now() - 7200_000).toLocaleString('id-ID'),
      actor: 'Sistem Pemira',
      role: 'Sistem',
      actionType: 'DEMO_STORE_INITIALIZED',
      targetType: 'system',
      targetId: elId,
      status: 'SUCCESS',
      metadata: { mode: 'SIMULATION' },
    },
    {
      id: '90000000-0000-0000-0000-000000000002',
      timestamp: new Date(Date.now() - 3600_000).toLocaleString('id-ID'),
      actor: 'Chairul Umam, S.Tr.',
      role: 'KPUM_KETUA',
      actionType: 'SESI_KELAS_DIBUKA',
      targetType: 'class_session',
      targetId: classes[0].id,
      status: 'SUCCESS',
      metadata: { class: 'TRPL-5A' },
    },
  ];

  const anomalies: MockStore['anomalies'] = [
    {
      id: 'a0000000-0000-0000-0000-000000000001',
      type: 'PERCOBAAN_BERULANG',
      detectedAt: '2026-11-06 10:48:00+07',
      priority: 'SEDANG',
      status: 'PERLU_PENINJAUAN',
      details: 'Terdeteksi 4 kali percobaan login berturut-turut dengan NIM salah dari IP lab kampus.',
      source: '10.12.4.88 (Gedung TI Lt. 2)',
      affectedCount: 1,
      findingsNote: null,
    },
  ];

  return {
    election: {
      id: elId,
      name: 'PEMIRA POLMED 2026 — Pemilihan Presma & Wapresma (Simulasi)',
      status: 'OPEN',
      start_at: new Date(Date.now() - 3600_000),
      end_at: new Date(Date.now() + 30 * 86400_000),
      is_demo: true,
    },
    departments: depts,
    studyPrograms: prodis,
    classes,
    candidates,
    students,
    staffUsers,
    classSessions: [],
    voterSessions: [],
    ballots: [
      {
        id: 'b0000000-0000-0000-0000-000000000001',
        ticketId: candidates[1].ticketId,
        departmentId: depts[0].id,
        tokenHash: crypto.createHash('sha256').update('receipt-1').digest('hex'),
        receiptCode: 'PMR-7B3F-9A1C',
        castAt: new Date(Date.now() - 3600_000).toISOString(),
      },
      {
        id: 'b0000000-0000-0000-0000-000000000002',
        ticketId: candidates[0].ticketId,
        departmentId: depts[0].id,
        tokenHash: crypto.createHash('sha256').update('receipt-2').digest('hex'),
        receiptCode: 'PMR-4E2A-18D3',
        castAt: new Date(Date.now() - 1800_000).toISOString(),
      },
    ],
    departmentTokens: [],
    tallyRuns: [],
    auditLogs,
    anomalies,
    dptChangeRequests: [],
    phases,
    announcements,
  };
}

export const mockStore: MockStore = createInitialMockStore();

// Reset data simulasi
export function resetMockStore(): void {
  const fresh = createInitialMockStore();
  Object.assign(mockStore, fresh);
}

