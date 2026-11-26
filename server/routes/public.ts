import { Router } from 'express';
import { publicPool, one, rows } from '../db';
import { currentElection } from '../election';
import { ah } from './util';
import { mapAnnouncement, mapHourly, mapPhase, mapProdi, mapStats } from '../mappers';
import {
  checkDeptLockout,
  clearDeptSessionCookie,
  deviceAndIpHash,
  issueDeptSessionCookie,
  readDeptSession,
  recordDeptFailure,
  resetDeptFailure,
  str,
} from '../security';

export const publicRouter = Router();

/** Satu panggilan untuk dashboard publik: status Pemira, statistik, tahapan, pengumuman. */
publicRouter.get('/overview', ah(async (_req, res) => {
  const el = await currentElection();
  const [turnout, phases, anns] = await Promise.all([
    one(publicPool, 'SELECT * FROM api.v_turnout WHERE election_id = $1::uuid', [el.election_id]),
    rows(publicPool, 'SELECT * FROM api.v_election_phases WHERE election_id = $1::uuid ORDER BY sort_order', [el.election_id]),
    rows(publicPool, 'SELECT * FROM api.v_announcements_public WHERE election_id = $1::uuid ORDER BY is_important DESC, published_at DESC LIMIT 50', [el.election_id]),
  ]);
  res.json({
    election: { id: el.election_id, name: el.name, status: el.status, startAt: el.start_at, endAt: el.end_at },
    stats: mapStats(turnout, el),
    schedules: phases.map(mapPhase),
    announcements: anns.map(mapAnnouncement),
  });
}));

publicRouter.get('/stats', ah(async (_req, res) => {
  const el = await currentElection();
  const t = await one(publicPool, 'SELECT * FROM api.v_turnout WHERE election_id = $1::uuid', [el.election_id]);
  res.json(mapStats(t, el));
}));

publicRouter.get('/turnout', ah(async (_req, res) => {
  const el = await currentElection();
  const [prodi, hourly] = await Promise.all([
    rows(publicPool, 'SELECT * FROM api.v_turnout_by_prodi WHERE election_id = $1::uuid ORDER BY prodi', [el.election_id]),
    rows(publicPool, 'SELECT * FROM api.v_turnout_hourly WHERE election_id = $1::uuid', [el.election_id]),
  ]);
  res.json({ prodi: mapProdi(prodi), hourly: mapHourly(hourly) });
}));

/** Hasil hanya muncul setelah disahkan (dijaga oleh view di database). */
publicRouter.get('/results', ah(async (_req, res) => {
  const el = await currentElection();
  const r = await rows(publicPool, 'SELECT * FROM api.v_public_results WHERE election_id = $1::uuid ORDER BY ticket_number', [el.election_id]);
  res.json({
    certified: r.length > 0,
    results: r.map((x) => ({ ticketNumber: x.ticket_number, tagline: x.tagline, votes: Number(x.votes), percentage: Number(x.vote_pct), resultHash: x.result_hash, certifiedAt: x.certified_at })),
  });
}));

publicRouter.get('/hierarchy/summary', ah(async (_req, res) => {
  const el = await currentElection();
  const r = await rows(publicPool, 'SELECT * FROM api.v_departments_summary WHERE election_id = $1::uuid', [el.election_id]);
  res.json({
    departments: r.map((d) => ({
      id: d.department_id,
      code: d.department_code ?? d.code ?? '',
      name: d.department_name,
      prodiCount: Number(d.prodi_count),
      classCount: Number(d.class_count),
      totalDpt: Number(d.total_dpt),
      votedCount: Number(d.voted_count),
      unvotedCount: Number(d.unvoted_count),
      participationPct: Number(d.participation_pct),
    })),
  });
}));

// ===================== RUANG HASIL PER JURUSAN DENGAN TOKEN =====================

/** Daftar jurusan untuk kartu di bawah hasil kampus */
publicRouter.get('/results/departments-list', ah(async (_req, res) => {
  const el = await currentElection();
  const r = await rows(publicPool, 'SELECT * FROM api.v_departments_summary WHERE election_id = $1::uuid', [el.election_id]);
  const isCertified = ['CERTIFIED', 'ARCHIVED'].includes(el.status);
  res.json({
    certified: isCertified,
    departments: r.map((d) => ({
      id: d.department_id,
      code: d.department_code ?? d.code ?? '',
      name: d.department_name,
      totalDpt: Number(d.total_dpt),
      votedCount: Number(d.voted_count),
      participationPct: Number(d.participation_pct),
      isUnlocked: isCertified,
    })),
  });
}));

/** Buka ruang hasil jurusan dengan token saksi/pembina */
publicRouter.post('/results/department', ah(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const ip = req.ip ?? 'unknown';
  const deptCode = str(req.body?.departmentCode, 16);
  const token = str(req.body?.token, 32);

  if (!deptCode || !token) {
    return res.status(400).json({
      status: 'INVALID',
      message: 'Kode jurusan dan token akses wajib diisi.',
    });
  }

  // 1. Cek lockout di tingkat server (5x salah -> kunci 5 menit per IP & jurusan)
  const lockout = checkDeptLockout(ip, deptCode);
  if (lockout.locked) {
    return res.status(423).json({
      status: 'LOCKED',
      retryAfter: lockout.retryAfterSec,
      message: `Terlalu banyak percobaan token salah. Akses dikunci sementara selama ${Math.ceil((lockout.retryAfterSec ?? 300) / 60)} menit demi keamanan.`,
    });
  }

  // 2. Verifikasi token lewat SECURITY DEFINER di database
  const { ipHash } = deviceAndIpHash(req, res);
  let r: any[] = [];
  let dbError = false;
  try {
    r = await rows(publicPool, 'SELECT * FROM api.open_department_results($1, $2, $3)', [deptCode, token, ipHash]);
  } catch (err: any) {
    console.error('[public:department_results] Query error:', err.message);
    dbError = true;
  }

  if (dbError) {
    return res.status(503).json({
      status: 'DATABASE_ERROR',
      message: 'Terjadi gangguan komunikasi dengan basis data saat memverifikasi token saksi. Silakan coba kembali.',
    });
  }

  const first = r?.[0];
  const statusCode: string = first?.status_code ?? 'INVALID';

  if (statusCode === 'LOCKED') {
    recordDeptFailure(ip, deptCode);
    return res.status(423).json({
      status: 'LOCKED',
      message: 'Ruang hasil jurusan ini sedang dikunci sementara karena terlalu banyak percobaan salah. Silakan coba lagi 5 menit lagi.',
    });
  }

  if (statusCode === 'NOT_CERTIFIED') {
    return res.status(403).json({
      status: 'NOT_CERTIFIED',
      message: 'Hasil pemilihan belum disahkan oleh KPUM. Ruang hasil per jurusan hanya dapat diakses setelah pengesahan resmi.',
    });
  }

  if (statusCode !== 'OK' || !first) {
    const failInfo = recordDeptFailure(ip, deptCode);
    return res.status(401).json({
      status: 'INVALID_TOKEN',
      attemptsLeft: Math.max(0, 5 - failInfo.attempts),
      message: 'Token akses tidak valid atau telah kedaluwarsa. Pastikan token yang Anda masukkan sesuai dengan amplop resmi saksi jurusan.',
    });
  }

  // 3. Token valid: reset kegagalan di server dan set cookie sesi HttpOnly pendek (30 menit)
  resetDeptFailure(ip, deptCode);
  issueDeptSessionCookie(res, deptCode, first.department_id, 1800);

  // 4. Hitung persentase dan kontribusi terhadap total kampus
  const totalDeptBallots = Number(first.total_ballots || 0);
  const totalVotesDept = r.reduce((a, x) => a + Number(x.votes || 0), 0);

  // Ambil total suara kampus untuk menghitung persentase kontribusi jurusan
  const el = await currentElection();
  const campusResults = await rows(publicPool, 'SELECT * FROM api.v_public_results WHERE election_id = $1::uuid', [el.election_id]);
  const totalCampusVotes = campusResults.reduce((a, x) => a + Number(x.votes || 0), 0);
  const campusContributionPct = totalCampusVotes > 0
    ? Math.round((totalDeptBallots / totalCampusVotes) * 1000) / 10
    : 0;

  const candidateResults = r.map((x) => {
    const votes = Number(x.votes || 0);
    const pct = totalVotesDept > 0 ? Math.round((votes / totalVotesDept) * 10000) / 100 : 0;
    return {
      ticketNumber: Number(x.ticket_number),
      tagline: x.candidate_tagline,
      votes,
      percentage: pct,
    };
  });

  res.json({
    status: 'OK',
    department: {
      id: first.department_id,
      code: first.department_code,
      name: first.department_name,
    },
    baNumber: first.ba_number,
    totalBallots: totalDeptBallots,
    totalVoted: Number(first.total_voted || 0),
    reconciled: Boolean(first.reconciled),
    resultHash: first.result_hash,
    certifiedAt: first.certified_at,
    thresholdProtected: Boolean(first.threshold_protected),
    totalCampusVotes,
    campusContributionPct,
    results: candidateResults,
  });
}));

/** Cek sesi ruang hasil jurusan yang aktif di cookie */
publicRouter.get('/results/department/session', ah(async (req, res) => {
  const sess = readDeptSession(req);
  if (!sess) return res.json({ active: false });
  res.json({ active: true, departmentCode: sess.deptCode, expiresAt: new Date(sess.exp * 1000).toISOString() });
}));

/** Kunci / keluar dari ruang hasil jurusan */
publicRouter.post('/results/department/lock', (_req, res) => {
  clearDeptSessionCookie(res);
  res.json({ status: 'OK' });
});

