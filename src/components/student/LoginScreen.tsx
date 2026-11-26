import React, { useState } from 'react';
import { motion } from 'motion/react';
import { AlertCircle, ArrowRight, Loader2 } from 'lucide-react';
import { StudentVoter } from '../../types/pemira';
import { ApiError, api, errMsg } from '../../lib/api';
import { LogoMark } from '../common/ui';
import { IS_DEMO, DEMO_STUDENTS } from '../../lib/demo';

interface LoginScreenProps {
  /** Pesan dari langkah sebelumnya (mis. sesi berakhir saat mengirim suara). */
  notice?: string | null;
  onLoginSuccess: (student: StudentVoter) => void;
  /** NIM terdaftar tetapi identitas belum diverifikasi KPUM / sedang diajukan susulan / ditolak. */
  onWaitingVerification: (student: StudentVoter) => void;
  onAlreadyVotedDirect: (student: StudentVoter) => void;
  /** Hasil resmi sudah disahkan -> tampilkan tautan hasil. */
  resultsAvailable?: boolean;
  onNavigateResults?: () => void;
  onNavigateHelp: () => void;
  onNavigateStaffLogin: () => void;
}

/** Halaman pertama: login mahasiswa cukup dengan NIM, langsung menuju pemilihan.
 *  NIM yang sudah dipakai memilih otomatis terkunci (lihat database/ — api.login_nim). */
export const LoginScreen: React.FC<LoginScreenProps> = ({
  notice,
  onLoginSuccess,
  onWaitingVerification,
  onAlreadyVotedDirect,
  resultsAvailable,
  onNavigateResults,
  onNavigateHelp,
  onNavigateStaffLogin,
}) => {
  const [nim, setNim] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<{ text: string; canCorrect: boolean } | null>(null);
  const [attempts, setAttempts] = useState(0);
  const [needsCode, setNeedsCode] = useState(false);
  const [sessionCode, setSessionCode] = useState('');

  const fail = (text: string, canCorrect = false, countAttempt = false) => {
    if (countAttempt) setAttempts((a) => a + 1);
    setError({ text, canCorrect });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isLoading) return;
    setError(null);

    const trimmed = nim.trim();
    if (!trimmed) return fail('NIM wajib diisi.');
    if (!/^\d{8,12}$/.test(trimmed)) return fail('NIM harus 8–12 digit angka.');

    if (needsCode && sessionCode.trim().length < 4) return fail('Masukkan kode sesi kelas dari petugas.');

    setIsLoading(true);
    try {
      // Pemeriksaan DPT, status hak pilih, verifikasi, pembatasan percobaan, dan pembuatan sesi terjadi di server (api.login_nim).
      const res = await api.loginNim(trimmed, needsCode ? sessionCode.trim().toUpperCase() : undefined);
      if (res.status !== 'OK') {
        const s = res.student;
        // Belum boleh memilih: tampilkan halaman menunggu verifikasi (NIM hanya dipegang di layar itu).
        return onWaitingVerification({
          id: s.maskedNim,
          nim: trimmed,
          maskedNim: s.maskedNim,
          fullName: s.fullName,
          prodi: s.prodi,
          department: '',
          semester: s.semester,
          className: s.className,
          isRegisteredDpt: true,
          hasVoted: false,
          statusData: 'Valid',
          verificationStatus: s.verificationStatus,
        });
      }
      const s = res.student;
      onLoginSuccess({
        id: s.maskedNim,
        nim: '', // NIM lengkap tidak disimpan di state aplikasi setelah login
        maskedNim: s.maskedNim,
        fullName: s.fullName,
        prodi: s.prodi,
        department: '',
        semester: s.semester,
        className: s.className,
        isRegisteredDpt: true,
        hasVoted: false,
        statusData: 'Valid',
      });
    } catch (err) {
      if (err instanceof ApiError && err.status === 'ALREADY_VOTED') {
        // NIM sudah terkunci. Server sengaja tidak mengirim nama pemilih yang sudah memilih.
        return onAlreadyVotedDirect({
          id: err.extra.maskedNim ?? '',
          nim: '',
          maskedNim: err.extra.maskedNim ?? `${trimmed.slice(0, 6)}••••`,
          fullName: '',
          prodi: '',
          department: '',
          semester: 0,
          className: '',
          isRegisteredDpt: true,
          hasVoted: true,
          statusData: 'Valid',
        });
      }
      if (err instanceof ApiError && ['SESSION_CODE_INVALID', 'WRONG_CLASS'].includes(err.status)) setNeedsCode(true);
      const countable = err instanceof ApiError && ['NOT_FOUND', 'NOT_ELIGIBLE'].includes(err.status);
      fail(errMsg(err), !!(err instanceof ApiError && err.extra.canCorrect), countable);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="relative min-h-dvh flex flex-col items-center justify-center px-5 py-10 pb-[max(2.5rem,env(safe-area-inset-bottom))] overflow-hidden bg-surface">
      {/* latar bergerak sangat halus dengan warna logo */}
      <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -top-24 -left-20 h-72 w-72 rounded-full bg-sky/30 blur-3xl animate-drift" />
        <div className="absolute top-1/3 -right-24 h-64 w-64 rounded-full bg-leaf/10 blur-3xl animate-drift-slow" />
        <div className="absolute -bottom-20 left-1/4 h-60 w-60 rounded-full bg-gold/15 blur-3xl animate-drift" />
      </div>

      <div className="relative w-full max-w-[400px]">
        <motion.header
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
          className="flex flex-col items-center text-center mb-7"
        >
          <motion.div initial={{ scale: 0.5, opacity: 0, rotate: -8 }} animate={{ scale: 1, opacity: 1, rotate: 0 }} transition={{ type: 'spring', damping: 14, stiffness: 160 }}>
            <LogoMark size={92} float />
          </motion.div>
          <h1 className="mt-4 text-2xl font-extrabold tracking-tight text-navy">PEMIRA POLMED 2026</h1>
          <p className="mt-1 text-sm text-muted leading-relaxed">Pemilihan Raya Mahasiswa<br />Politeknik Negeri Medan</p>
        </motion.header>

        <motion.form
          onSubmit={handleSubmit}
          noValidate
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.55, delay: 0.08, ease: [0.22, 1, 0.36, 1] }}
          className="card relative overflow-hidden p-6 sm:p-7 space-y-5 shadow-xl shadow-navy/5"
        >
          <div aria-hidden className="logo-accent absolute inset-x-0 top-0 h-1" />
          <div>
            <h2 className="text-lg font-bold text-ink">Masuk untuk memilih</h2>
            <p className="text-sm text-muted mt-0.5">Cukup masukkan NIM Anda. Setiap NIM hanya bisa dipakai satu kali.</p>
          </div>

          {notice && !error && (
            <div role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-sm font-medium text-amber-900">
              {notice}
            </div>
          )}

          {error && (
            <div
              key={`${attempts}-${error.text}`}
              role="alert"
              className="animate-shake rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-sm text-rose-800"
            >
              <div className="flex items-start gap-2">
                <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-rose-600" />
                <div className="space-y-1.5">
                  <p className="font-medium leading-snug">{error.text}</p>
                  {error.canCorrect && (
                    <button type="button" onClick={onNavigateHelp} className="text-xs font-bold underline underline-offset-2 text-rose-900 cursor-pointer">
                      Data tidak sesuai? Ajukan koreksi DPT
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          <div className="space-y-1.5">
            <label htmlFor="nim" className="block text-sm font-semibold text-ink">NIM</label>
            <input
              id="nim"
              className="field font-mono tracking-wider"
              type="text"
              inputMode="numeric"
              autoComplete="username"
              placeholder="Contoh: 2305092001"
              maxLength={12}
              value={nim}
              onChange={(e) => setNim(e.target.value.replace(/\D/g, ''))}
              aria-invalid={!!error}
            />
          </div>

          {needsCode && (
            <div className="space-y-1.5">
              <label htmlFor="kode-sesi" className="block text-sm font-semibold text-ink">Kode sesi kelas</label>
              <input
                id="kode-sesi"
                className="field font-mono tracking-widest uppercase"
                type="text"
                autoComplete="off"
                placeholder="Dari petugas di kelas Anda"
                maxLength={12}
                value={sessionCode}
                onChange={(e) => setSessionCode(e.target.value.replace(/[^a-zA-Z0-9]/g, ''))}
              />
            </div>
          )}

          <button type="submit" disabled={isLoading} className="btn-primary">
            {isLoading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Memeriksa data…
              </>
            ) : (
              <>
                Masuk &amp; mulai memilih
                <ArrowRight className="w-4 h-4" />
              </>
            )}
          </button>
        </motion.form>

        <motion.p
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.4, duration: 0.5 }}
          className="mt-6 text-center text-xs text-muted"
        >
          Panitia?{' '}
          <button onClick={onNavigateStaffLogin} className="font-semibold text-brand hover:text-brand-dark underline-offset-2 hover:underline cursor-pointer">
            Login BAWASRA / KPUM
          </button>
        </motion.p>

        {resultsAvailable && onNavigateResults && (
          <button
            type="button"
            onClick={onNavigateResults}
            className="mt-4 w-full rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-bold text-emerald-800 hover:bg-emerald-100 transition-colors cursor-pointer"
          >
            Hasil Pemira telah disahkan · Lihat hasil
          </button>
        )}

        {IS_DEMO && (
          <div className="mt-5 rounded-xl border border-dashed border-amber-300 bg-amber-50 p-3 text-[11px] text-amber-900 space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="font-bold uppercase tracking-wide">Akun Mahasiswa Dummy (Simulasi)</span>
              <span className="text-[10px] text-amber-700 bg-amber-200/60 px-1.5 py-0.5 rounded font-mono">DEMO</span>
            </div>
            {DEMO_STUDENTS.map((item) => (
              <button
                key={item.nim}
                type="button"
                onClick={() => {
                  setNim(item.nim);
                  setError(null);
                }}
                className="w-full text-left rounded-lg bg-white/80 hover:bg-white px-2.5 py-1.5 border border-amber-200 hover:border-amber-400 transition-colors cursor-pointer text-[11px]"
              >
                <div className="font-semibold text-slate-800">{item.label}</div>
                <div className="text-[10px] text-slate-500 font-mono">NIM: {item.nim} · Kelas: {item.class}</div>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
