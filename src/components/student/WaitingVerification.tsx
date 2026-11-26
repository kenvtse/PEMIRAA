import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, ArrowRight, CheckCircle2, Clock, Loader2, RefreshCw, ShieldCheck, XCircle } from 'lucide-react';
import { StudentVoter } from '../../types/pemira';
import { ApiError, RemoteCategory, VerificationStatus, api, errMsg } from '../../lib/api';

const POLL_MS = 15_000;

export const REMOTE_CATEGORIES: { value: RemoteCategory; label: string; hint: string }[] = [
  { value: 'MAGANG', label: 'Sedang magang', hint: 'Mis. magang di perusahaan/instansi di luar kampus.' },
  { value: 'SAKIT', label: 'Sedang sakit', hint: 'Cukup tulis singkat; tidak perlu menyebut diagnosis.' },
  { value: 'LUAR_KAMPUS', label: 'Berada di luar kampus', hint: 'Mis. kegiatan, penelitian, atau perjalanan resmi.' },
  { value: 'DARING', label: 'Mengikuti kegiatan secara daring', hint: 'Mis. perkuliahan/kegiatan jarak jauh.' },
  { value: 'LAINNYA', label: 'Alasan lainnya', hint: 'Jelaskan alasan Anda dengan jelas.' },
];

const SESSION_LABEL: Record<string, string> = {
  NOT_STARTED: 'Sesi pemilihan kelas Anda belum dimulai',
  IN_PROGRESS: 'Sesi pemilihan kelas Anda sedang berlangsung',
  COMPLETED: 'Sesi pemilihan kelas Anda sudah selesai',
};

interface Props {
  /** Mahasiswa yang baru login dan belum terverifikasi. `nim` hanya dipegang di layar ini untuk memeriksa status. */
  student: StudentVoter;
  onProceed: (student: StudentVoter) => void;
  onLeave: () => void;
}

/**
 * Menunggu verifikasi identitas oleh KPUM (jalur A: di kelas) atau peninjauan pengajuan susulan (jalur B).
 * Halaman ini memeriksa status secara berkala. Akses memilih baru diberikan SERVER setelah status VERIFIED
 * (api.login_nim membuat sesi hanya untuk pemilih terverifikasi) — tombol di sini hanya meminta sesi itu.
 */
export const WaitingVerification: React.FC<Props> = ({ student, onProceed, onLeave }) => {
  const [status, setStatus] = useState<VerificationStatus>(student.verificationStatus ?? 'UNVERIFIED');
  const [sessionStatus, setSessionStatus] = useState<string>('NOT_STARTED');
  const [checking, setChecking] = useState(false);
  const [lastChecked, setLastChecked] = useState<Date | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [showForm, setShowForm] = useState(false);
  const [category, setCategory] = useState<RemoteCategory | ''>('');
  const [reason, setReason] = useState('');
  const [evidence, setEvidence] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [entering, setEntering] = useState(false);
  const [needsCode, setNeedsCode] = useState(false);
  const [code, setCode] = useState('');
  const [enterError, setEnterError] = useState<string | null>(null);

  const stopped = useRef(false);

  const refresh = useCallback(async () => {
    setChecking(true);
    try {
      const r = await api.checkStatus(student.nim);
      if (stopped.current) return;
      if (r.status === 'ALREADY_VOTED') {
        onProceed({ ...student, hasVoted: true });
        return;
      }
      if (r.student?.verificationStatus) setStatus(r.student.verificationStatus);
      if (r.student?.classSessionStatus) setSessionStatus(r.student.classSessionStatus);
      if (r.status === 'NOT_ELIGIBLE') setNotice(r.message);
      setLastChecked(new Date());
    } catch (err) {
      if (err instanceof ApiError && err.http === 429) {
        setNotice('Jaringan padat: pemeriksaan status dijeda sejenak. Memeriksa kembali dalam 15 detik...');
      }
      /* gangguan jaringan sesaat: coba lagi pada putaran berikutnya */
    } finally {
      if (!stopped.current) setChecking(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [student.nim]);

  useEffect(() => {
    stopped.current = false;
    refresh();
    const id = setInterval(() => {
      if (document.visibilityState === 'visible' && status !== 'VERIFIED') refresh();
    }, POLL_MS);
    return () => {
      stopped.current = true;
      clearInterval(id);
    };
  }, [refresh, status]);

  const submitRemote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setFormError(null);
    if (!category) return setFormError('Pilih alasan Anda tidak dapat hadir di kelas.');
    if (reason.trim().length < 5) return setFormError('Keterangan minimal 5 karakter.');
    const ev = evidence.trim();
    if (ev && !/^https?:\/\/\S+$/i.test(ev)) return setFormError('Tautan bukti harus diawali http:// atau https://.');
    setSubmitting(true);
    try {
      const r = await api.submitRemote({ nim: student.nim, category, reason: reason.trim(), evidenceUrl: ev || undefined });
      setStatus('REMOTE_PENDING');
      setShowForm(false);
      setNotice(r.message);
    } catch (err) {
      if (err instanceof ApiError && ['ALREADY_VERIFIED', 'ALREADY_PENDING'].includes(err.status)) {
        setShowForm(false);
        refresh();
      }
      setFormError(errMsg(err));
    } finally {
      setSubmitting(false);
    }
  };

  const enterVoting = async () => {
    if (entering) return;
    setEntering(true);
    setEnterError(null);
    try {
      const r = await api.loginNim(student.nim, needsCode ? code.trim().toUpperCase() : undefined);
      if (r.status === 'OK') {
        onProceed({ ...student, nim: '', fullName: r.student.fullName, prodi: r.student.prodi, className: r.student.className, semester: r.student.semester });
        return;
      }
      setStatus(r.student.verificationStatus);
    } catch (err) {
      if (err instanceof ApiError) {
        if (['SESSION_CODE_INVALID', 'WRONG_CLASS'].includes(err.status)) setNeedsCode(true);
        if (err.status === 'ALREADY_VOTED') return onProceed({ ...student, hasVoted: true });
      }
      setEnterError(errMsg(err));
    } finally {
      setEntering(false);
    }
  };

  const canApplyRemote = status === 'UNVERIFIED' || status === 'REJECTED';
  const catHint = REMOTE_CATEGORIES.find((c) => c.value === category)?.hint;

  return (
    <div className="space-y-5">
      <div className="card overflow-hidden shadow-xl shadow-navy/5">
        <div aria-hidden className="logo-accent h-1" />
        <div className="p-6 sm:p-8 space-y-5">
          {status === 'VERIFIED' ? (
            <div className="text-center space-y-3">
              <div className="mx-auto w-14 h-14 rounded-2xl bg-emerald-100 text-emerald-700 flex items-center justify-center">
                <ShieldCheck className="w-7 h-7" />
              </div>
              <h1 className="text-xl sm:text-2xl font-extrabold text-navy">Identitas Anda sudah diverifikasi</h1>
              <p className="text-sm text-muted">Anda sekarang dapat melanjutkan untuk memberikan suara.</p>
            </div>
          ) : status === 'REMOTE_PENDING' ? (
            <div className="text-center space-y-3">
              <div className="mx-auto w-14 h-14 rounded-2xl bg-amber-100 text-amber-700 flex items-center justify-center">
                <Clock className="w-7 h-7" />
              </div>
              <h1 className="text-xl sm:text-2xl font-extrabold text-navy">Permohonan sedang ditinjau KPUM</h1>
              <p className="text-sm text-muted leading-relaxed">
                Hak pilih Anda tetap terjaga. KPUM akan memeriksa identitas dan alasan Anda. Halaman ini akan memberi tahu otomatis
                begitu permohonan diputuskan. Anda boleh menutup halaman ini dan kembali nanti dengan NIM yang sama.
              </p>
            </div>
          ) : status === 'REJECTED' ? (
            <div className="text-center space-y-3">
              <div className="mx-auto w-14 h-14 rounded-2xl bg-rose-100 text-rose-700 flex items-center justify-center">
                <XCircle className="w-7 h-7" />
              </div>
              <h1 className="text-xl sm:text-2xl font-extrabold text-navy">Verifikasi belum dapat disetujui</h1>
              <p className="text-sm text-muted leading-relaxed">
                Anda tidak kehilangan hak pilih. Temui petugas KPUM saat sesi di kelas Anda, atau ajukan ulang verifikasi susulan
                dengan keterangan yang lebih lengkap. Alasan penolakan disampaikan langsung oleh KPUM.
              </p>
            </div>
          ) : (
            <div className="text-center space-y-3">
              <div className="mx-auto w-14 h-14 rounded-2xl bg-sky/30 text-brand flex items-center justify-center">
                <ShieldCheck className="w-7 h-7" />
              </div>
              <h1 className="text-xl sm:text-2xl font-extrabold text-navy">Menunggu verifikasi identitas</h1>
              <p className="text-sm text-muted leading-relaxed">
                NIM Anda terdaftar di DPT. Sebelum memilih, petugas KPUM perlu memastikan identitas Anda. Tunjukkan KTM/identitas
                kepada petugas saat sesi pemilihan di kelas Anda. Halaman ini otomatis berpindah begitu Anda diverifikasi.
              </p>
            </div>
          )}

          <dl className="rounded-xl border border-line bg-surface/60 divide-y divide-line text-sm">
            {[
              ['Nama', student.fullName],
              ['NIM', student.maskedNim],
              ['Program studi', student.prodi],
              ['Kelas', student.className],
            ].map(([k, v]) => (
              <div key={k} className="flex justify-between gap-4 px-4 py-2.5">
                <dt className="text-muted">{k}</dt>
                <dd className="font-semibold text-ink text-right">{v || '-'}</dd>
              </div>
            ))}
            {status === 'UNVERIFIED' && (
              <div className="flex justify-between gap-4 px-4 py-2.5">
                <dt className="text-muted">Status sesi kelas</dt>
                <dd className="font-semibold text-ink text-right">{SESSION_LABEL[sessionStatus] ?? sessionStatus}</dd>
              </div>
            )}
          </dl>

          {notice && (
            <div role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-sm font-medium text-amber-900">{notice}</div>
          )}

          {status === 'VERIFIED' && (
            <div className="space-y-3">
              {needsCode && (
                <div className="space-y-1.5">
                  <label htmlFor="sesi" className="block text-sm font-semibold text-ink">Kode sesi kelas</label>
                  <input
                    id="sesi"
                    className="field font-mono tracking-widest uppercase"
                    maxLength={12}
                    autoComplete="off"
                    placeholder="Minta kode kepada petugas di kelas"
                    value={code}
                    onChange={(e) => setCode(e.target.value.replace(/[^a-zA-Z0-9]/g, ''))}
                  />
                </div>
              )}
              {enterError && (
                <div role="alert" className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-sm text-rose-800">
                  <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
                  <span>{enterError}</span>
                </div>
              )}
              <button type="button" onClick={enterVoting} disabled={entering || (needsCode && code.trim().length < 4)} className="btn-primary">
                {entering ? (<><Loader2 className="w-4 h-4 animate-spin" />Membuka akses memilih…</>) : (<>Lanjut memilih<ArrowRight className="w-4 h-4" /></>)}
              </button>
            </div>
          )}

          {status !== 'VERIFIED' && (
            <div className="flex items-center justify-between text-xs text-muted">
              <span>{lastChecked ? `Diperiksa ${lastChecked.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).replace(/\./g, ':')}` : 'Memeriksa…'}</span>
              <button type="button" onClick={refresh} disabled={checking} className="inline-flex items-center gap-1.5 font-semibold text-brand hover:text-brand-dark cursor-pointer disabled:opacity-60">
                <RefreshCw className={`w-3.5 h-3.5 ${checking ? 'animate-spin' : ''}`} />
                Periksa sekarang
              </button>
            </div>
          )}
        </div>
      </div>

      {canApplyRemote && !showForm && (
        <div className="card p-5 space-y-2.5">
          <h2 className="text-sm font-bold text-navy">Tidak bisa hadir di kelas?</h2>
          <p className="text-xs text-muted leading-relaxed">
            Magang, sakit, di luar kampus, atau mengikuti kegiatan daring tidak menghilangkan hak pilih Anda. Ajukan verifikasi susulan;
            bila disetujui KPUM, Anda memilih lewat sistem yang sama dan suara Anda masuk ke penghitungan yang sama.
          </p>
          <button type="button" onClick={() => setShowForm(true)} className="btn-ghost">Ajukan verifikasi susulan</button>
        </div>
      )}

      {canApplyRemote && showForm && (
        <form onSubmit={submitRemote} noValidate className="card p-5 sm:p-6 space-y-4">
          <div>
            <h2 className="text-base font-bold text-navy">Pengajuan verifikasi susulan</h2>
            <p className="text-xs text-muted mt-0.5">KPUM akan memeriksa identitas dan alasan Anda sebelum memberi akses memilih.</p>
          </div>

          {formError && (
            <div role="alert" className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
              <span>{formError}</span>
            </div>
          )}

          <div className="space-y-1.5">
            <label htmlFor="kategori" className="block text-sm font-semibold text-ink">Alasan tidak dapat hadir</label>
            <select id="kategori" className="field" value={category} onChange={(e) => setCategory(e.target.value as RemoteCategory | '')}>
              <option value="">Pilih alasan…</option>
              {REMOTE_CATEGORIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
            </select>
            {catHint && <p className="text-[11px] text-muted">{catHint}</p>}
          </div>

          <div className="space-y-1.5">
            <label htmlFor="alasan" className="block text-sm font-semibold text-ink">Keterangan</label>
            <textarea id="alasan" className="field min-h-24" maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Jelaskan singkat dan jelas, termasuk perkiraan waktu Anda kembali bila ada." />
            <div className="text-[11px] text-muted text-right">{reason.length}/1000</div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="bukti" className="block text-sm font-semibold text-ink">Tautan bukti <span className="font-normal text-muted">(opsional)</span></label>
            <input id="bukti" className="field" type="url" inputMode="url" maxLength={2000} value={evidence} onChange={(e) => setEvidence(e.target.value)} placeholder="https://… (mis. surat tugas/keterangan di penyimpanan daring)" />
            <p className="text-[11px] text-muted">Jangan menautkan dokumen yang memuat data kesehatan rinci. KPUM dapat meminta konfirmasi tambahan.</p>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <button type="button" className="btn-ghost" onClick={() => { setShowForm(false); setFormError(null); }}>Batal</button>
            <button type="submit" disabled={submitting} className="btn-primary">
              {submitting ? (<><Loader2 className="w-4 h-4 animate-spin" />Mengirim…</>) : (<><CheckCircle2 className="w-4 h-4" />Kirim pengajuan</>)}
            </button>
          </div>
        </form>
      )}

      <button type="button" onClick={onLeave} className="w-full text-center text-xs font-semibold text-muted hover:text-navy cursor-pointer py-2">
        Kembali ke halaman masuk
      </button>
    </div>
  );
};
