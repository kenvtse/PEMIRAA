import React, { useState } from 'react';
import { KeyRound, Lock, ShieldCheck, X, AlertTriangle, Loader2 } from 'lucide-react';
import { DepartmentPublicCard, DepartmentResult } from '../../types/pemira';
import { api, errMsg } from '../../lib/api';

interface Props {
  department: DepartmentPublicCard | null;
  departments: DepartmentPublicCard[];
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (result: DepartmentResult) => void;
}

export const DepartmentResultsGate: React.FC<Props> = ({
  department,
  departments,
  isOpen,
  onClose,
  onSuccess,
}) => {
  const [selectedCode, setSelectedCode] = useState<string>(department?.code || departments[0]?.code || 'TKI');
  const [tokenInput, setTokenInput] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [isLocked, setIsLocked] = useState<boolean>(false);
  const [retryAfter, setRetryAfter] = useState<number | null>(null);

  // Sync selected code when department prop changes
  React.useEffect(() => {
    if (department?.code) {
      setSelectedCode(department.code);
    }
  }, [department]);

  if (!isOpen) return null;

  const currentDept = departments.find((d) => d.code === selectedCode) || department;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanToken = tokenInput.trim();
    if (!cleanToken) {
      setError('Masukkan token akses 12-karakter dari amplop tersegel saksi (format: XXXX-XXXX-XXXX).');
      return;
    }

    setLoading(true);
    setError(null);
    setIsLocked(false);

    try {
      const res = await api.openDepartmentResults(selectedCode, cleanToken);
      // Bersihkan input token segera dari memori komponen (keamanan token)
      setTokenInput('');
      onSuccess(res);
    } catch (err: any) {
      setTokenInput(''); // Kosongkan input setelah gagal
      if (err?.status === 'LOCKED' || err?.http === 423) {
        setIsLocked(true);
        setRetryAfter(err?.extra?.retryAfter || 300);
        setError('Ruang hasil jurusan ini dikunci sementara (5 menit) karena terlalu banyak percobaan salah berturut-turut.');
      } else if (err?.status === 'INVALID_TOKEN' || err?.http === 401) {
        const left = err?.extra?.attemptsLeft;
        setError(
          left !== undefined
            ? `Token akses tidak cocok untuk jurusan ini. Sisa percobaan: ${left} kali sebelum dikunci 5 menit.`
            : 'Token akses tidak valid atau telah kedaluwarsa. Periksa kembali amplop resmi saksi jurusan.'
        );
      } else {
        setError(errMsg(err));
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-navy/60 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="relative w-full max-w-md bg-white rounded-3xl shadow-2xl border border-line p-6 sm:p-7 space-y-5">
        <button
          onClick={onClose}
          className="absolute top-5 right-5 w-8 h-8 rounded-full bg-surface hover:bg-slate-200 flex items-center justify-center text-muted hover:text-navy cursor-pointer transition-colors"
          aria-label="Tutup"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-brand/10 text-brand flex items-center justify-center shrink-0">
            <KeyRound className="w-6 h-6" />
          </div>
          <div>
            <span className="text-[11px] font-bold tracking-wider uppercase text-brand">Akses Saksi &amp; Pembina</span>
            <h2 className="text-lg font-extrabold text-navy leading-snug">Ruang Hasil Per Jurusan</h2>
          </div>
        </div>

        <p className="text-xs text-muted leading-relaxed">
          Sesuai SOP PEMIRA POLMED 2026, rincian perolehan suara tingkat jurusan hanya dapat dibuka menggunakan
          <strong> Token Akses Resmi</strong> dari amplop tersegel yang diserahkan KPUM kepada Ketua HMJ, Saksi Paslon, dan Dosen Pembina.
        </p>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label className="text-xs font-bold text-navy">Pilih Jurusan</label>
            <select
              value={selectedCode}
              onChange={(e) => {
                setSelectedCode(e.target.value);
                setError(null);
              }}
              disabled={loading || isLocked}
              className="w-full px-3.5 py-2.5 rounded-xl border border-line bg-surface text-sm font-semibold text-navy focus:outline-none focus:ring-2 focus:ring-brand/30"
            >
              {departments.map((d) => (
                <option key={d.code} value={d.code}>
                  [{d.code}] {d.name}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-bold text-navy flex items-center justify-between">
              <span>Token Akses Amplop</span>
              <span className="text-[10px] text-muted font-normal">12 Karakter (Aman)</span>
            </label>
            <div className="relative">
              <input
                type="text"
                value={tokenInput}
                onChange={(e) => {
                  setTokenInput(e.target.value.toUpperCase());
                  setError(null);
                }}
                disabled={loading || isLocked}
                placeholder={`Contoh: XXXX-XXXX-XXXX atau ${selectedCode}-XXXX-XXXX-XXXX`}
                autoComplete="off"
                spellCheck="false"
                maxLength={24}
                className="w-full pl-3.5 pr-10 py-2.5 rounded-xl border border-line bg-surface text-sm font-mono tracking-wider font-semibold text-navy uppercase placeholder:normal-case placeholder:font-sans placeholder:font-normal placeholder:text-muted/60 focus:outline-none focus:ring-2 focus:ring-brand/30"
              />
              <div className="absolute right-3 top-1/2 -translate-y-1/2 text-muted">
                <Lock className="w-4 h-4" />
              </div>
            </div>
            <p className="text-[10px] text-muted">
              Token tidak disimpan di peramban dan akan terkunci otomatis setelah 15 menit.
            </p>
          </div>

          {error && (
            <div
              role="alert"
              className={`p-3.5 rounded-xl border text-xs flex items-start gap-2.5 ${
                isLocked
                  ? 'bg-rose-50 border-rose-200 text-rose-800'
                  : 'bg-amber-50 border-amber-200 text-amber-800'
              }`}
            >
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-current" />
              <div className="space-y-0.5">
                <div className="font-bold">{isLocked ? 'Akses Terkunci Sementara' : 'Verifikasi Gagal'}</div>
                <div>{error}</div>
                {retryAfter && (
                  <div className="text-[11px] font-semibold mt-1">
                    Silakan tunggu sekitar {Math.ceil(retryAfter / 60)} menit lagi.
                  </div>
                )}
              </div>
            </div>
          )}

          <div className="pt-2 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              disabled={loading}
              className="px-4 py-2 rounded-xl border border-line text-xs font-bold text-muted hover:text-navy cursor-pointer transition-colors"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={loading || isLocked || !tokenInput.trim()}
              className="px-5 py-2 rounded-xl bg-brand hover:bg-brand-deep text-white text-xs font-bold shadow-md shadow-brand/20 flex items-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed transition-all"
            >
              {loading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Memverifikasi...</span>
                </>
              ) : (
                <>
                  <ShieldCheck className="w-4 h-4" />
                  <span>Buka Ruang Hasil</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
