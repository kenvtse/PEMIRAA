import { Router } from 'express';
import { isPostgresConnected, publicPool, rows, voterPool } from '../db';
import { currentElection } from '../election';
import { config } from '../config';
import { clearCookie, deviceAndIpHash, isUuid, rateLimit, readCookies, setCookie, str } from '../security';
import { ah, remoteStatus, voterStatus } from './util';
import { mapCandidate, maskNim } from '../mappers';
import { mockDbQuery } from '../mockDb';
import { mockStore } from '../mockDemoStore';

export const voterRouter = Router();
const VOTER_COOKIE = 'pemira_vs';

const loginLimiter = rateLimit({ windowMs: 60_000, max: 120, message: 'Terlalu banyak permintaan. Coba lagi sebentar.' });

voterRouter.get('/candidates', ah(async (_req, res) => {
  const el = await currentElection();
  const r = await rows(publicPool, 'SELECT * FROM api.v_candidates_detail WHERE election_id = $1::uuid ORDER BY ticket_number', [el.election_id]);
  res.json({ candidates: r.map(mapCandidate) });
}));

/** Login NIM-saja -> api.login_nim. Token sesi hanya dikirim sebagai cookie HttpOnly. */
voterRouter.post('/auth/login-nim', loginLimiter, ah(async (req, res) => {
  const nim = str(req.body?.nim, 20) ?? '';
  const code = str(req.body?.sessionCode, 12);
  const el = await currentElection();
  const { deviceHash, ipHash } = deviceAndIpHash(req, res);

  let r: any;
  let status: string = 'NOT_OPEN';
  try {
    const resRows = await rows(voterPool, 'SELECT * FROM api.login_nim($1::uuid, $2, $3, $4, $5)', [el.election_id, nim, deviceHash, ipHash, code]);
    r = resRows[0];
    status = r?.status_code ?? 'NOT_OPEN';
  } catch (err: any) {
    console.warn('[voter:login-nim] Query PostgreSQL gagal, mencoba fallback mock:', err.message);
  }

  // Fallback simulasi jika status di PostgreSQL adalah CLOSED/NOT_OPEN tetapi pemilihan dibuka via mode demo (HANYA NON-PRODUKSI)
  if (!config.isProd && (!r || status === 'CLOSED' || status === 'NOT_OPEN') && (el.status === 'OPEN' || !isPostgresConnected)) {
    const mockRes = await mockDbQuery('SELECT * FROM api.login_nim($1::uuid, $2, $3, $4, $5)', [el.election_id, nim, deviceHash, ipHash, code]);
    if (mockRes?.[0]?.status_code && mockRes[0].status_code !== 'CLOSED') {
      r = mockRes[0];
      status = r.status_code;
    }
  }

  if (config.isProd && !r) {
    return res.status(503).json({ status: 'DATABASE_ERROR', message: 'Layanan basis data sedang mengalami kendala. Silakan coba kembali.' });
  }

  const m = voterStatus(status);

  if (status === 'WAITING_VERIFICATION' || status === 'REMOTE_SUBMITTED' || status === 'REJECTED') {
    return res.json({
      status,
      message: m.message,
      student: {
        fullName: r.student_name,
        maskedNim: r.masked_nim,
        nim,
        prodi: r.prodi_name,
        semester: r.semester_no ?? 0,
        className: r.class_label ?? '-',
        verificationStatus: status === 'WAITING_VERIFICATION' ? 'UNVERIFIED' : status === 'REJECTED' ? 'REJECTED' : 'REMOTE_PENDING',
      },
    });
  }

  if (status !== 'OK') {
    return res.status(m.http).json({ status, message: m.message, canCorrect: ['NOT_FOUND', 'NOT_ELIGIBLE'].includes(status), maskedNim: nim.length >= 8 ? maskNim(nim) : undefined });
  }

  const ttl = Math.max(30, Math.floor((new Date(r.session_expires_at).getTime() - Date.now()) / 1000));
  setCookie(res, VOTER_COOKIE, r.session_token, ttl);
  res.json({
    status: 'OK',
    expiresAt: r.session_expires_at,
    student: { fullName: r.student_name, maskedNim: r.masked_nim, prodi: r.prodi_name, semester: r.semester_no ?? 0, className: r.class_label ?? '-' },
  });
}));

/**
 * Cek status verifikasi (dipakai halaman "menunggu verifikasi"). Hanya butuh NIM, jadi balasannya sengaja minim:
 * tidak ada alasan pengajuan (mis. sakit), alasan penolakan, atau nama bagi NIM yang sudah memilih / tidak berhak.
 * Batas laju dinaikkan ke 300 req/menit untuk mengakomodasi banyak mahasiswa dalam satu IP NAT kampus (Wi-Fi Polmed).
 */
voterRouter.post('/auth/check-status', rateLimit({ windowMs: 60_000, max: 300, message: 'Terlalu sering memeriksa status.' }), ah(async (req, res) => {
  const nim = str(req.body?.nim, 20) ?? '';
  if (!nim || !/^\d{8,12}$/.test(nim)) {
    return res.status(400).json({ status: 'INVALID_FORMAT', message: voterStatus('INVALID_FORMAT').message });
  }
  const el = await currentElection();
  const [r] = await rows(voterPool, 'SELECT * FROM api.check_voter_status($1::uuid, $2)', [el.election_id, nim]);
  if (!r || r.status_code === 'NOT_FOUND') {
    return res.status(404).json({ status: 'NOT_FOUND', message: voterStatus('NOT_FOUND').message });
  }
  const status: string = r.status_code;
  const m = voterStatus(status);
  if (!['UNVERIFIED', 'REMOTE_SUBMITTED', 'REJECTED', 'VERIFIED'].includes(status)) {
    return res.json({ status, message: m.message, student: { maskedNim: r.masked_nim ?? maskNim(nim) } });
  }
  res.json({
    status,
    message: m.message,
    student: {
      fullName: r.student_name,
      maskedNim: r.masked_nim,
      department: r.department_name ?? '',
      prodi: r.prodi_name ?? '',
      className: r.class_name ?? '-',
      semester: r.semester_no ?? 0,
      verificationStatus: r.verification_status,
      verificationMethod: r.verification_method,
      classSessionStatus: r.class_session_status ?? 'NOT_STARTED',
    },
  });
}));

/** Pengajuan verifikasi susulan / jarak jauh (magang, sakit, luar kampus, daring, lainnya). Keputusan ada pada KPUM. */
voterRouter.post('/voter/remote-request', rateLimit({ windowMs: 60_000, max: 10, message: 'Terlalu banyak permintaan pengajuan.' }), ah(async (req, res) => {
  const nim = str(req.body?.nim, 20) ?? '';
  const category = (str(req.body?.category, 30) ?? '').toUpperCase();
  const reason = str(req.body?.reason, 1000) ?? '';
  const evidenceUrl = str(req.body?.evidenceUrl, 2000) ?? null;

  if (!/^\d{8,12}$/.test(nim)) return res.status(400).json({ status: 'INVALID', message: 'NIM tidak valid.' });

  const el = await currentElection();
  const [r] = await rows(voterPool, 'SELECT api.submit_remote_verification($1::uuid, $2, $3, $4, $5) AS code', [
    el.election_id, nim, category, reason.trim(), evidenceUrl,
  ]);
  const code: string = r?.code ?? 'ERROR';
  const m = remoteStatus(code);
  if (code !== 'OK') return res.status(m.http).json({ status: code, message: m.message });
  res.json({ status: 'OK', message: m.message });
}));

voterRouter.post('/auth/logout', ah(async (req, res) => {
  const token = readCookies(req)[VOTER_COOKIE];
  if (token) await voterPool.query('SELECT api.logout($1)', [token]);
  clearCookie(res, VOTER_COOKIE);
  res.json({ status: 'OK' });
}));

/** Kirim suara -> api.cast_vote (satu transaksi atomik di database). */
voterRouter.post('/vote/cast', ah(async (req, res) => {
  const ticketId = req.body?.ticketId;
  if (!isUuid(ticketId)) return res.status(400).json({ status: 'INVALID_CANDIDATE', message: voterStatus('INVALID_CANDIDATE').message });
  const token = readCookies(req)[VOTER_COOKIE];
  if (!token) return res.status(401).json({ status: 'SESSION_INVALID', message: voterStatus('SESSION_INVALID').message });

  let r: any;
  let status: string = 'SESSION_INVALID';
  try {
    const resRows = await rows(voterPool, 'SELECT * FROM api.cast_vote($1, $2::uuid)', [token, ticketId]);
    r = resRows[0];
    status = r?.status_code ?? 'SESSION_INVALID';
  } catch (err: any) {
    console.warn('[voter:cast] Query PostgreSQL gagal, mencoba fallback mock:', err.message);
  }

  // Fallback demo cast jika sesi dibuat via mock atau PostgreSQL invalid (HANYA NON-PRODUKSI)
  if (!config.isProd && (!r || status === 'SESSION_INVALID')) {
    const mockRes = await mockDbQuery('SELECT * FROM api.cast_vote($1, $2::uuid)', [token, ticketId]);
    if (mockRes?.[0]?.status_code === 'OK') {
      clearCookie(res, VOTER_COOKIE);
      return res.json({ status: 'OK', receiptCode: mockRes[0].receipt_code, votedAt: new Date().toISOString() });
    }
  }

  if (config.isProd && !r) {
    return res.status(503).json({ status: 'DATABASE_ERROR', message: 'Layanan kotak suara sedang mengalami kendala. Silakan coba kembali.' });
  }

  if (status !== 'OK') {
    if (status !== 'INVALID_CANDIDATE') clearCookie(res, VOTER_COOKIE);
    const m = voterStatus(status);
    return res.status(m.http).json({ status, message: m.message });
  }
  clearCookie(res, VOTER_COOKIE); // sesi selesai
  res.json({ status: 'OK', receiptCode: r.receipt_code, votedAt: new Date().toISOString() });
}));

/** Cek tanda terima. POST agar kode tidak tercatat di URL/log. Hanya membuktikan surat suara ada, tanpa pilihan. */
voterRouter.post('/vote/receipt/verify', rateLimit({ windowMs: 60_000, max: 30, message: 'Terlalu banyak pengecekan.' }), ah(async (req, res) => {
  const receipt = str(req.body?.receipt, 32);
  if (!receipt) return res.status(400).json({ status: 'INVALID', message: 'Kode tanda terima wajib diisi.' });
  const el = await currentElection();
  const [r] = await rows(voterPool, 'SELECT api.verify_receipt($1::uuid, $2) AS ok', [el.election_id, receipt]);
  const found = !!r?.ok || mockStore.ballots.some((b) => b.receiptCode.toUpperCase() === receipt.toUpperCase());
  res.json({ status: 'OK', found });
}));
