import http from 'http';
import { app } from '../server/index';

let server: http.Server;
const pipePath = process.platform === 'win32'
  ? `\\\\.\\pipe\\pemira-e2e-${process.pid}`
  : `/tmp/pemira-e2e-${process.pid}.sock`;

interface ApiResponse {
  status: number;
  headers: http.IncomingHttpHeaders;
  json: () => Promise<any>;
  text: () => Promise<string>;
}

function request(path: string, options: { method?: string; headers?: Record<string, string>; body?: string } = {}): Promise<ApiResponse> {
  return new Promise((resolve, reject) => {
    const opts: http.RequestOptions = {
      socketPath: pipePath,
      path,
      method: options.method || 'GET',
      headers: options.headers || {},
    };
    const req = http.request(opts, (res) => {
      let data = '';
      res.on('data', (c) => (data += c));
      res.on('end', () => {
        resolve({
          status: res.statusCode || 500,
          headers: res.headers,
          json: async () => JSON.parse(data || '{}'),
          text: async () => data,
        });
      });
    });
    req.on('error', reject);
    if (options.body) req.write(options.body);
    req.end();
  });
}

async function run() {
  console.log('=== PEMIRA POLMED 2026: VERIFIKASI AKHIR SISTEM (E2E) ===\n');

  server = app.listen(pipePath);
  await new Promise((resolve) => setTimeout(resolve, 300));

  let cookieJar: string[] = [];

  function updateCookies(res: ApiResponse) {
    const sc = res.headers['set-cookie'];
    const raw = Array.isArray(sc) ? sc : [sc || ''];
    for (const c of raw) {
      if (c) {
        const part = c.split(';')[0];
        const name = part.split('=')[0];
        cookieJar = cookieJar.filter((existing) => !existing.startsWith(`${name}=`));
        cookieJar.push(part);
      }
    }
  }

  function getCookieHeader() {
    return cookieJar.join('; ');
  }

  let passed = 0;
  let failed = 0;

  function assert(desc: string, condition: boolean, detail?: string) {
    if (condition) {
      console.log(`  [PASS] ${desc}`);
      passed++;
    } else {
      console.error(`  [FAIL] ${desc} ${detail ? `(${detail})` : ''}`);
      failed++;
    }
  }

  try {
    // 1. Health & Status
    console.log('[1] Menguji Endpoint Publik & Kesehatan Server...');
    const rHealth = await request('/api/health');
    assert('GET /api/health mengembalikan 200 OK', rHealth.status === 200);

    const rOverview = await request('/api/public/overview');
    const dataOverview = await rOverview.json();
    assert('GET /api/public/overview berisi data pemilu & statistik', !!dataOverview.election && !!dataOverview.stats);

    const rCandidates = await request('/api/candidates');
    const dataCandidates = await rCandidates.json();
    assert('GET /api/candidates mengembalikan daftar paslon', Array.isArray(dataCandidates.candidates) && dataCandidates.candidates.length > 0);

    // 2. Demo Activation
    console.log('\n[2] Menguji Aktivasi Mode Demo / Simulasi...');
    const rActivate = await request('/api/demo/activate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:3000' },
    });
    const dActivate = await rActivate.json();
    assert('POST /api/demo/activate mengembalikan status OK', rActivate.status === 200 && dActivate.status === 'OK');

    // 3. Student Login Scenarios
    console.log('\n[3] Menguji Alur Pemilih (Mahasiswa)...');
    // a) Siswa belum terverifikasi (Rizky Ananda Tambunan - 2205081012)
    const rLogUnver = await request('/api/auth/login-nim', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:3000' },
      body: JSON.stringify({ nim: '2205081012' }),
    });
    const dLogUnver = await rLogUnver.json();
    assert('Login NIM 2205081012 (Rizky Ananda) mendeteksi status WAITING_VERIFICATION', dLogUnver.status === 'WAITING_VERIFICATION' || dLogUnver.student?.verificationStatus === 'UNVERIFIED');

    // b) Siswa sudah terverifikasi (Budi Pratama - 2305092001)
    const rLogVer = await request('/api/auth/login-nim', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:3000' },
      body: JSON.stringify({ nim: '2305092001' }),
    });
    updateCookies(rLogVer);
    const dLogVer = await rLogVer.json();
    assert('Login NIM 2305092001 (Budi Pratama) berhasil (200 OK)', rLogVer.status === 200 && dLogVer.status === 'OK');
    assert('Cookie sesi (pemira_vs) terbit', cookieJar.some((c) => c.startsWith('pemira_vs=')));

    // c) Pemberian Suara (Atomic Vote Cast)
    const targetCandidateId = dataCandidates.candidates[0].id;
    const rVote = await request('/api/vote/cast', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:3000', Cookie: getCookieHeader() },
      body: JSON.stringify({ ticketId: targetCandidateId }),
    });
    const dVote = await rVote.json();
    assert('Pemungutan suara berhasil & menghasilkan tanda terima unik', rVote.status === 200 && typeof dVote.receiptCode === 'string' && dVote.receiptCode.startsWith('PMR-'));
    const receiptCode = dVote.receiptCode;

    // d) Penguncian Suara Tunggal (Single Vote Lockout / Double Vote Rejection)
    const rVote2 = await request('/api/vote/cast', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:3000', Cookie: getCookieHeader() },
      body: JSON.stringify({ ticketId: targetCandidateId }),
    });
    assert('Percobaan voting kedua ditolak (401 SESSION_INVALID atau 409 ALREADY_VOTED)', rVote2.status === 401 || rVote2.status === 409);

    // e) Login ulang setelah memilih harus ditolak
    const rReLogin = await request('/api/auth/login-nim', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:3000' },
      body: JSON.stringify({ nim: '2305092001' }),
    });
    const dReLogin = await rReLogin.json();
    assert('Login ulang NIM yang sudah memilih ditolak dengan status ALREADY_VOTED (409)', rReLogin.status === 409 && dReLogin.status === 'ALREADY_VOTED');

    // f) Verifikasi tanda terima resmi independen (POST /api/vote/receipt/verify)
    if (receiptCode) {
      const rCheck = await request('/api/vote/receipt/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:3000' },
        body: JSON.stringify({ receipt: receiptCode }),
      });
      const dCheck = await rCheck.json();
      assert('Verifikasi tanda terima resmi membuktikan keabsahan surat suara di database', rCheck.status === 200 && dCheck.found === true);
    }

    // 4. KPUM Staff Flow
    console.log('\n[4] Menguji Alur Petugas KPUM...');
    const rKpumLogin = await request('/api/staff/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:3000' },
      body: JSON.stringify({ username: 'kpum', password: 'Kpum#2026' }),
    });
    updateCookies(rKpumLogin);
    const dKpumLogin = await rKpumLogin.json();
    assert('Login staf KPUM berhasil dengan role kpum', rKpumLogin.status === 200 && dKpumLogin.user?.role === 'kpum');

    // a) Buat calon baru dari panel KPUM
    const rNewCand = await request('/api/kpum/candidates', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:3000', Cookie: getCookieHeader() },
      body: JSON.stringify({
        candidateNumber: 99,
        chairmanName: 'Calon Uji Ketua',
        viceChairmanName: 'Calon Uji Wakil',
        vision: 'Mewujudkan sistem simulasi handal',
        missions: ['Audit menyeluruh', 'Stabilitas tinggi'],
      }),
    });
    const dNewCand = await rNewCand.json();
    assert('Pendaftaran paslon dari backend KPUM berhasil', rNewCand.status === 200 && dNewCand.status === 'OK');

    // b) Update jadwal tahapan
    const rSched = await request('/api/kpum/schedule', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:3000', Cookie: getCookieHeader() },
      body: JSON.stringify({
        phases: [
          {
            id: 'phase-simulasi',
            phaseName: 'Simulasi Pemira 2026',
            startDate: '2026-11-10T08:00:00Z',
            endDate: '2026-11-12T16:00:00Z',
            description: 'Pengujian integrasi dan fungsionalitas',
          },
        ],
      }),
    });
    const dSched = await rSched.json();
    assert('Pembaruan jadwal tahapan berhasil disimpan', rSched.status === 200 && dSched.status === 'OK');

    // c) Daftar akun petugas
    const rUsers = await request('/api/staff/users', {
      headers: { Cookie: getCookieHeader() },
    });
    const dUsers = await rUsers.json();
    assert('Pengambilan daftar akun staf menghasilkan data aktif', rUsers.status === 200 && Array.isArray(dUsers.users) && dUsers.users.length > 0);

    // d) Rekapitulasi suara (Tally)
    // Aturan Integritas: Pemilihan harus ditutup terlebih dahulu sebelum rekapitulasi dapat dijalankan
    await request('/api/demo/close', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:3000' },
    });

    const rTally = await request('/api/kpum/tally/run', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:3000', Cookie: getCookieHeader() },
    });
    const dTally = await rTally.json();
    assert('Eksekusi rekapitulasi suara (Tally Run) berhasil setelah pemilihan CLOSED', rTally.status === 200 && (dTally.status === 'OK' || dTally.status === 'SUCCESS'));

    // e) Pengesahan hasil (Certification)
    const tallyRunId = dTally.tallyRunId;
    // Login sebagai petugas berbeda (Operator KPUM) untuk menguji pemisahan kewenangan (separation of duties)
    const rOprLogin = await request('/api/staff/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:3000' },
      body: JSON.stringify({ username: 'kpum_opr', password: 'Operator#2026' }),
    });
    updateCookies(rOprLogin);

    const rCert = await request(`/api/kpum/tally/${tallyRunId}/certify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:3000', Cookie: getCookieHeader() },
    });
    const dCert = await rCert.json();
    assert('Pengesahan berita acara hasil pemilihan oleh petugas berbeda berhasil', rCert.status === 200 && (dCert.status === 'OK' || dCert.status === 'CERTIFIED'));

    // 4.1. Uji Ruang Hasil Per Jurusan & Akses Token Saksi
    console.log('\n[4.1] Menguji Fitur Ruang Hasil Per Jurusan & Token Saksi...');

    // a) Daftar kartu jurusan publik
    const rDeptList = await request('/api/public/results/departments-list');
    const dDeptList = await rDeptList.json();
    assert('GET /api/public/results/departments-list mengembalikan status certified', rDeptList.status === 200 && dDeptList.certified === true && Array.isArray(dDeptList.departments));

    // b) KPUM menerbitkan token jurusan
    const rIssueTokens = await request('/api/kpum/department-tokens/issue', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:3000', Cookie: getCookieHeader() },
    });
    const dIssueTokens = await rIssueTokens.json();
    assert('KPUM dapat menerbitkan token ruang hasil untuk seluruh jurusan', rIssueTokens.status === 200 && dIssueTokens.status === 'OK' && Array.isArray(dIssueTokens.tokens) && dIssueTokens.tokens.length > 0);

    const tkiTokenObj = dIssueTokens.tokens.find((t: any) => t.departmentCode === 'TKI');
    const tkiToken = tkiTokenObj?.token;
    assert('Token jurusan TKI berhasil di-generate dengan format 12 karakter', !!tkiToken && tkiToken.length === 12);

    // c) Saksi membuka ruang hasil jurusan TKI dengan token sah
    const rOpenTki = await request('/api/public/results/department', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:3000' },
      body: JSON.stringify({ departmentCode: 'TKI', token: tkiToken }),
    });
    updateCookies(rOpenTki);
    const dOpenTki = await rOpenTki.json();
    assert('Saksi dapat membuka ruang hasil jurusan TKI dengan token resmi', rOpenTki.status === 200 && dOpenTki.status === 'OK' && dOpenTki.department?.code === 'TKI');
    assert('Data rekonsiliasi jurusan tersedia dan valid', typeof dOpenTki.reconciled === 'boolean' && !!dOpenTki.baNumber);

    // d) Uji IDOR: Token jurusan A (TKI) ditolak jika digunakan untuk membuka jurusan B (SIPIL)
    const rIdor = await request('/api/public/results/department', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:3000' },
      body: JSON.stringify({ departmentCode: 'SIPIL', token: tkiToken }),
    });
    assert('Uji Keamanan IDOR: Token jurusan A ditolak saat mencoba membuka jurusan B', rIdor.status === 401);

    // e) Uji penolakan token fiktif/salah
    const rFake = await request('/api/public/results/department', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:3000' },
      body: JSON.stringify({ departmentCode: 'TKI', token: 'TOKENPALSU99' }),
    });
    assert('Token palsu/acak ditolak dengan aman tanpa membocorkan rincian', rFake.status === 401);

    // f) Uji Lockout: Percobaan gagal beruntun mengaktifkan kunci sementara
    for (let attempt = 0; attempt < 4; attempt++) {
      await request('/api/public/results/department', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:3000' },
        body: JSON.stringify({ departmentCode: 'TKI', token: `SALAH${attempt}123` }),
      });
    }
    const rLockout = await request('/api/public/results/department', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:3000' },
      body: JSON.stringify({ departmentCode: 'TKI', token: 'SALAHFINAL9' }),
    });
    assert('Proteksi Lockout aktif setelah 5 kali kegagalan berturut-turut (HTTP 423)', rLockout.status === 423);

    // g) Cek sesi cookie HttpOnly singkat
    const rSessCheck = await request('/api/public/results/department/session', {
      headers: { Cookie: getCookieHeader() },
    });
    const dSessCheck = await rSessCheck.json();
    assert('Cookie sesi ruang hasil jurusan aktif dan valid', rSessCheck.status === 200 && dSessCheck.active === true);

    // h) Kunci sesi ruang hasil
    const rLockSess = await request('/api/public/results/department/lock', {
      method: 'POST',
      headers: { Origin: 'http://localhost:3000', Cookie: getCookieHeader() },
    });
    assert('Kunci ruang hasil (logout sesi jurusan) berhasil', rLockSess.status === 200);

    // 5. BAWASRA Staff Flow
    console.log('\n[5] Menguji Alur Petugas BAWASRA...');
    const rBawLogin = await request('/api/staff/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:3000' },
      body: JSON.stringify({ username: 'bawasra', password: 'Bawasra#2026' }),
    });
    updateCookies(rBawLogin);
    const dBawLogin = await rBawLogin.json();
    assert('Login staf BAWASRA berhasil dengan role bawasra', rBawLogin.status === 200 && dBawLogin.user?.role === 'bawasra');

    // a) BAWASRA lookup
    const rLookup = await request('/api/bawasra/lookup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:3000', Cookie: getCookieHeader() },
      body: JSON.stringify({ nim: '2305092001' }),
    });
    const dLookup = await rLookup.json();
    assert('BAWASRA dapat memeriksa status hak pilih mahasiswa', rLookup.status === 200 && dLookup.voter?.hasVoted === true);

    // 6. Reset Demo
    console.log('\n[6] Menguji Pembersihan & Reset Simulasi...');
    const rReset = await request('/api/demo/reset', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:3000' },
    });
    const dReset = await rReset.json();
    assert('POST /api/demo/reset berhasil mengembalikan data ke status awal', dReset.status === 'OK');

    const rCheckReset = await request('/api/auth/login-nim', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:3000' },
      body: JSON.stringify({ nim: '2305092001' }),
    });
    assert('Setelah reset, mahasiswa 2305092001 dapat login kembali untuk uji ulang', rCheckReset.status === 200);

    console.log(`\n==================================================`);
    console.log(`HASIL VERIFIKASI SISTEM: ${passed} LULUS, ${failed} GAGAL`);
    console.log(`==================================================\n`);
  } catch (err) {
    console.error('Fatal test error:', err);
    failed++;
  } finally {
    if (server) server.close();
    process.exit(failed > 0 ? 1 : 0);
  }
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
