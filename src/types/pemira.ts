export type UserRole = 'publik' | 'mahasiswa' | 'bawasra' | 'kpum' | 'admin';

export type StudentFlowStep =
  | 'login'
  | 'waiting-verification'
  | 'candidate-selection'
  | 'vote-confirmation'
  | 'vote-success'
  | 'already-voted';

export interface Candidate {
  id: string;
  orderNumber: string; // '01', '02', '03'
  chairpersonName: string;
  chairpersonProdi: string;
  chairpersonSemester: number;
  chairpersonBio: string;
  viceChairpersonName: string;
  viceChairpersonProdi: string;
  viceChairpersonSemester: number;
  viceChairpersonBio: string;
  tagline: string;
  photoUrl: string;
  visionSummary: string;
  missionSummary: string[];
  fullVision: string;
  fullMissions: string[];
  priorityPrograms: {
    title: string;
    description: string;
  }[];
  organizationHistory: {
    role: string;
    org: string;
    year: string;
  }[];
  status: 'Dipublikasikan' | 'Draft' | 'Diarsipkan';
  registrationDate: string;
}

export interface StudentVoter {
  id: string;
  nim: string;
  maskedNim: string;
  fullName: string;
  prodi: string;
  department: string;
  semester: number;
  className: string;
  isRegisteredDpt: boolean;
  hasVoted: boolean;
  votedAt?: string;
  receiptCode?: string;
  statusData: 'Valid' | 'Perlu Perbaikan' | 'Data Ganda' | 'Bermasalah';
  /** Tinta jari sudah diberikan BAWASRA (hanya relevan untuk pemilihan luring). */
  inkMarked?: boolean;
  verificationStatus?: 'UNVERIFIED' | 'VERIFIED' | 'REMOTE_PENDING' | 'REJECTED';
  verificationMethod?: 'CLASS_VISIT' | 'REMOTE' | null;
  remoteReasonCategory?: 'MAGANG' | 'SAKIT' | 'LUAR_KAMPUS' | 'DARING' | 'LAINNYA' | null;
  remoteReasonText?: string | null;
  remoteEvidenceUrl?: string | null;
  rejectionReason?: string | null;
}

export interface DepartmentSummary {
  departmentId: string;
  departmentCode: string;
  departmentName: string;
  prodiCount: number;
  classCount: number;
  totalDpt: number;
  verifiedCount: number;
  votedCount: number;
  unvotedCount: number;
  turnoutPercentage: number;
}

export interface ProdiHierarchy {
  prodiId: string;
  departmentId: string;
  prodiCode: string;
  prodiName: string;
  degreeLevel: string;
  classCount: number;
  totalDpt: number;
  verifiedCount: number;
  votedCount: number;
  unvotedCount: number;
  turnoutPercentage: number;
}

export interface ClassHierarchy {
  classId: string;
  prodiId: string;
  departmentId: string;
  className: string;
  semester: number;
  academicYear: string;
  sessionCode: string;
  sessionStatus: 'NOT_STARTED' | 'IN_PROGRESS' | 'COMPLETED';
  totalDpt: number;
  verifiedCount: number;
  votedCount: number;
  unvotedCount: number;
  unverifiedCount: number;
  turnoutPercentage: number;
}

export interface ClassStudent {
  nim: string;
  fullName: string;
  className: string;
  prodiName: string;
  departmentName: string;
  verificationStatus: 'UNVERIFIED' | 'VERIFIED' | 'REMOTE_PENDING' | 'REJECTED';
  verificationMethod: string | null;
  hasVoted: boolean;
  votedAt: string | null;
  receiptCode: string | null;
  remoteReasonCategory: string | null;
  remoteReasonText: string | null;
  remoteEvidenceUrl: string | null;
  rejectionReason: string | null;
}

export interface RemoteVerificationRequest {
  nim: string;
  fullName: string;
  className: string;
  prodiName: string;
  departmentName: string;
  reasonCategory: 'MAGANG' | 'SAKIT' | 'LUAR_KAMPUS' | 'DARING' | 'LAINNYA';
  reasonText: string;
  evidenceUrl: string | null;
  submittedAt: string;
  verificationStatus: 'UNVERIFIED' | 'VERIFIED' | 'REMOTE_PENDING' | 'REJECTED';
  rejectionReason: string | null;
}

export interface ProdiParticipation {
  prodi: string;
  total: number;
  voted: number;
  percentage: number;
}

export interface HourlyPoint {
  time: string;
  votes: number;
  totalVoted: number;
}

export interface ElectionSchedule {
  id: string;
  phaseName: string;
  startDate: string;
  startTime: string;
  endDate: string;
  endTime: string;
  status: 'Selesai' | 'Sedang Berlangsung' | 'Akan Datang';
  description: string;
}

export interface Announcement {
  id: string;
  title: string;
  category: 'Tahapan' | 'Pemberitahuan' | 'Regulasi' | 'Sosialisasi' | 'Hasil';
  publishDate: string;
  summary: string;
  content: string;
  author: string;
  status: 'Dipublikasikan' | 'Draft' | 'Diarsipkan';
  isImportant?: boolean;
}

export interface AnomalyReport {
  id: string;
  type: 'Lonjakan Aktivitas' | 'Percobaan Login Berulang' | 'Kegagalan Autentikasi' | 'Perubahan Data DPT' | 'NIM Dipakai Orang Lain' | 'Lainnya';
  timestamp: string;
  priority: 'Tinggi' | 'Sedang' | 'Rendah';
  status: 'Perlu Peninjauan' | 'Dalam Investigasi' | 'Telah Ditindaklanjuti';
  details: string;
  detectedIpOrDevice: string;
  affectedCount: number;
  findingsNote?: string;
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  actor: string;
  role: 'KPUM Admin' | 'Operator Verifikasi' | 'BAWASRA Pengawas' | 'Sistem Otomatis';
  actionType: 'LOGIN' | 'VERIFIKASI' | 'PERUBAHAN_DPT' | 'KUNCI_DPT' | 'PEMBUATAN_PENGUMUMAN' | 'UNDUH_LAPORAN' | 'CATAT_TEMUAN';
  description: string;
  status: 'BERHASIL' | 'DITOLAK' | 'PERINGATAN';
}

export interface CorrectionTicket {
  id: string;
  nim: string;
  fullName: string;
  prodi: string;
  email: string;
  phone: string;
  issueType: 'NIM Tidak Terdaftar' | 'NIM Terkunci Tidak Wajar' | 'Salah Kelas/Prodi' | 'Lainnya';
  description: string;
  status: 'Menunggu Verifikasi' | 'Sedang Diproses' | 'Disetujui' | 'Ditolak';
  submittedAt: string;
}

export interface ElectionStats {
  totalDpt: number;
  votedCount: number;
  unvotedCount: number;
  participationPercentage: number;
  lastUpdated: string;
  status: 'Akan Dibuka' | 'Sedang Berlangsung' | 'Telah Ditutup';
}

/** Petugas yang sudah login. Autentikasi dilakukan di server; browser tidak pernah memegang kata sandi akun. */
export interface StaffUser {
  username: string;
  role: 'bawasra' | 'kpum' | 'admin';
  fullName: string;
  title: string;
}

export interface DepartmentTokenStatus {
  id: string;
  departmentId: string;
  departmentCode: string;
  departmentName: string;
  status: 'ISSUED' | 'REVOKED' | 'EXPIRED';
  issuedAt: string;
  expiresAt: string;
  failedAttempts: number;
  lockedUntil: string | null;
  lastUsedAt: string | null;
  revocationReason: string | null;
  revokedAt: string | null;
}

export interface IssuedDepartmentToken {
  departmentId: string;
  departmentCode: string;
  departmentName: string;
  tokenPrefix: string;
  token: string;
  expiresAt: string;
}

export interface DepartmentPublicCard {
  id: string;
  code: string;
  name: string;
  totalDpt: number;
  votedCount: number;
  participationPct: number;
  isUnlocked: boolean;
}

export interface DepartmentResult {
  department: {
    id: string;
    code: string;
    name: string;
  };
  baNumber: string;
  totalBallots: number;
  totalVoted: number;
  reconciled: boolean;
  resultHash: string;
  certifiedAt: string | null;
  thresholdProtected: boolean;
  totalCampusVotes: number;
  campusContributionPct: number;
  results: {
    ticketNumber: number;
    tagline: string;
    votes: number;
    percentage: number;
  }[];
}

