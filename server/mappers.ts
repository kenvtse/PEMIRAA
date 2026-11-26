import type { ElectionRow } from './election';

const TZ = 'Asia/Jakarta';
const dateFmt = new Intl.DateTimeFormat('id-ID', { timeZone: TZ, day: '2-digit', month: 'short', year: 'numeric' });
const timeFmt = new Intl.DateTimeFormat('id-ID', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false });

export const fmtDate = (d: Date | string) => dateFmt.format(new Date(d)).replace('.', '');
export const fmtTime = (d: Date | string) => timeFmt.format(new Date(d)).replace('.', ':') + ' WIB';
export const fmtFull = (d: Date | string) => `${fmtDate(d)}, ${fmtTime(d)}`;
export const maskNim = (nim: string) => `${nim.slice(0, 6)}••••`;
const hhmm = (d: Date | string) => timeFmt.format(new Date(d)).replace('.', ':');

export function electionStatusLabel(status: string): 'Akan Dibuka' | 'Sedang Berlangsung' | 'Telah Ditutup' {
  if (status === 'OPEN') return 'Sedang Berlangsung';
  if (['DRAFT', 'PUBLISHED', 'SCHEDULED'].includes(status)) return 'Akan Dibuka';
  return 'Telah Ditutup';
}

export function mapStats(t: any, el: ElectionRow) {
  const total = Number(t?.total_dpt ?? 0);
  const voted = Number(t?.voted ?? 0);
  return {
    totalDpt: total,
    votedCount: voted,
    unvotedCount: Number(t?.not_voted ?? Math.max(0, total - voted)),
    participationPercentage: Number(t?.participation_pct ?? 0),
    lastUpdated: fmtFull(t?.updated_at ?? new Date()),
    status: electionStatusLabel(el.status),
  };
}

export function mapCandidate(r: any) {
  const pad = String(r.ticket_number).padStart(2, '0');
  return {
    id: r.ticket_id,
    orderNumber: pad,
    chairpersonName: r.ketua_name ?? '',
    chairpersonProdi: r.ketua_prodi ?? '',
    chairpersonSemester: Number(r.ketua_semester ?? 0),
    chairpersonBio: r.ketua_profile ?? '',
    viceChairpersonName: r.wakil_name ?? '',
    viceChairpersonProdi: r.wakil_prodi ?? '',
    viceChairpersonSemester: Number(r.wakil_semester ?? 0),
    viceChairpersonBio: r.wakil_profile ?? '',
    tagline: r.tagline ?? '',
    photoUrl: r.photo_path ?? '',
    visionSummary: r.vision_summary ?? '',
    missionSummary: r.mission_summary ?? [],
    fullVision: r.vision ?? '',
    fullMissions: r.mission ?? [],
    priorityPrograms: r.programs ?? [],
    organizationHistory: r.org_history ?? [],
    status: 'Dipublikasikan' as const,
    registrationDate: r.registered_at ? fmtDate(r.registered_at) : '',
  };
}

export function mapPhase(p: any) {
  const now = Date.now();
  const s = new Date(p.start_at).getTime();
  const e = new Date(p.end_at).getTime();
  return {
    id: p.phase_id,
    phaseName: p.phase_name,
    startDate: fmtDate(p.start_at),
    startTime: fmtTime(p.start_at),
    endDate: fmtDate(p.end_at),
    endTime: fmtTime(p.end_at),
    status: now > e ? 'Selesai' : now >= s ? 'Sedang Berlangsung' : 'Akan Datang',
    description: p.description ?? '',
  };
}

const ANN_CAT: Record<string, string> = { TAHAPAN: 'Tahapan', PEMBERITAHUAN: 'Pemberitahuan', REGULASI: 'Regulasi', SOSIALISASI: 'Sosialisasi', HASIL: 'Hasil' };
export const ANN_CAT_REVERSE: Record<string, string> = Object.fromEntries(Object.entries(ANN_CAT).map(([k, v]) => [v, k]));

export function mapAnnouncement(a: any) {
  return {
    id: a.announcement_id,
    title: a.title,
    category: ANN_CAT[a.category] ?? 'Pemberitahuan',
    publishDate: a.published_at ? fmtDate(a.published_at) : '',
    summary: a.summary ?? '',
    content: a.content,
    author: 'Panitia Pemira Polmed',
    status: 'Dipublikasikan' as const,
    isImportant: !!a.is_important,
  };
}

export function mapProdi(rows: any[]) {
  // Baris yang disembunyikan database (kelompok kecil) dilewati agar tidak identifikasi individu
  return rows
    .filter((r) => r.voted !== null && r.voted !== undefined)
    .map((r) => ({ prodi: r.prodi, total: Number(r.total), voted: Number(r.voted), percentage: Number(r.participation_pct ?? 0) }));
}

export function mapHourly(rows: any[]) {
  let acc = 0;
  return [...rows]
    .sort((a, b) => new Date(a.hour_start).getTime() - new Date(b.hour_start).getTime())
    .map((r) => {
      acc += Number(r.votes);
      return { time: hhmm(r.hour_start), votes: Number(r.votes), totalVoted: acc };
    });
}

export function mapVoter(r: any) {
  const status = r.eligibility_status as string;
  const voted = r.participation_status === 'VOTED';
  return {
    id: r.nim,
    nim: r.nim,
    maskedNim: maskNim(r.nim),
    fullName: r.full_name,
    prodi: r.prodi,
    department: '',
    semester: 0,
    className: r.class_name ?? '-',
    isRegisteredDpt: true,
    hasVoted: voted,
    votedAt: r.participation_recorded_at ? fmtFull(r.participation_recorded_at) : undefined,
    statusData: status === 'ELIGIBLE' || status === 'VOTED' ? 'Valid' : status === 'PENDING_REVIEW' ? 'Perlu Perbaikan' : 'Bermasalah',
    inkMarked: !!r.ink_marked,
    channel: r.voted_channel ?? null,
  };
}

const ANOM_TYPE: Record<string, string> = {
  LONJAKAN_AKTIVITAS: 'Lonjakan Aktivitas',
  PERCOBAAN_BERULANG: 'Percobaan Login Berulang',
  KEGAGALAN_AUTENTIKASI: 'Kegagalan Autentikasi',
  PERUBAHAN_DPT: 'Perubahan Data DPT',
  NIM_DIPAKAI_ORANG_LAIN: 'NIM Dipakai Orang Lain',
  LAINNYA: 'Lainnya',
};
const PRIO: Record<string, string> = { TINGGI: 'Tinggi', SEDANG: 'Sedang', RENDAH: 'Rendah' };
const ANOM_STATUS: Record<string, string> = { PERLU_PENINJAUAN: 'Perlu Peninjauan', DALAM_INVESTIGASI: 'Dalam Investigasi', DITINDAKLANJUTI: 'Telah Ditindaklanjuti' };

export function mapAnomaly(a: any) {
  return {
    id: a.id,
    type: ANOM_TYPE[a.anomaly_type] ?? 'Lainnya',
    timestamp: fmtFull(a.detected_at),
    priority: PRIO[a.priority] ?? 'Sedang',
    status: ANOM_STATUS[a.status] ?? 'Perlu Peninjauan',
    details: a.details,
    detectedIpOrDevice: a.source_label ?? '-',
    affectedCount: Number(a.affected_count ?? 0),
    findingsNote: a.findings_note ?? undefined,
  };
}

const ROLE_LABEL: Record<string, string> = {
  KPUM_KETUA: 'KPUM Admin',
  KPUM_OPERATOR: 'Operator Verifikasi',
  BAWASRA: 'BAWASRA Pengawas',
};
function actionType(action: string): string {
  if (action === 'LOGIN') return 'LOGIN';
  if (action === 'KUNCI_DPT') return 'KUNCI_DPT';
  if (action.startsWith('PERUBAHAN_DPT') || action.startsWith('DPT_')) return 'PERUBAHAN_DPT';
  if (action.startsWith('PENGUMUMAN')) return 'PEMBUATAN_PENGUMUMAN';
  if (action === 'TEMUAN_DICATAT') return 'CATAT_TEMUAN';
  return 'VERIFIKASI';
}
const OUTCOME: Record<string, string> = { SUCCESS: 'BERHASIL', DENIED: 'DITOLAK', WARNING: 'PERINGATAN' };

export function mapAudit(a: any) {
  return {
    id: `LOG-${a.id}`,
    timestamp: fmtFull(a.created_at),
    actor: a.actor,
    role: ROLE_LABEL[a.actor_role] ?? 'Sistem Otomatis',
    actionType: actionType(a.action),
    description: String(a.action).toLowerCase().replace(/_/g, ' ') + (a.object_type ? ` (${a.object_type})` : ''),
    status: OUTCOME[a.outcome] ?? 'BERHASIL',
  };
}
