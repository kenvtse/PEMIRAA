import { Router } from 'express';
import { config } from '../config';
import { rows, staffPool } from '../db';
import { currentElection, invalidateElectionCache, setDemoStatusOverride } from '../election';
import { ANN_CAT_REVERSE, mapAnomaly, mapAudit, mapCandidate, mapHourly, mapProdi, mapStats, mapVoter } from '../mappers';
import {
  clearStaffCookie, isUuid, issueStaffCookie, rateLimit, readStaff, requireStaff, resetDeptLockoutForDepartment, staffOf, str,
} from '../security';
import type { NextFunction, Request, Response } from 'express';
import { ah, staffHttp } from './util';

export const staffRouter = Router();

const loginLimiter = rateLimit({ windowMs: 60_000, max: 10, message: 'Terlalu banyak percobaan login petugas. Coba lagi 1 menit lagi.' });

const send = (res: any, code: string, extra: Record<string, unknown> = {}, message?: string) =>
  res.status(staffHttp(code)).json({ status: code, ...(message ? { message } : {}), ...extra });

/** Pembatas peran tingkat rute (lapis tambahan; izin per-aksi tetap dicek lagi di fungsi database). */
const onlyRole = (...roles: ('kpum' | 'bawasra' | 'admin')[]) => (req: Request, res: Response, next: NextFunction) => {
  const userRole = staffOf(req).role;
  if (roles.includes(userRole) || userRole === 'admin') return next();
  return res.status(403).json({ status: 'FORBIDDEN', message: 'Akun Anda tidak berwenang untuk fitur ini.' });
};

// ===================== Autentikasi petugas =====================
staffRouter.post('/staff/login', loginLimiter, ah(async (req, res) => {
  const username = str(req.body?.username, 64);
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!username || !password || password.length > 200) {
    return res.status(400).json({ status: 'INVALID', message: 'Username dan kata sandi wajib diisi.' });
  }
  const [r] = await rows(staffPool, 'SELECT * FROM api.staff_login($1, $2)', [username, password]);
  const code: string = r?.status_code ?? 'INVALID';
  if (code === 'LOCKED') return res.status(423).json({ status: 'LOCKED', message: 'Akun dikunci sementara karena terlalu banyak percobaan. Coba lagi dalam beberapa menit.' });
  if (code !== 'OK') return res.status(401).json({ status: 'INVALID', message: 'Username atau kata sandi salah.' });

  if (r.mfa_required) {
    return res.status(501).json({ status: 'MFA_NOT_SUPPORTED', message: 'Akun ini mewajibkan MFA, yang belum didukung aplikasi. Hubungi administrator.' });
  }
  const roles: string[] = r.roles ?? [];
  const role = roles.some((x) => x.startsWith('ADMIN'))
    ? 'admin'
    : roles.some((x) => x.startsWith('KPUM'))
    ? 'kpum'
    : roles.includes('BAWASRA')
    ? 'bawasra'
    : null;
  if (!role) {
    return res.status(403).json({ status: 'NO_PANEL', message: 'Akun ini tidak memiliki akses ke panel BAWASRA/KPUM.' });
  }
  issueStaffCookie(res, { uid: r.user_id, username: username.toLowerCase(), fullName: r.full_name, title: r.title ?? null, role });
  res.json({ status: 'OK', user: { username: username.toLowerCase(), fullName: r.full_name, title: r.title ?? '', role } });
}));

staffRouter.get('/staff/me', (req, res) => {
  const s = readStaff(req);
  if (!s) return res.status(401).json({ status: 'UNAUTHENTICATED' });
  res.json({ status: 'OK', user: { username: s.username, fullName: s.fullName, title: s.title ?? '', role: s.role } });
});

staffRouter.post('/staff/logout', (req, res) => {
  clearStaffCookie(res, req);
  res.json({ status: 'OK' });
});

// Semua rute di bawah ini wajib login petugas. Izin per-aksi tetap dicek lagi di dalam fungsi database.
staffRouter.use('/staff', requireStaff);
staffRouter.use('/bawasra', requireStaff);
staffRouter.use('/kpum', requireStaff);

// ===================== Data bersama BAWASRA & KPUM =====================
staffRouter.get('/staff/overview', ah(async (_req, res) => {
  const el = await currentElection();
  const [t] = await rows(staffPool, 'SELECT * FROM api.v_turnout WHERE election_id = $1::uuid', [el.election_id]);
  const [prodi, hourly] = await Promise.all([
    rows(staffPool, 'SELECT * FROM api.v_turnout_by_prodi WHERE election_id = $1::uuid ORDER BY prodi', [el.election_id]),
    rows(staffPool, 'SELECT * FROM api.v_turnout_hourly WHERE election_id = $1::uuid', [el.election_id]),
  ]);
  res.json({
    election: { id: el.election_id, name: el.name, status: el.status, startAt: el.start_at, endAt: el.end_at },
    stats: mapStats(t, el),
    prodi: mapProdi(prodi),
    hourly: mapHourly(hourly),
  });
}));

staffRouter.get('/staff/voters', ah(async (req, res) => {
  const el = await currentElection();
  const q = typeof req.query.q === 'string' ? req.query.q.slice(0, 60) : null;
  const limit = Math.min(500, Math.max(1, Number(req.query.limit) || 200));
  const r = await rows(staffPool, 'SELECT * FROM api.search_voters($1::uuid, $2::uuid, $3, $4)', [staffOf(req).uid, el.election_id, q, limit]);
  res.json({ voters: r.map(mapVoter) });
}));

staffRouter.get('/staff/audit', ah(async (req, res) => {
  const r = await rows(staffPool, 'SELECT * FROM api.list_audit_logs($1::uuid, $2)', [staffOf(req).uid, Math.min(500, Number(req.query.limit) || 100)]);
  res.json({ logs: r.map(mapAudit) });
}));

staffRouter.get('/staff/anomalies', ah(async (req, res) => {
  const el = await currentElection();
  const r = await rows(staffPool, 'SELECT * FROM api.list_anomalies($1::uuid, $2::uuid)', [staffOf(req).uid, el.election_id]);
  res.json({ anomalies: r.map(mapAnomaly) });
}));

staffRouter.get('/staff/candidates', ah(async (_req, res) => {
  const el = await currentElection();
  const r = await rows(staffPool, 'SELECT * FROM api.v_candidates_detail WHERE election_id = $1::uuid ORDER BY ticket_number', [el.election_id]);
  res.json({ candidates: r.map(mapCandidate) });
}));

// ===================== BAWASRA =====================
staffRouter.get('/bawasra/classes', ah(async (_req, res) => {
  const r = await rows(staffPool, 'SELECT class_id, prodi, class_name, semester FROM api.v_classes ORDER BY prodi, class_name');
  res.json({ classes: r.map((c) => ({ id: c.class_id, prodi: c.prodi, className: c.class_name, semester: c.semester })) });
}));

staffRouter.get('/bawasra/class-progress', ah(async (_req, res) => {
  const el = await currentElection();
  const r = await rows(staffPool, 'SELECT * FROM api.v_class_progress WHERE election_id = $1::uuid ORDER BY prodi, class_name', [el.election_id]);
  res.json({ classes: r.map((c) => ({ prodi: c.prodi, className: c.class_name, total: Number(c.total), voted: Number(c.voted), inked: Number(c.inked) })) });
}));

staffRouter.get('/bawasra/ink-pending', ah(async (_req, res) => {
  const el = await currentElection();
  const r = await rows(staffPool, 'SELECT * FROM api.v_ink_pending WHERE election_id = $1::uuid ORDER BY participation_recorded_at LIMIT 500', [el.election_id]);
  res.json({ voters: r.map(mapVoter) });
}));

staffRouter.post('/bawasra/lookup', ah(async (req, res) => {
  const nim = str(req.body?.nim, 20);
  if (!nim) return res.status(400).json({ status: 'INVALID', message: 'NIM wajib diisi.' });
  const el = await currentElection();
  const [r] = await rows(staffPool, 'SELECT * FROM api.bawasra_lookup($1::uuid, $2::uuid, $3)', [staffOf(req).uid, el.election_id, nim]);
  const code = r?.status_code ?? 'NOT_FOUND';
  if (code !== 'OK') return send(res, code, {}, code === 'NOT_FOUND' ? 'NIM tidak ditemukan di DPT.' : 'Tidak berwenang.');
  res.json({
    status: 'OK',
    voter: { nim, fullName: r.full_name, className: r.class_label ?? '-', prodi: r.prodi_name, hasVoted: r.has_voted, inkMarked: r.ink_marked, hasActiveSession: r.has_active_session },
  });
}));

const INK_MSG: Record<string, string> = {
  OK: 'Tinta tercatat.',
  NOT_VOTED: 'Mahasiswa ini BELUM memilih. Jangan beri tinta.',
  ALREADY_MARKED: 'Mahasiswa ini sudah bertinta.',
  NOT_APPLICABLE_DARING: 'Kelas daring tidak diberi tinta.',
  NOT_FOUND: 'NIM tidak ditemukan.',
  FORBIDDEN: 'Tidak berwenang.',
};
staffRouter.post('/bawasra/ink', ah(async (req, res) => {
  const nim = str(req.body?.nim, 20);
  const sid = req.body?.supervisionSessionId;
  if (!nim || (sid != null && !isUuid(sid))) return res.status(400).json({ status: 'INVALID', message: 'Data tidak valid.' });
  const el = await currentElection();
  const [r] = await rows(staffPool, 'SELECT api.mark_ink($1::uuid, $2::uuid, $3, $4::uuid, $5) AS code', [staffOf(req).uid, el.election_id, nim, sid ?? null, str(req.body?.note, 200)]);
  send(res, r.code, {}, INK_MSG[r.code]);
}));

staffRouter.post('/bawasra/release', ah(async (req, res) => {
  const nim = str(req.body?.nim, 20);
  const reason = str(req.body?.reason, 300);
  if (!nim || !reason) return res.status(400).json({ status: 'INVALID', message: 'NIM dan alasan wajib diisi.' });
  const el = await currentElection();
  const [r] = await rows(staffPool, 'SELECT api.release_voter_session($1::uuid, $2::uuid, $3, $4) AS code', [staffOf(req).uid, el.election_id, nim, reason]);
  const msg: Record<string, string> = { OK: 'Sesi dilepas.', NO_ACTIVE_SESSION: 'Tidak ada sesi aktif untuk NIM ini.', REASON_REQUIRED: 'Alasan minimal 5 karakter.', FORBIDDEN: 'Tidak berwenang.' };
  send(res, r.code, {}, msg[r.code]);
}));


staffRouter.post('/bawasra/sessions', ah(async (req, res) => {
  const { classId, mode } = req.body ?? {};
  if (!isUuid(classId) || !['LURING', 'DARING'].includes(mode)) return res.status(400).json({ status: 'INVALID', message: 'Kelas dan mode wajib dipilih.' });
  const el = await currentElection();
  const [r] = await rows(staffPool, 'SELECT * FROM api.start_supervision_session($1::uuid, $2::uuid, $3::uuid, $4, $5)', [staffOf(req).uid, el.election_id, classId, mode, str(req.body?.location, 120)]);
  // Kode sesi hanya ditampilkan SEKALI
  send(res, r.status_code, r.status_code === 'OK' ? { sessionId: r.supervision_session_id, sessionCode: r.session_code } : {});
}));

staffRouter.post('/bawasra/sessions/:id/close', ah(async (req, res) => {
  if (!isUuid(req.params.id)) return res.status(400).json({ status: 'INVALID' });
  const [r] = await rows(staffPool, 'SELECT api.close_supervision_session($1::uuid, $2::uuid, $3) AS code', [staffOf(req).uid, req.params.id, str(req.body?.notes, 300)]);
  send(res, r.code);
}));

staffRouter.post('/bawasra/anomalies/:id/finding', ah(async (req, res) => {
  const note = str(req.body?.note, 1000);
  if (!isUuid(req.params.id) || !note) return res.status(400).json({ status: 'INVALID', message: 'Catatan temuan wajib diisi.' });
  const [r] = await rows(staffPool, 'SELECT api.record_anomaly_finding($1::uuid, $2::uuid, $3) AS code', [staffOf(req).uid, req.params.id, note]);
  send(res, r.code, {}, r.code === 'NOTE_REQUIRED' ? 'Catatan minimal 5 karakter.' : undefined);
}));

// ===================== KPUM =====================
staffRouter.post('/kpum/election/status', ah(async (req, res) => {
  const next = req.body?.status;
  if (!['DRAFT', 'PUBLISHED', 'SCHEDULED', 'OPEN', 'CLOSED'].includes(next)) return res.status(400).json({ status: 'INVALID', message: 'Status tidak valid.' });
  const el = await currentElection();
  const [r] = await rows(staffPool, 'SELECT api.set_election_status($1::uuid, $2::uuid, $3) AS code', [staffOf(req).uid, el.election_id, next]);
  invalidateElectionCache();
  const msg: Record<string, string> = {
    DPT_NOT_FROZEN: 'DPT harus dibekukan lebih dulu.',
    NEED_AT_LEAST_2_PUBLISHED_TICKETS: 'Minimal 2 paslon berstatus dipublikasikan.',
  };
  send(res, r.code, {}, msg[r.code]);
}));


staffRouter.post('/kpum/dpt/freeze', ah(async (req, res) => {
  const el = await currentElection();
  const [r] = await rows(staffPool, 'SELECT api.freeze_dpt($1::uuid, $2::uuid) AS code', [staffOf(req).uid, el.election_id]);
  send(res, r.code === 'ALREADY_FROZEN_OR_NOT_FOUND' ? 'ALREADY_FROZEN' : r.code);
}));

/** Tahap 1: unggah baris DPT (JSON) -> staging -> validasi. Mengembalikan ringkasan dan 20 baris ditolak pertama. */
staffRouter.post('/kpum/dpt/import', ah(async (req, res) => {
  const data = req.body?.rows;
  if (!Array.isArray(data) || data.length === 0 || data.length > 30000) return res.status(400).json({ status: 'INVALID', message: 'Berisi 1–30.000 baris.' });
  const el = await currentElection();
  const actor = staffOf(req).uid;
  const [st] = await rows(staffPool, 'SELECT * FROM api.stage_dpt_import($1::uuid, $2::uuid, $3, $4::jsonb)', [actor, el.election_id, str(req.body?.filename, 200) ?? 'import.json', JSON.stringify(data)]);
  if (st.status_code !== 'OK') return send(res, st.status_code);
  const [v] = await rows(staffPool, 'SELECT api.validate_dpt_import($1::uuid, $2::uuid) AS code', [actor, st.batch_id]);
  if (v.code !== 'OK') return send(res, v.code);
  const [sum] = await rows(staffPool, 'SELECT api.dpt_import_summary($1::uuid, $2::uuid) AS s', [actor, st.batch_id]);
  const s = sum.s;
  res.json({ status: 'OK', batchId: st.batch_id, total: s.total, valid: s.valid, rejected: s.rejected, rejectedSample: s.rejected_sample });
}));

staffRouter.post('/kpum/dpt/import/:id/commit', ah(async (req, res) => {
  if (!isUuid(req.params.id)) return res.status(400).json({ status: 'INVALID' });
  const [r] = await rows(staffPool, 'SELECT api.commit_dpt_import($1::uuid, $2::uuid) AS code', [staffOf(req).uid, req.params.id]);
  const msg: Record<string, string> = { NOT_VALIDATED: 'Batch belum divalidasi.', DPT_FROZEN: 'DPT sudah dibekukan; gunakan perubahan DPT 2-orang.' };
  send(res, r.code, {}, msg[r.code]);
}));


staffRouter.post('/kpum/dpt/changes', ah(async (req, res) => {
  const nim = str(req.body?.nim, 20);
  const newStatus = req.body?.newStatus;
  const reason = str(req.body?.reason, 300);
  if (!nim || !reason || !['ELIGIBLE', 'INELIGIBLE', 'SUSPENDED', 'PENDING_REVIEW'].includes(newStatus)) return res.status(400).json({ status: 'INVALID', message: 'Data tidak valid.' });
  const el = await currentElection();
  const [r] = await rows(staffPool, 'SELECT * FROM api.request_dpt_change($1::uuid, $2::uuid, $3, $4, $5)', [staffOf(req).uid, el.election_id, nim, newStatus, reason]);
  send(res, r.status_code, r.status_code === 'OK' ? { requestId: r.request_id } : {});
}));

staffRouter.post('/kpum/dpt/changes/:id/approve', ah(async (req, res) => {
  if (!isUuid(req.params.id)) return res.status(400).json({ status: 'INVALID' });
  const [r] = await rows(staffPool, 'SELECT api.approve_dpt_change($1::uuid, $2::uuid) AS code', [staffOf(req).uid, req.params.id]);
  send(res, r.code, {}, r.code === 'SELF_APPROVAL_NOT_ALLOWED' ? 'Persetujuan harus dari petugas lain.' : undefined);
}));

staffRouter.post('/kpum/announcements', ah(async (req, res) => {
  const { title, content } = req.body ?? {};
  const category = ANN_CAT_REVERSE[req.body?.category] ?? req.body?.category;
  const t = str(title, 200), c = str(content, 5000);
  if (!t || !c) return res.status(400).json({ status: 'INVALID', message: 'Judul dan isi wajib diisi.' });
  const el = await currentElection();
  const [r] = await rows(staffPool, 'SELECT * FROM api.create_announcement($1::uuid, $2::uuid, $3, $4, $5, $6, $7)', [staffOf(req).uid, el.election_id, t, category, str(req.body?.summary, 500), c, !!req.body?.isImportant]);
  send(res, r.status_code, r.status_code === 'OK' ? { announcementId: r.announcement_id } : {});
}));

staffRouter.get('/kpum/tally', ah(async (_req, res) => {
  const el = await currentElection();
  const r = await rows(staffPool, 'SELECT * FROM api.v_tally_runs WHERE election_id = $1::uuid ORDER BY started_at DESC', [el.election_id]);
  res.json({ runs: r.map((x) => ({ id: x.tally_run_id, status: x.status, totalBallots: x.total_ballots, totalVoted: x.total_voted, reconciled: x.reconciled, resultHash: x.result_hash, startedAt: x.started_at, certifiedAt: x.certified_at })) });
}));

staffRouter.post('/kpum/tally/run', ah(async (req, res) => {
  const el = await currentElection();
  const [r] = await rows(staffPool, 'SELECT * FROM api.run_tally($1::uuid, $2::uuid)', [staffOf(req).uid, el.election_id]);
  invalidateElectionCache();
  send(res, r.status_code, r.status_code === 'OK' ? { tallyRunId: r.tally_run_id, totalBallots: r.total_ballots, totalVoted: r.total_voted, reconciled: r.reconciled, resultHash: r.result_hash } : {},
    r.status_code === 'ELECTION_NOT_CLOSED' ? 'Pemilihan harus ditutup sebelum rekapitulasi.' : undefined);
}));

staffRouter.post('/kpum/tally/:id/certify', ah(async (req, res) => {
  if (!isUuid(req.params.id)) return res.status(400).json({ status: 'INVALID' });
  const el = await currentElection();
  const [r] = await rows(staffPool, 'SELECT api.certify_results($1::uuid, $2::uuid, $3::uuid) AS code', [staffOf(req).uid, el.election_id, req.params.id]);
  if (r?.code === 'OK') {
    if (!config.isProd) {
      setDemoStatusOverride('CERTIFIED');
    }
  }
  invalidateElectionCache();
  const msg: Record<string, string> = {
    NOT_RECONCILED: 'Jumlah surat suara tidak sama dengan jumlah pemilih. Selidiki dulu.',
    SELF_CERTIFICATION_NOT_ALLOWED: 'Pengesahan harus dilakukan petugas yang berbeda dari penjalan rekap.',
  };
  send(res, r.code, {}, msg[r.code]);
}));

// ===================== KPUM Pengelolaan Token Hasil Per Jurusan =====================
staffRouter.get('/kpum/department-tokens', onlyRole('kpum'), ah(async (req, res) => {
  const el = await currentElection();
  try {
    const r = await rows(staffPool, 'SELECT * FROM api.list_department_tokens($1::uuid, $2::uuid)', [staffOf(req).uid, el.election_id]);
    res.json({
      tokens: r.map((t) => ({
        id: t.token_id,
        departmentId: t.department_id,
        departmentCode: t.department_code,
        departmentName: t.department_name,
        status: t.status,
        issuedAt: t.issued_at,
        expiresAt: t.expires_at,
        failedAttempts: Number(t.failed_attempts || 0),
        lockedUntil: t.locked_until,
        lastUsedAt: t.last_used_at,
        revocationReason: t.revocation_reason,
        revokedAt: t.revoked_at,
      })),
    });
  } catch (err: any) {
    if (err.code === '42501' || err.message?.includes('FORBIDDEN') || err.message?.includes('permission denied')) {
      return res.status(403).json({ status: 'FORBIDDEN', message: 'Hanya Ketua KPUM atau Administrator yang berwenang untuk mengelola token jurusan.' });
    }
    throw err;
  }
}));

staffRouter.post('/kpum/department-tokens/issue', onlyRole('kpum'), ah(async (req, res) => {
  const el = await currentElection();
  try {
    const r = await rows(staffPool, 'SELECT * FROM api.issue_department_tokens($1::uuid, $2::uuid)', [staffOf(req).uid, el.election_id]);
    res.json({
      status: 'OK',
      tokens: r.map((t) => ({
        departmentId: t.department_id,
        departmentCode: t.department_code,
        departmentName: t.department_name,
        tokenPrefix: t.token_prefix,
        token: t.token,
        expiresAt: t.expires_at,
      })),
      message: 'Token ruang hasil jurusan berhasil diterbitkan. Simpan dan cetak lembar token untuk dimasukkan ke amplop tersegel saksi.',
    });
  } catch (err: any) {
    if (err.code === '42501' || err.message?.includes('FORBIDDEN') || err.message?.includes('permission denied')) {
      return res.status(403).json({ status: 'FORBIDDEN', message: 'Hanya Ketua KPUM yang berwenang untuk menerbitkan token jurusan.' });
    }
    if (err.message?.includes('SELF_ISSUANCE_NOT_ALLOWED')) {
      return res.status(403).json({ status: 'SELF_ISSUANCE_NOT_ALLOWED', message: 'Penerbit token jurusan tidak boleh sama dengan petugas yang menjalankan rekapitulasi.' });
    }
    if (err.message?.includes('NOT_CERTIFIED')) {
      return res.status(400).json({ status: 'NOT_CERTIFIED', message: 'Token jurusan hanya dapat diterbitkan setelah hasil pemilihan disahkan (status CERTIFIED).' });
    }
    throw err;
  }
}));

staffRouter.post('/kpum/department-tokens/:id/revoke', onlyRole('kpum'), ah(async (req, res) => {
  if (!isUuid(req.params.id)) return res.status(400).json({ status: 'INVALID' });
  const reason = str(req.body?.reason, 500);
  if (!reason || reason.length < 5) {
    return res.status(400).json({ status: 'INVALID_REASON', message: 'Alasan pencabutan token wajib diisi (minimal 5 karakter).' });
  }
  try {
    const [r] = await rows(staffPool, 'SELECT api.revoke_department_token($1::uuid, $2::uuid, $3) AS code', [staffOf(req).uid, req.params.id, reason]);
    send(res, r.code, {}, r.code === 'OK' ? 'Token jurusan berhasil dicabut.' : undefined);
  } catch (err: any) {
    if (err.code === '42501' || err.message?.includes('FORBIDDEN') || err.message?.includes('permission denied')) {
      return res.status(403).json({ status: 'FORBIDDEN', message: 'Hanya Ketua KPUM yang berwenang untuk mencabut token jurusan.' });
    }
    throw err;
  }
}));

staffRouter.post('/kpum/department-tokens/reissue', onlyRole('kpum'), ah(async (req, res) => {
  const departmentId = req.body?.departmentId;
  if (!isUuid(departmentId)) return res.status(400).json({ status: 'INVALID', message: 'Department ID tidak valid.' });
  const el = await currentElection();
  try {
    const r = await rows(staffPool, 'SELECT * FROM api.reissue_department_token($1::uuid, $2::uuid, $3::uuid)', [staffOf(req).uid, el.election_id, departmentId]);
    const first = r[0];
    res.json({
      status: 'OK',
      token: {
        tokenId: first.token_id,
        departmentCode: first.department_code,
        departmentName: first.department_name,
        token: first.token,
        expiresAt: first.expires_at,
      },
      message: `Token untuk jurusan ${first.department_name} berhasil diterbitkan ulang.`,
    });
  } catch (err: any) {
    if (err.code === '42501' || err.message?.includes('FORBIDDEN') || err.message?.includes('permission denied')) {
      return res.status(403).json({ status: 'FORBIDDEN', message: 'Hanya Ketua KPUM yang berwenang untuk menerbitkan ulang token jurusan.' });
    }
    if (err.message?.includes('NOT_CERTIFIED')) {
      return res.status(400).json({ status: 'NOT_CERTIFIED', message: 'Hasil pemilihan belum disahkan.' });
    }
    throw err;
  }
}));

staffRouter.post('/kpum/department-tokens/:id/unlock', onlyRole('kpum'), ah(async (req, res) => {
  if (!isUuid(req.params.id)) return res.status(400).json({ status: 'INVALID' });
  try {
    const [r] = await rows(staffPool, 'SELECT api.unlock_department_tokens($1::uuid, $2::uuid) AS code', [
      staffOf(req).uid, req.params.id,
    ]);
    const code = r?.code ?? 'ERROR';
    if (code === 'OK') {
      const [t] = await rows(staffPool, 'SELECT d.code FROM core.departments d LEFT JOIN core.department_access_tokens dt ON d.id = dt.department_id WHERE dt.id = $1::uuid OR d.id = $1::uuid LIMIT 1', [req.params.id]);
      if (t?.code) {
        resetDeptLockoutForDepartment(t.code);
      }
    }
    const msg: Record<string, string> = {
      OK: 'Kunci token jurusan berhasil dibuka kembali.',
      NOT_LOCKED: 'Token tidak sedang dalam kondisi terkunci.',
      FORBIDDEN: 'Hanya Ketua KPUM atau Administrator yang berwenang membuka kunci token.',
    };
    send(res, code, {}, msg[code]);
  } catch (err: any) {
    if (err.code === '42501' || err.message?.includes('FORBIDDEN') || err.message?.includes('permission denied')) {
      return res.status(403).json({ status: 'FORBIDDEN', message: 'Hanya Ketua KPUM atau Administrator yang berwenang membuka kunci token.' });
    }
    throw err;
  }
}));



// ===================== KPUM Navigasi Bertingkat & Verifikasi =====================
staffRouter.get(['/kpum/hierarchy/departments', '/staff/hierarchy/departments'], ah(async (_req, res) => {
  const el = await currentElection();
  const r = await rows(staffPool, 'SELECT * FROM api.v_departments_summary WHERE election_id = $1::uuid', [el.election_id]);
  res.json({
    departments: r.map((d) => ({
      id: d.department_id,
      name: d.department_name,
      prodiCount: Number(d.prodi_count),
      classCount: Number(d.class_count),
      totalDpt: Number(d.total_dpt),
      verifiedCount: Number(d.verified_count),
      votedCount: Number(d.voted_count),
      unvotedCount: Number(d.unvoted_count),
      unverifiedCount: Number(d.unverified_count),
      participationPct: Number(d.participation_pct),
    })),
  });
}));

staffRouter.get(['/kpum/hierarchy/prodi', '/staff/hierarchy/prodi'], ah(async (req, res) => {
  const deptId = req.query.departmentId;
  const el = await currentElection();
  const sql = isUuid(deptId)
    ? 'SELECT * FROM api.v_prodi_hierarchy WHERE election_id = $1::uuid AND department_id = $2::uuid'
    : 'SELECT * FROM api.v_prodi_hierarchy WHERE election_id = $1::uuid';
  const params = isUuid(deptId) ? [el.election_id, deptId] : [el.election_id];
  const r = await rows(staffPool, sql, params);
  res.json({
    prodi: r.map((p) => ({
      id: p.prodi_id,
      departmentId: p.department_id,
      departmentName: p.department_name,
      code: p.prodi_code,
      name: p.prodi_name,
      level: p.level,
      classCount: Number(p.class_count),
      totalDpt: Number(p.total_dpt),
      verifiedCount: Number(p.verified_count),
      votedCount: Number(p.voted_count),
      unvotedCount: Number(p.unvoted_count),
      unverifiedCount: Number(p.unverified_count),
      remotePendingCount: Number(p.remote_pending_count),
      participationPct: Number(p.participation_pct),
    })),
  });
}));

staffRouter.get(['/kpum/hierarchy/classes', '/staff/hierarchy/classes'], ah(async (req, res) => {
  const prodiId = req.query.prodiId;
  const deptId = req.query.departmentId;
  const el = await currentElection();
  let sql = 'SELECT * FROM api.v_class_hierarchy WHERE election_id = $1::uuid';
  const params: unknown[] = [el.election_id];
  if (isUuid(prodiId)) {
    sql += ' AND prodi_id = $2::uuid';
    params.push(prodiId);
  } else if (isUuid(deptId)) {
    sql += ' AND department_id = $2::uuid';
    params.push(deptId);
  }
  const r = await rows(staffPool, sql, params);
  res.json({
    classes: r.map((c) => ({
      id: c.class_id,
      departmentId: c.department_id,
      departmentName: c.department_name,
      prodiId: c.prodi_id,
      prodiName: c.prodi_name,
      prodiCode: c.prodi_code,
      className: c.class_name,
      semester: c.semester,
      totalDpt: Number(c.total_dpt),
      verifiedCount: Number(c.verified_count),
      votedCount: Number(c.voted_count),
      unvotedCount: Number(c.unvoted_count),
      unverifiedCount: Number(c.unverified_count),
      remotePendingCount: Number(c.remote_pending_count),
      sessionStatus: c.session_status,
      sessionId: c.session_id,
      sessionMode: c.session_mode,
      sessionOpenedAt: c.session_opened_at,
      sessionClosedAt: c.session_closed_at,
    })),
  });
}));

staffRouter.get(['/kpum/classes/:id/students', '/staff/classes/:id/students'], ah(async (req, res) => {
  if (!isUuid(req.params.id)) return res.status(400).json({ status: 'INVALID' });
  const el = await currentElection();
  const r = await rows(staffPool, 'SELECT * FROM api.get_class_students($1::uuid, $2::uuid, $3::uuid)', [
    staffOf(req).uid, el.election_id, req.params.id,
  ]);
  res.json({
    students: r.map((s) => ({
      id: s.student_id,
      nim: s.nim,
      fullName: s.full_name,
      studentStatus: s.student_status,
      eligibilityStatus: s.eligibility_status,
      verificationStatus: s.verification_status,
      verificationMethod: s.verification_method,
      verifiedAt: s.verified_at,
      participationStatus: s.participation_status,
      participationRecordedAt: s.participation_recorded_at,
      votedChannel: s.voted_channel,
      remoteReasonCategory: s.remote_reason_category,
      remoteReasonText: s.remote_reason_text,
      remoteEvidenceUrl: s.remote_evidence_url,
      remoteSubmittedAt: s.remote_submitted_at,
      rejectionReason: s.rejection_reason,
      inkMarked: s.ink_marked,
    })),
  });
}));

staffRouter.post('/kpum/verify-student', onlyRole('kpum'), ah(async (req, res) => {
  const nim = str(req.body?.nim, 20);
  const sessionId = req.body?.sessionId;
  if (!nim || (sessionId != null && !isUuid(sessionId))) return res.status(400).json({ status: 'INVALID', message: 'NIM wajib diisi.' });
  const el = await currentElection();
  const [r] = await rows(staffPool, 'SELECT api.verify_student_in_class($1::uuid, $2::uuid, $3, $4::uuid) AS code', [
    staffOf(req).uid, el.election_id, nim, sessionId ?? null,
  ]);
  const msg: Record<string, string> = {
    OK: 'Identitas mahasiswa berhasil diverifikasi.',
    NOT_FOUND: 'NIM tidak terdaftar di DPT.',
    ALREADY_VOTED: 'Mahasiswa sudah memberikan suara.',
    ALREADY_VERIFIED: 'Mahasiswa ini sudah diverifikasi sebelumnya.',
    NOT_ELIGIBLE: 'Mahasiswa tidak memenuhi syarat hak pilih.',
    SESSION_NOT_FOUND: 'Sesi kelas tidak ditemukan.',
    SESSION_CLOSED: 'Sesi kelas sudah ditutup. Buka sesi baru untuk memverifikasi.',
    WRONG_CLASS: 'Mahasiswa ini bukan anggota kelas pada sesi yang sedang berlangsung.',
    FORBIDDEN: 'Tidak memiliki wewenang verifikasi.',
  };
  send(res, r.code, {}, msg[r.code]);
}));


staffRouter.get('/kpum/remote-requests', onlyRole('kpum'), ah(async (_req, res) => {
  const el = await currentElection();
  const r = await rows(staffPool, 'SELECT * FROM api.v_remote_requests WHERE election_id = $1::uuid', [el.election_id]);
  res.json({
    requests: r.map((x) => ({
      eligibilityId: x.eligibility_id,
      studentId: x.student_id,
      nim: x.nim,
      fullName: x.full_name,
      departmentName: x.department_name,
      prodiName: x.prodi_name,
      className: x.class_name,
      verificationStatus: x.verification_status,
      category: x.remote_reason_category,
      reason: x.remote_reason_text,
      evidenceUrl: x.remote_evidence_url,
      submittedAt: x.remote_submitted_at,
      verifiedAt: x.verified_at,
      rejectionReason: x.rejection_reason,
      reviewerName: x.reviewer_name,
    })),
  });
}));

staffRouter.post('/kpum/candidates', onlyRole('kpum'), ah(async (req, res) => {
  const el = await currentElection();
  const b = req.body ?? {};
  const ticketNumber = Number(b.orderNumber ?? b.ticketNumber ?? b.candidateNumber);
  const ketuaName = str(b.chairpersonName ?? b.chairmanName ?? b.ketuaName, 100);
  if (!ticketNumber || !ketuaName) {
    return res.status(400).json({ status: 'INVALID', message: 'Nomor urut dan nama calon ketua wajib diisi.' });
  }

  const [r] = await rows(staffPool, 'SELECT * FROM api.create_candidate_ticket($1::uuid, $2::uuid, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)', [
    staffOf(req).uid,
    el.election_id,
    ticketNumber,
    str(b.tagline, 200) ?? '',
    str(b.photoUrl, 300) ?? '/images/paslon_01_pair_1793937823634.jpg',
    str(b.visionSummary, 300) ?? '',
    str(b.vision, 2000) ?? b.visionSummary ?? 'Visi Paslon',
    Array.isArray(b.missionSummary) ? b.missionSummary : (Array.isArray(b.missions) ? b.missions : []),
    Array.isArray(b.mission) ? b.mission : (Array.isArray(b.missions) ? b.missions : []),
    ketuaName,
    str(b.chairpersonProdi ?? b.chairmanProdi, 100) ?? '',
    Number(b.chairpersonSemester ?? b.chairmanSemester) || 5,
    str(b.chairpersonBio ?? b.chairmanBio, 500) ?? '',
    str(b.viceChairpersonName ?? b.viceChairmanName ?? b.wakilName, 100) ?? '',
    str(b.viceChairpersonProdi ?? b.viceChairmanProdi, 100) ?? '',
    Number(b.viceChairpersonSemester ?? b.viceChairmanSemester) || 5,
    str(b.viceChairpersonBio ?? b.viceChairmanBio, 500) ?? '',
  ]);

  if (r?.status_code !== 'OK') {
    return res.status(400).json({ status: r?.status_code ?? 'ERROR', message: 'Gagal menambahkan paslon.' });
  }
  res.json({ status: 'OK', ticketId: r.ticket_id, message: 'Paslon berhasil didaftarkan.' });
}));

staffRouter.post('/kpum/schedule', onlyRole('kpum'), ah(async (req, res) => {
  const el = await currentElection();
  const phases = req.body?.phases;
  if (!Array.isArray(phases)) {
    return res.status(400).json({ status: 'INVALID', message: 'Daftar tahapan jadwal tidak valid.' });
  }
  for (const ph of phases) {
    if (ph.id && ph.name) {
      await rows(staffPool, 'SELECT api.update_election_phase($1::uuid, $2::uuid, $3::uuid, $4, $5::timestamptz, $6::timestamptz, $7)', [
        staffOf(req).uid,
        el.election_id,
        ph.id,
        ph.name,
        ph.startDate || new Date().toISOString(),
        ph.endDate || new Date().toISOString(),
        ph.description || '',
      ]);
    }
  }
  res.json({ status: 'OK', message: 'Jadwal tahapan pemira berhasil diperbarui.' });
}));

staffRouter.get('/kpum/dpt/changes', onlyRole('kpum'), ah(async (req, res) => {
  const el = await currentElection();
  const r = await rows(staffPool, 'SELECT * FROM api.list_dpt_change_requests($1::uuid, $2::uuid)', [
    staffOf(req).uid, el.election_id,
  ]);
  res.json({
    changes: r.map((x: any) => ({
      id: x.request_id,
      eligibilityId: x.eligibility_id,
      nim: x.nim,
      fullName: x.full_name,
      prodiName: x.prodi_name,
      oldStatus: x.old_status,
      newStatus: x.new_status,
      reason: x.reason,
      status: x.status,
      requestedByName: x.requested_by_name,
      requestedAt: x.requested_at,
      decidedByName: x.decided_by_name,
      decidedAt: x.decided_at,
    })),
  });
}));

staffRouter.get('/staff/users', ah(async (req, res) => {
  const r = await rows(staffPool, 'SELECT * FROM api.list_staff_users($1::uuid)', [staffOf(req).uid]);
  res.json({
    users: r.map((u: any) => ({
      id: u.user_id,
      username: u.username,
      fullName: u.full_name,
      title: u.title,
      email: u.email,
      roles: u.roles,
      status: u.status,
    })),
  });
}));

staffRouter.post('/staff/users', onlyRole('kpum'), ah(async (req, res) => {
  const { username, fullName, title, email, role, password } = req.body ?? {};
  const u = str(username, 64);
  const fn = str(fullName, 120);
  const t = str(title, 100);
  const em = str(email, 120);
  const r = str(role, 50);
  const p = typeof password === 'string' ? password : '';
  if (!u || !fn || !r || !p) {
    return res.status(400).json({ status: 'INVALID', message: 'Username, nama lengkap, peran, dan kata sandi wajib diisi.' });
  }
  if (p.length < 8) {
    return res.status(400).json({ status: 'PASSWORD_TOO_SHORT', message: 'Kata sandi minimal 8 karakter.' });
  }
  try {
    const [resRow] = await rows(staffPool, 'SELECT * FROM api.create_staff_user($1::uuid, $2, $3, $4, $5, $6, $7)', [
      staffOf(req).uid, u, fn, t ?? '', em ?? null, r, p,
    ]);
    const code = resRow?.status_code ?? 'ERROR';
    const msg: Record<string, string> = {
      OK: 'Pengguna petugas berhasil dibuat.',
      USERNAME_EXISTS: 'Username sudah digunakan oleh akun lain.',
      FORBIDDEN: 'Hanya Ketua KPUM atau Administrator yang dapat membuat akun petugas.',
      PASSWORD_TOO_SHORT: 'Kata sandi minimal 8 karakter.',
    };
    send(res, code, resRow?.user_id ? { userId: resRow.user_id } : {}, msg[code]);
  } catch (err: any) {
    if (err.code === '42501' || err.message?.includes('FORBIDDEN') || err.message?.includes('permission denied')) {
      return res.status(403).json({ status: 'FORBIDDEN', message: 'Hanya Ketua KPUM atau Administrator yang berwenang.' });
    }
    throw err;
  }
}));

staffRouter.post('/staff/users/:id/unlock', onlyRole('kpum'), ah(async (req, res) => {
  if (!isUuid(req.params.id)) return res.status(400).json({ status: 'INVALID' });
  try {
    const [r] = await rows(staffPool, 'SELECT api.unlock_staff_user($1::uuid, $2::uuid) AS code', [
      staffOf(req).uid, req.params.id,
    ]);
    const code = r?.code ?? 'ERROR';
    const msg: Record<string, string> = {
      OK: 'Akun petugas berhasil dibuka kuncinya.',
      NOT_FOUND: 'Akun petugas tidak ditemukan.',
      FORBIDDEN: 'Hanya Ketua KPUM atau Administrator yang berwenang membuka kunci akun petugas.',
    };
    send(res, code, {}, msg[code]);
  } catch (err: any) {
    if (err.code === '42501' || err.message?.includes('FORBIDDEN') || err.message?.includes('permission denied')) {
      return res.status(403).json({ status: 'FORBIDDEN', message: 'Hanya Ketua KPUM atau Administrator yang berwenang.' });
    }
    throw err;
  }
}));

staffRouter.post('/staff/change-password', ah(async (req, res) => {
  const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
  const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
  if (!currentPassword || !newPassword) {
    return res.status(400).json({ status: 'INVALID', message: 'Kata sandi lama dan baru wajib diisi.' });
  }
  if (newPassword.length < 8) {
    return res.status(400).json({ status: 'PASSWORD_TOO_SHORT', message: 'Kata sandi baru minimal 8 karakter.' });
  }
  const [r] = await rows(staffPool, 'SELECT api.change_staff_password($1::uuid, $2, $3) AS code', [
    staffOf(req).uid, currentPassword, newPassword,
  ]);
  const code = r?.code ?? 'ERROR';
  const msg: Record<string, string> = {
    OK: 'Kata sandi berhasil diperbarui.',
    INVALID_CREDENTIALS: 'Kata sandi saat ini tidak sesuai.',
    PASSWORD_TOO_SHORT: 'Kata sandi baru minimal 8 karakter.',
    PASSWORD_TOO_SIMPLE: 'Kata sandi baru harus mengandung huruf besar, huruf kecil, dan angka.',
  };
  send(res, code, {}, msg[code]);
}));

staffRouter.post('/kpum/review-remote', onlyRole('kpum'), ah(async (req, res) => {
  const nim = str(req.body?.nim, 20);
  const decision = str(req.body?.decision, 10);
  const note = str(req.body?.note, 500);
  if (!nim || !['APPROVE', 'REJECT'].includes(decision?.toUpperCase() ?? '')) {
    return res.status(400).json({ status: 'INVALID', message: 'Keputusan wajib APPROVE atau REJECT.' });
  }
  const el = await currentElection();
  const [r] = await rows(staffPool, 'SELECT api.review_remote_verification($1::uuid, $2::uuid, $3, $4, $5) AS code', [
    staffOf(req).uid, el.election_id, nim, decision!.toUpperCase(), note ?? null,
  ]);
  const msg: Record<string, string> = {
    OK: decision!.toUpperCase() === 'APPROVE' ? 'Permohonan susulan disetujui. Mahasiswa dapat memilih.' : 'Permohonan susulan ditolak.',
    NOT_FOUND: 'NIM tidak ditemukan.',
    ALREADY_VOTED: 'Mahasiswa sudah memilih.',
    NOT_PENDING: 'Mahasiswa ini tidak sedang mengajukan verifikasi susulan (mungkin sudah diputuskan petugas lain).',
    NOT_ELIGIBLE: 'Mahasiswa tidak memenuhi syarat hak pilih.',
    NOTE_REQUIRED: decision!.toUpperCase() === 'APPROVE'
      ? 'Tuliskan dasar pemeriksaan identitas (minimal 5 karakter), mis. cara KPUM memastikan orangnya benar.'
      : 'Tuliskan alasan penolakan (minimal 5 karakter).',
    FORBIDDEN: 'Tidak memiliki izin meninjau permohonan.',
  };
  send(res, r.code, {}, msg[r.code]);
}));


staffRouter.post('/kpum/class-sessions/start', onlyRole('kpum'), ah(async (req, res) => {
  const { classId, mode } = req.body ?? {};
  if (!isUuid(classId) || !['LURING', 'DARING'].includes(mode)) {
    return res.status(400).json({ status: 'INVALID', message: 'Kelas dan mode pemilihan wajib dipilih.' });
  }
  const el = await currentElection();
  const [r] = await rows(staffPool, 'SELECT * FROM api.start_class_session($1::uuid, $2::uuid, $3::uuid, $4, $5)', [
    staffOf(req).uid, el.election_id, classId, mode, str(req.body?.location, 120),
  ]);
  send(res, r.status_code, r.status_code === 'OK' ? { sessionId: r.session_id, sessionCode: r.session_code } : {},
    r.status_code === 'SESSION_ALREADY_OPEN' ? 'Sesi kelas sudah berlangsung.' : undefined);
}));

staffRouter.post('/kpum/class-sessions/:id/close', onlyRole('kpum'), ah(async (req, res) => {
  if (!isUuid(req.params.id)) return res.status(400).json({ status: 'INVALID' });
  const [r] = await rows(staffPool, 'SELECT api.close_class_session($1::uuid, $2::uuid, $3) AS code', [
    staffOf(req).uid, req.params.id, str(req.body?.notes, 300),
  ]);
  send(res, r.code, {}, r.code === 'ALREADY_CLOSED' ? 'Sesi kelas sudah ditutup sebelumnya.' : undefined);
}));
