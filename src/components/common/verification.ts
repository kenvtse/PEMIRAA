import type { ClassStudentRow } from '../../lib/api';

/** Status tampilan mahasiswa di dashboard petugas, diturunkan dari data server (tidak pernah memuat pilihan kandidat). */
export type StudentState = 'VOTED' | 'VERIFIED' | 'REMOTE_PENDING' | 'REJECTED' | 'UNVERIFIED' | 'INELIGIBLE';

export function studentState(s: Pick<ClassStudentRow, 'participationStatus' | 'eligibilityStatus' | 'studentStatus' | 'verificationStatus'>): StudentState {
  if (s.participationStatus === 'VOTED') return 'VOTED';
  if (s.eligibilityStatus !== 'ELIGIBLE' || s.studentStatus !== 'AKTIF') return 'INELIGIBLE';
  return s.verificationStatus;
}

export const STATE_LABEL: Record<StudentState, string> = {
  VOTED: 'Sudah memilih',
  VERIFIED: 'Terverifikasi',
  REMOTE_PENDING: 'Mengajukan verifikasi susulan',
  REJECTED: 'Verifikasi ditolak',
  UNVERIFIED: 'Belum diverifikasi',
  INELIGIBLE: 'Tidak memenuhi syarat (pemeriksaan DPT)',
};

export const STATE_STYLE: Record<StudentState, string> = {
  VOTED: 'bg-emerald-100 text-emerald-800',
  VERIFIED: 'bg-sky-100 text-sky-800',
  REMOTE_PENDING: 'bg-amber-100 text-amber-800',
  REJECTED: 'bg-rose-100 text-rose-800',
  UNVERIFIED: 'bg-slate-100 text-slate-700',
  INELIGIBLE: 'bg-rose-50 text-rose-700 border border-rose-200',
};

export const CATEGORY_LABEL: Record<string, string> = {
  MAGANG: 'Magang',
  SAKIT: 'Sakit',
  LUAR_KAMPUS: 'Di luar kampus',
  DARING: 'Kegiatan daring',
  LAINNYA: 'Lainnya',
};

/** Hanya tautan http(s) yang boleh dijadikan href (cegah javascript:/data: dari input mahasiswa). */
export const safeHttpUrl = (u: string | null | undefined): string | null =>
  u && /^https?:\/\/[^\s]+$/i.test(u) ? u : null;

export const fmtDateTime = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString('id-ID', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).replace(/\./g, ':') : '-';
