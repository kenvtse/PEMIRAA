import type { NextFunction, Request, RequestHandler, Response } from 'express';

export const ah = (fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>): RequestHandler =>
  (req, res, next) => { fn(req, res, next).catch(next); };

/** Status kode database -> HTTP status + pesan bahasa Indonesia untuk pemilih. */
export const VOTER_STATUS: Record<string, { http: number; message: string }> = {
  OK: { http: 200, message: 'Berhasil.' },
  INVALID_FORMAT: { http: 400, message: 'NIM harus 8–12 digit angka.' },
  NOT_FOUND: { http: 404, message: 'NIM tidak ditemukan dalam daftar pemilih (DPT). Periksa kembali NIM Anda.' },
  NOT_ELIGIBLE: { http: 403, message: 'Data Anda sedang diperiksa panitia sehingga belum dapat memilih. Ajukan koreksi DPT atau hubungi BAWASRA.' },
  ALREADY_VOTED: { http: 409, message: 'NIM ini sudah digunakan untuk memilih dan terkunci.' },
  SESSION_ACTIVE: { http: 409, message: 'NIM ini sedang digunakan di perangkat lain. Tunggu beberapa menit atau minta BAWASRA melepas sesi.' },
  RATE_LIMITED: { http: 429, message: 'Terlalu banyak percobaan. Akun dikunci sementara demi keamanan. Hubungi panitia bila perlu.' },
  NOT_OPEN: { http: 423, message: 'Pemilihan belum dibuka.' },
  CLOSED: { http: 423, message: 'Pemilihan sudah ditutup.' },
  SESSION_CODE_INVALID: { http: 403, message: 'Kode sesi kelas tidak valid. Minta kode kepada pengawas (BAWASRA) di kelas Anda.' },
  WRONG_CLASS: { http: 403, message: 'Kode sesi ini bukan untuk kelas Anda.' },
  SESSION_INVALID: { http: 401, message: 'Sesi tidak valid. Silakan masuk kembali dengan NIM Anda.' },
  SESSION_EXPIRED: { http: 401, message: 'Sesi Anda berakhir. Silakan masuk kembali dengan NIM Anda.' },
  INVALID_CANDIDATE: { http: 400, message: 'Pasangan calon tidak valid.' },
  WAITING_VERIFICATION: { http: 200, message: 'Identitas Anda belum diverifikasi oleh KPUM di kelas.' },
  REMOTE_SUBMITTED: { http: 200, message: 'Permohonan verifikasi susulan/jarak jauh Anda sedang ditinjau oleh KPUM.' },
  REJECTED: { http: 200, message: 'Verifikasi Anda belum dapat disetujui. Temui KPUM di kelas atau ajukan ulang verifikasi susulan dengan keterangan yang lengkap.' },
  VERIFIED: { http: 200, message: 'Identitas Anda sudah diverifikasi. Anda dapat masuk untuk memilih.' },
  UNVERIFIED: { http: 200, message: 'Identitas Anda belum diverifikasi oleh KPUM.' },
};

/** Kode hasil api.submit_remote_verification -> HTTP + pesan untuk mahasiswa. */
export const REMOTE_STATUS: Record<string, { http: number; message: string }> = {
  OK: { http: 200, message: 'Permohonan verifikasi susulan berhasil diajukan dan menunggu peninjauan KPUM.' },
  INVALID_CATEGORY: { http: 400, message: 'Pilih kategori alasan ketidakhadiran yang sah.' },
  REASON_TOO_SHORT: { http: 400, message: 'Keterangan alasan minimal 5 karakter.' },
  REASON_TOO_LONG: { http: 400, message: 'Keterangan alasan maksimal 1000 karakter.' },
  INVALID_EVIDENCE_URL: { http: 400, message: 'Tautan bukti harus diawali http:// atau https:// dan tidak boleh mengandung spasi.' },
  NOT_FOUND: { http: 404, message: 'NIM tidak ditemukan dalam daftar pemilih (DPT).' },
  NOT_ELIGIBLE: { http: 403, message: 'Data Anda sedang diperiksa panitia sehingga belum dapat mengajukan verifikasi.' },
  ALREADY_VOTED: { http: 409, message: 'NIM ini sudah digunakan untuk memilih.' },
  ALREADY_VERIFIED: { http: 409, message: 'Identitas Anda sudah diverifikasi. Silakan masuk untuk memilih.' },
  ALREADY_PENDING: { http: 409, message: 'Permohonan Anda sedang ditinjau KPUM. Mohon menunggu.' },
  NOT_OPEN: { http: 423, message: 'Pemilihan belum dibuka.' },
  CLOSED: { http: 423, message: 'Pemilihan sudah ditutup.' },
};
export const remoteStatus = (code: string) => REMOTE_STATUS[code] ?? { http: 500, message: 'Terjadi kesalahan tidak terduga.' };

export function voterStatus(code: string) {
  return VOTER_STATUS[code] ?? { http: 500, message: 'Terjadi kesalahan tidak terduga.' };
}

/** Status kode fungsi petugas -> HTTP. */
export function staffHttp(code: string): number {
  if (code === 'OK') return 200;
  if (code === 'FORBIDDEN') return 403;
  if (code === 'NOT_FOUND') return 404;
  if (code === 'UNAUTHENTICATED') return 401;
  if (code === 'LOCKED') return 423;
  if (code === 'INVALID') return 401;
  if (code === 'NOTE_REQUIRED' || code === 'INVALID_DECISION') return 400;
  return 409; // konflik aturan bisnis (NOT_VOTED, DPT_FROZEN, SELF_APPROVAL_NOT_ALLOWED, dst.)
}
