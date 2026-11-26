import type {
  Announcement, AnomalyReport, AuditLogEntry, Candidate, DepartmentPublicCard, DepartmentResult,
  DepartmentTokenStatus, ElectionSchedule, ElectionStats, HourlyPoint, IssuedDepartmentToken,
  ProdiParticipation, StaffUser, StudentVoter,
} from '../types/pemira';

/** Kesalahan dari API. `status` = kode dari backend/database (mis. ALREADY_VOTED, RATE_LIMITED). */
export class ApiError extends Error {
  constructor(public status: string, message: string, public http: number, public extra: Record<string, any> = {}) {
    super(message);
  }
}

async function request<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      credentials: 'same-origin',
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError('NETWORK', 'Tidak dapat terhubung ke server. Periksa koneksi internet Anda lalu coba lagi.', 0);
  }
  let data: any = null;
  try { data = await res.json(); } catch { /* respons bukan JSON */ }
  if (!res.ok) {
    throw new ApiError(data?.status ?? 'ERROR', data?.message ?? 'Terjadi kesalahan. Coba lagi sebentar.', res.status, data ?? {});
  }
  return data as T;
}
const get = <T,>(p: string) => request<T>('GET', p);
const post = <T,>(p: string, b: unknown = {}) => request<T>('POST', p, b);

export interface Overview {
  election: { id: string; name: string; status: string; startAt: string; endAt: string };
  stats: ElectionStats;
  schedules: ElectionSchedule[];
  announcements: Announcement[];
}
export interface Turnout { prodi: ProdiParticipation[]; hourly: HourlyPoint[] }
export interface StaffOverview extends Turnout { election: Overview['election']; stats: ElectionStats }
export interface LoginResult {
  status: 'OK';
  expiresAt: string;
  student: { fullName: string; maskedNim: string; prodi: string; semester: number; className: string };
}
export type VerificationStatus = 'UNVERIFIED' | 'VERIFIED' | 'REMOTE_PENDING' | 'REJECTED';
export type RemoteCategory = 'MAGANG' | 'SAKIT' | 'LUAR_KAMPUS' | 'DARING' | 'LAINNYA';

/** Hasil login NIM: OK (sesi dibuat) atau status menunggu verifikasi (belum ada sesi/cookie). */
export type LoginOutcome =
  | (LoginResult & { status: 'OK' })
  | {
      status: 'WAITING_VERIFICATION' | 'REMOTE_SUBMITTED' | 'REJECTED';
      message: string;
      student: { fullName: string; maskedNim: string; nim: string; prodi: string; semester: number; className: string; verificationStatus: VerificationStatus };
    };

export interface VoterStatusResult {
  status: 'UNVERIFIED' | 'REMOTE_SUBMITTED' | 'REJECTED' | 'VERIFIED' | 'ALREADY_VOTED' | 'NOT_ELIGIBLE' | string;
  message: string;
  student?: {
    fullName?: string; maskedNim: string; department?: string; prodi?: string; className?: string; semester?: number;
    verificationStatus?: VerificationStatus; verificationMethod?: string | null; classSessionStatus?: 'NOT_STARTED' | 'IN_PROGRESS' | 'COMPLETED';
  };
}

export interface DeptSummary {
  id: string; name: string; prodiCount: number; classCount: number; totalDpt: number; verifiedCount: number;
  votedCount: number; unvotedCount: number; unverifiedCount: number; participationPct: number;
}
export interface ProdiSummary {
  id: string; departmentId: string; departmentName: string; code: string; name: string; level: string | null; classCount: number;
  totalDpt: number; verifiedCount: number; votedCount: number; unvotedCount: number; unverifiedCount: number;
  remotePendingCount: number; participationPct: number;
}
export interface ClassSummary {
  id: string; departmentId: string; departmentName: string; prodiId: string; prodiName: string; prodiCode: string;
  className: string; semester: number | null; totalDpt: number; verifiedCount: number; votedCount: number; unvotedCount: number;
  unverifiedCount: number; remotePendingCount: number; sessionStatus: 'NOT_STARTED' | 'IN_PROGRESS' | 'COMPLETED';
  sessionId: string | null; sessionMode: 'LURING' | 'DARING' | null; sessionOpenedAt: string | null; sessionClosedAt: string | null;
}
export interface ClassStudentRow {
  id: string; nim: string; fullName: string; studentStatus: string; eligibilityStatus: string;
  verificationStatus: VerificationStatus; verificationMethod: string | null; verifiedAt: string | null;
  participationStatus: 'NOT_VOTED' | 'VOTED'; participationRecordedAt: string | null; votedChannel: string | null;
  remoteReasonCategory: RemoteCategory | null; remoteReasonText: string | null; remoteEvidenceUrl: string | null;
  remoteSubmittedAt: string | null; rejectionReason: string | null; inkMarked: boolean;
}
export interface RemoteRequestRow {
  eligibilityId: string; studentId: string; nim: string; fullName: string; departmentName: string | null; prodiName: string | null;
  className: string | null; verificationStatus: VerificationStatus; category: RemoteCategory | null; reason: string | null;
  evidenceUrl: string | null; submittedAt: string | null; verifiedAt: string | null; rejectionReason: string | null; reviewerName: string | null;
}
export interface DptImportResult {
  status: 'OK'; batchId: string; total: number; valid: number; rejected: number;
  rejectedSample: { row: number; nim: string | null; error: string | null }[];
}
export interface PublicResults {
  certified: boolean;
  results: { ticketNumber: number; tagline: string; votes: number; percentage: number; resultHash?: string; certifiedAt?: string }[];
}

export interface LookupResult {
  nim: string; fullName: string; className: string; prodi: string;
  hasVoted: boolean; inkMarked: boolean; hasActiveSession: boolean;
}
export interface ClassProgress { prodi: string; className: string; total: number; voted: number; inked: number }
export interface TallyRun {
  id: string; status: string; totalBallots: number | null; totalVoted: number | null;
  reconciled: boolean | null; resultHash: string | null; startedAt: string; certifiedAt: string | null;
}

export const api = {
  // publik
  overview: () => get<Overview>('/public/overview'),
  turnout: () => get<Turnout>('/public/turnout'),
  results: () => get<PublicResults>('/public/results'),
  candidates: () => get<{ candidates: Candidate[] }>('/candidates'),

  // pemilih
  loginNim: (nim: string, sessionCode?: string) => post<LoginOutcome>('/auth/login-nim', { nim, sessionCode }),
  checkStatus: (nim: string) => post<VoterStatusResult>('/auth/check-status', { nim }),
  submitRemote: (r: { nim: string; category: RemoteCategory; reason: string; evidenceUrl?: string }) =>
    post<{ status: 'OK'; message: string }>('/voter/remote-request', r),
  logout: () => post<{ status: string }>('/auth/logout'),
  castVote: (ticketId: string) => post<{ status: 'OK'; receiptCode: string; votedAt: string }>('/vote/cast', { ticketId }),
  verifyReceipt: (receipt: string) => post<{ found: boolean }>('/vote/receipt/verify', { receipt }),

  // petugas
  staffLogin: (username: string, password: string) => post<{ status: 'OK'; user: StaffUser }>('/staff/login', { username, password }),
  staffMe: () => get<{ user: StaffUser }>('/staff/me'),
  staffLogout: () => post<{ status: string }>('/staff/logout'),
  staffOverview: () => get<StaffOverview>('/staff/overview'),
  staffVoters: (q = '', limit = 200) => get<{ voters: StudentVoter[] }>(`/staff/voters?q=${encodeURIComponent(q)}&limit=${limit}`),
  staffAudit: () => get<{ logs: AuditLogEntry[] }>('/staff/audit?limit=100'),
  staffAnomalies: () => get<{ anomalies: AnomalyReport[] }>('/staff/anomalies'),

  // BAWASRA
  lookup: (nim: string) => post<{ status: 'OK'; voter: LookupResult }>('/bawasra/lookup', { nim }),
  markInk: (nim: string) => post<{ status: string; message: string }>('/bawasra/ink', { nim }),
  releaseSession: (nim: string, reason: string) => post<{ status: string; message: string }>('/bawasra/release', { nim, reason }),
  classProgress: () => get<{ classes: ClassProgress[] }>('/bawasra/class-progress'),
  recordFinding: (anomalyId: string, note: string) => post<{ status: string }>(`/bawasra/anomalies/${anomalyId}/finding`, { note }),

  // Hierarki Jurusan -> Prodi -> Kelas (KPUM & BAWASRA, hanya baca)
  hierDepartments: () => get<{ departments: DeptSummary[] }>('/staff/hierarchy/departments'),
  hierProdi: (departmentId: string) => get<{ prodi: ProdiSummary[] }>(`/staff/hierarchy/prodi?departmentId=${encodeURIComponent(departmentId)}`),
  hierClasses: (prodiId: string) => get<{ classes: ClassSummary[] }>(`/staff/hierarchy/classes?prodiId=${encodeURIComponent(prodiId)}`),
  classStudents: (classId: string) => get<{ students: ClassStudentRow[] }>(`/staff/classes/${classId}/students`),

  // KPUM: sesi kelas, verifikasi, permohonan susulan, impor DPT
  startClassSession: (classId: string, mode: 'LURING' | 'DARING', location?: string) =>
    post<{ status: string; sessionId: string; sessionCode: string }>('/kpum/class-sessions/start', { classId, mode, location }),
  closeClassSession: (sessionId: string, notes?: string) => post<{ status: string }>(`/kpum/class-sessions/${sessionId}/close`, { notes }),
  verifyStudent: (nim: string, sessionId?: string | null) => post<{ status: string; message?: string }>('/kpum/verify-student', { nim, sessionId: sessionId ?? null }),
  remoteRequests: () => get<{ requests: RemoteRequestRow[] }>('/kpum/remote-requests'),
  reviewRemote: (nim: string, decision: 'APPROVE' | 'REJECT', note: string) =>
    post<{ status: string; message?: string }>('/kpum/review-remote', { nim, decision, note }),
  dptImport: (filename: string, rows: Record<string, unknown>[]) => post<DptImportResult>('/kpum/dpt/import', { filename, rows }),
  dptCommit: (batchId: string) => post<{ status: string; message?: string }>(`/kpum/dpt/import/${batchId}/commit`),

  // KPUM
  freezeDpt: () => post<{ status: string }>('/kpum/dpt/freeze'),
  createAnnouncement: (a: { title: string; category: string; summary: string; content: string; isImportant?: boolean }) =>
    post<{ status: string }>('/kpum/announcements', a),
  setElectionStatus: (status: 'CLOSED' | 'OPEN') => post<{ status: string; message?: string }>('/kpum/election/status', { status }),
  tally: () => get<{ runs: TallyRun[] }>('/kpum/tally'),
  runTally: () => post<{ status: string; message?: string; tallyRunId?: string }>('/kpum/tally/run'),
  certify: (runId: string) => post<{ status: string; message?: string }>(`/kpum/tally/${runId}/certify`),
  createCandidate: (candidateData: Record<string, unknown>) => post<{ status: string; message?: string; ticketId?: string }>('/kpum/candidates', candidateData),
  updateSchedule: (phases: { id: string; name?: string; phaseName?: string; startDate: string; endDate: string; description?: string }[]) => post<{ status: string; message?: string }>('/kpum/schedule', { phases }),
  dptChanges: () => get<{ changes: any[] }>('/kpum/dpt/changes'),
  requestDptChange: (nim: string, newStatus: string, reason: string) => post<{ status: string; requestId?: string }>('/kpum/dpt/changes', { nim, newStatus, reason }),
  approveDptChange: (requestId: string) => post<{ status: string; message?: string }>(`/kpum/dpt/changes/${requestId}/approve`),
  staffUsers: () => get<{ users: any[] }>('/staff/users'),
  createStaffUser: (u: { username: string; fullName: string; title?: string; email?: string; role: string; password: string }) =>
    post<{ status: string; message?: string; userId?: string }>('/staff/users', u),
  unlockStaffUser: (userId: string) => post<{ status: string; message?: string }>(`/staff/users/${userId}/unlock`),
  changeStaffPassword: (currentPassword: string, newPassword: string) =>
    post<{ status: string; message?: string }>('/staff/change-password', { currentPassword, newPassword }),

  // Ruang Hasil Per Jurusan & Token Saksi
  publicDepartmentsList: () => get<{ certified: boolean; departments: DepartmentPublicCard[] }>('/public/results/departments-list'),
  openDepartmentResults: (departmentCode: string, token: string) =>
    post<DepartmentResult>('/public/results/department', { departmentCode, token }),
  getDepartmentSession: () => get<{ active: boolean; departmentCode?: string; expiresAt?: string }>('/public/results/department/session'),
  lockDepartmentSession: () => post<{ status: string }>('/public/results/department/lock'),

  // KPUM Token Jurusan
  departmentTokens: () => get<{ tokens: DepartmentTokenStatus[] }>('/kpum/department-tokens'),
  issueDepartmentTokens: () => post<{ status: string; tokens: IssuedDepartmentToken[]; message: string }>('/kpum/department-tokens/issue'),
  revokeDepartmentToken: (tokenId: string, reason: string) => post<{ status: string; message?: string }>(`/kpum/department-tokens/${tokenId}/revoke`, { reason }),
  reissueDepartmentToken: (departmentId: string) => post<{ status: string; token: IssuedDepartmentToken; message: string }>('/kpum/department-tokens/reissue', { departmentId }),
  unlockDepartmentToken: (tokenId: string, reason?: string) => post<{ status: string; message?: string }>(`/kpum/department-tokens/${tokenId}/unlock`, { reason }),

  // Mode Demo & Simulasi
  demoStatus: () => get<any>('/demo/status'),
  demoActivate: () => post<{ status: string; message: string }>('/demo/activate'),
  demoClose: () => post<{ status: string; message: string }>('/demo/close'),
  demoReset: () => post<{ status: string; message: string }>('/demo/reset'),
};

/** Pesan yang aman ditampilkan ke pengguna. */
export const errMsg = (e: unknown) => (e instanceof ApiError ? e.message : 'Terjadi kesalahan. Coba lagi sebentar.');
