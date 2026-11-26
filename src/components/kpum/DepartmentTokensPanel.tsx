import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  KeyRound,
  Lock,
  Printer,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  X,
  Loader2,
} from 'lucide-react';
import { DepartmentTokenStatus, IssuedDepartmentToken } from '../../types/pemira';
import { api, errMsg } from '../../lib/api';

interface Props {
  electionStatus: string;
}

const formatDeptToken = (tok: string): string => {
  const clean = tok.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  if (clean.length === 12) {
    return `${clean.slice(0, 4)}-${clean.slice(4, 8)}-${clean.slice(8, 12)}`;
  }
  return tok;
};

export const DepartmentTokensPanel: React.FC<Props> = ({ electionStatus }) => {
  const [tokens, setTokens] = useState<DepartmentTokenStatus[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [actionLoading, setActionLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Modal untuk menampilkan token yang baru diterbitkan (one-time reveal)
  const [newTokensModal, setNewTokensModal] = useState<IssuedDepartmentToken[] | null>(null);

  // Modal pencabutan token
  const [revokingToken, setRevokingToken] = useState<DepartmentTokenStatus | null>(null);
  const [revokeReason, setRevokeReason] = useState<string>('');

  const loadTokens = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.departmentTokens();
      setTokens(res.tokens);
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadTokens();
  }, []);

  const isCertified = electionStatus === 'CERTIFIED' || electionStatus === 'ARCHIVED';

  // Terbitkan token semua jurusan
  const handleIssueAll = async () => {
    if (!window.confirm('Terbitkan token ruang hasil untuk seluruh jurusan? Token sebelumnya akan otomatis dicabut.')) {
      return;
    }
    setActionLoading(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await api.issueDepartmentTokens();
      setNewTokensModal(res.tokens);
      setSuccessMsg('Token ruang hasil seluruh jurusan berhasil diterbitkan.');
      await loadTokens();
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setActionLoading(false);
    }
  };

  // Cabut token
  const handleRevoke = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!revokingToken) return;
    if (revokeReason.trim().length < 5) {
      setError('Alasan pencabutan wajib diisi minimal 5 karakter.');
      return;
    }
    setActionLoading(true);
    try {
      await api.revokeDepartmentToken(revokingToken.id, revokeReason.trim());
      setSuccessMsg(`Token jurusan ${revokingToken.departmentName} berhasil dicabut.`);
      setRevokingToken(null);
      setRevokeReason('');
      await loadTokens();
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setActionLoading(false);
    }
  };

  // Terbitkan ulang satu jurusan
  const handleReissueSingle = async (deptId: string, deptName: string) => {
    if (!window.confirm(`Terbitkan ulang token untuk jurusan ${deptName}? Token lama akan langsung dicabut.`)) {
      return;
    }
    setActionLoading(true);
    try {
      const res = await api.reissueDepartmentToken(deptId);
      setNewTokensModal([res.token]);
      setSuccessMsg(`Token baru untuk jurusan ${deptName} berhasil diterbitkan.`);
      await loadTokens();
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setActionLoading(false);
    }
  };

  // Buka kunci token jurusan yang terkunci karena batas percobaan salah
  const handleUnlock = async (tok: DepartmentTokenStatus) => {
    if (!window.confirm(`Buka kunci akses token untuk jurusan ${tok.departmentName}? Jumlah percobaan salah akan direset.`)) return;
    setActionLoading(true);
    try {
      await api.unlockDepartmentToken(tok.id);
      setSuccessMsg(`Kunci token jurusan ${tok.departmentName} berhasil dibuka.`);
      await loadTokens();
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setActionLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Stylesheet cetak amplop tanda terima saksi */}
      <style>{`
        @media print {
          body { background: white !important; color: black !important; font-size: 10pt !important; }
          .no-print { display: none !important; }
          .print-slip { page-break-after: always; display: block !important; border: 2px dashed #000; padding: 20px; margin-bottom: 30px; }
        }
      `}</style>

      {/* Header Panel */}
      <div className="bg-white p-6 rounded-2xl border border-[#D9E8F4] shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <span className="p-2 rounded-xl bg-amber-50 text-amber-700">
              <KeyRound className="w-5 h-5" />
            </span>
            <h2 className="text-lg font-black text-[#0B3A66]">Token Ruang Hasil Per Jurusan</h2>
          </div>
          <p className="text-xs text-[#52687D]">
            Kelola token akses ruang hasil jurusan untuk amplop tersegel saksi (Ketua HMJ, Saksi Paslon, BAWASRA Jurusan, dan Pembina).
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <button
            onClick={loadTokens}
            disabled={loading}
            className="p-2.5 rounded-xl border border-line bg-surface hover:bg-slate-200 text-muted hover:text-navy cursor-pointer transition-colors"
            title="Muat Ulang Status"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>

          <button
            onClick={handleIssueAll}
            disabled={!isCertified || actionLoading}
            className={`px-4 py-2.5 rounded-xl text-xs font-bold flex items-center gap-2 transition-all shadow-sm ${
              isCertified
                ? 'bg-amber-600 hover:bg-amber-700 text-white cursor-pointer'
                : 'bg-slate-200 text-slate-400 cursor-not-allowed'
            }`}
          >
            {actionLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <KeyRound className="w-4 h-4" />}
            <span>Terbitkan Token Seluruh Jurusan</span>
          </button>
        </div>
      </div>

      {!isCertified && (
        <div className="p-4 rounded-xl border border-amber-200 bg-amber-50/70 text-xs text-amber-900 flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <div className="font-bold">Pemilihan Belum Disahkan (Status: {electionStatus})</div>
            <div>
              Sesuai standar operasional (SOP), tombol penerbitan token jurusan hanya aktif setelah rekapitulasi disahkan oleh KPUM (status <strong>CERTIFIED</strong>).
              Hal ini memastikan angka perolehan suara tidak dapat dibuka sebelum pengesahan resmi.
            </div>
          </div>
        </div>
      )}

      {error && (
        <div className="p-4 rounded-xl border border-rose-200 bg-rose-50 text-xs text-rose-800 flex items-center justify-between">
          <span>{error}</span>
          <button onClick={() => setError(null)} className="text-rose-500 hover:text-rose-700 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {successMsg && (
        <div className="p-4 rounded-xl border border-emerald-200 bg-emerald-50 text-xs text-emerald-800 flex items-center justify-between">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            {successMsg}
          </span>
          <button onClick={() => setSuccessMsg(null)} className="text-emerald-500 hover:text-emerald-700 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Tabel Status Token Jurusan */}
      <div className="bg-white rounded-2xl border border-[#D9E8F4] shadow-xs overflow-hidden">
        <div className="p-5 border-b border-line flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold text-[#0B3A66]">Daftar Status Token Jurusan</h3>
            <p className="text-[11px] text-muted">
              Token plaintext tidak disimpan di database demi keamanan. Hanya hash SHA-256 yang tersimpan.
            </p>
          </div>
          <span className="text-xs text-muted font-mono">{tokens.length} Jurusan Terdata</span>
        </div>

        {tokens.length === 0 && !loading && (
          <div className="p-12 text-center text-xs text-muted space-y-2">
            <KeyRound className="w-8 h-8 text-slate-300 mx-auto" />
            <p className="font-semibold text-navy">Belum ada token jurusan yang diterbitkan</p>
            <p>Klik tombol "Terbitkan Token Seluruh Jurusan" setelah hasil pemilihan disahkan.</p>
          </div>
        )}

        {tokens.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-surface text-muted uppercase text-[10px] font-bold tracking-wider border-b border-line">
                <tr>
                  <th className="px-4 py-3">Jurusan</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Waktu Terbit</th>
                  <th className="px-4 py-3">Batas Berlaku</th>
                  <th className="px-4 py-3">Terakhir Digunakan</th>
                  <th className="px-4 py-3">Percobaan Gagal</th>
                  <th className="px-4 py-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {tokens.map((tok) => {
                  const isLocked = tok.lockedUntil && new Date(tok.lockedUntil) > new Date();
                  return (
                    <tr key={tok.id} className="hover:bg-slate-50 transition-colors">
                      <td className="px-4 py-3 font-semibold text-navy">
                        <div className="flex items-center gap-2">
                          <span className="px-2 py-0.5 rounded bg-surface border border-line font-mono font-bold text-[10px]">
                            {tok.departmentCode}
                          </span>
                          <span>{tok.departmentName}</span>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        {tok.status === 'ISSUED' && !isLocked && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 font-bold text-[10px] border border-emerald-200">
                            <CheckCircle2 className="w-3 h-3" /> Aktif
                          </span>
                        )}
                        {tok.status === 'ISSUED' && isLocked && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-50 text-rose-800 font-bold text-[10px] border border-rose-200">
                            <Lock className="w-3 h-3" /> Terkunci (5 Min)
                          </span>
                        )}
                        {tok.status === 'REVOKED' && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 font-bold text-[10px] border border-slate-300">
                            Dicabut
                          </span>
                        )}
                        {tok.status === 'EXPIRED' && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 font-bold text-[10px] border border-amber-200">
                            Kedaluwarsa
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-muted">
                        {new Date(tok.issuedAt).toLocaleString('id-ID', { dateStyle: 'short', timeStyle: 'short' })}
                      </td>
                      <td className="px-4 py-3 text-muted">
                        {new Date(tok.expiresAt).toLocaleString('id-ID', { dateStyle: 'short', timeStyle: 'short' })}
                      </td>
                      <td className="px-4 py-3 text-muted">
                        {tok.lastUsedAt
                          ? new Date(tok.lastUsedAt).toLocaleString('id-ID', { dateStyle: 'short', timeStyle: 'short' })
                          : <span className="text-slate-400 italic">Belum dibuka</span>}
                      </td>
                      <td className="px-4 py-3">
                        <span className={`font-mono ${tok.failedAttempts > 0 ? 'text-rose-600 font-bold' : 'text-muted'}`}>
                          {tok.failedAttempts} kali
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="flex items-center justify-end gap-2">
                          {tok.status === 'ISSUED' && isLocked && (
                            <button
                              onClick={() => handleUnlock(tok)}
                              disabled={actionLoading}
                              className="px-2.5 py-1 rounded-lg border border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100 text-[11px] font-bold cursor-pointer transition-colors"
                            >
                              Buka Kunci
                            </button>
                          )}
                          {tok.status === 'ISSUED' && (
                            <button
                              onClick={() => {
                                setRevokingToken(tok);
                                setRevokeReason('');
                              }}
                              className="px-2.5 py-1 rounded-lg border border-rose-200 text-rose-700 hover:bg-rose-50 text-[11px] font-bold cursor-pointer transition-colors"
                            >
                              Cabut
                            </button>
                          )}
                          <button
                            onClick={() => handleReissueSingle(tok.departmentId, tok.departmentName)}
                            disabled={!isCertified || actionLoading}
                            className="px-2.5 py-1 rounded-lg border border-line bg-white hover:bg-surface text-navy text-[11px] font-bold cursor-pointer transition-colors"
                          >
                            Terbitkan Ulang
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* MODAL ONE-TIME REVEAL TOKEN YANG BARU DITERBITKAN */}
      {newTokensModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-navy/70 backdrop-blur-sm animate-in fade-in">
          <div className="relative w-full max-w-2xl bg-white rounded-3xl shadow-2xl border border-line p-6 sm:p-7 space-y-5 max-h-[90vh] overflow-y-auto">
            <button
              onClick={() => setNewTokensModal(null)}
              className="absolute top-5 right-5 w-8 h-8 rounded-full bg-surface hover:bg-slate-200 flex items-center justify-center text-muted hover:text-navy cursor-pointer transition-colors"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-2xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                <ShieldAlert className="w-6 h-6" />
              </div>
              <div>
                <span className="text-[11px] font-bold tracking-wider uppercase text-amber-700">Pemberitahuan Keamanan Penting</span>
                <h3 className="text-lg font-black text-navy">Lembar Token Ruang Hasil Jurusan</h3>
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-900 leading-relaxed space-y-1">
              <p className="font-bold">PERINGATAN: Token hanya ditampilkan satu kali!</p>
              <p>
                Database hanya menyimpan hash kriptografis dari token ini. Segera cetak lembar tanda terima serah terima
                di bawah ini atau salin token untuk dimasukkan ke dalam amplop bersegel saksi.
              </p>
            </div>

            <div className="space-y-3">
              <div className="text-xs font-bold text-navy flex items-center justify-between">
                <span>Daftar Token Terbit ({newTokensModal.length} Jurusan)</span>
                <button
                  onClick={() => window.print()}
                  className="px-3 py-1 rounded-xl bg-navy text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer hover:bg-navy/90"
                >
                  <Printer className="w-3.5 h-3.5" /> Cetak Lembar Amplop
                </button>
              </div>

              <div className="space-y-2.5">
                {newTokensModal.map((t) => (
                  <div key={t.departmentCode} className="p-3.5 rounded-xl border border-line bg-surface flex items-center justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="px-1.5 py-0.5 rounded bg-white font-mono font-bold text-[10px] border border-line">
                          {t.departmentCode}
                        </span>
                        <span className="text-xs font-bold text-navy">{t.departmentName}</span>
                      </div>
                      <div className="text-[10px] text-muted mt-0.5">
                        Berlaku hingga: {new Date(t.expiresAt).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' })} WIB
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <div className="px-3 py-1.5 rounded-lg bg-white border border-brand/40 font-mono font-bold text-xs text-brand tracking-wider select-all">
                        {t.tokenPrefix ? `${t.tokenPrefix}-${formatDeptToken(t.token)}` : formatDeptToken(t.token)}
                      </div>
                      <button
                        onClick={() => {
                          const formatted = t.tokenPrefix ? `${t.tokenPrefix}-${formatDeptToken(t.token)}` : formatDeptToken(t.token);
                          navigator.clipboard.writeText(formatted);
                          alert(`Token untuk ${t.departmentName} disalin! (${formatted})`);
                        }}
                        className="p-1.5 rounded-lg border border-line bg-white hover:bg-slate-100 text-muted hover:text-navy cursor-pointer transition-colors"
                        title="Salin Token"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="pt-2 flex justify-end">
              <button
                onClick={() => setNewTokensModal(null)}
                className="px-5 py-2.5 rounded-xl bg-brand hover:bg-brand-deep text-white text-xs font-bold cursor-pointer transition-colors shadow-sm"
              >
                Saya Telah Menyimpan / Mencetak Token
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL PENCABUTAN TOKEN */}
      {revokingToken && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-navy/60 backdrop-blur-sm animate-in fade-in">
          <div className="relative w-full max-w-md bg-white rounded-3xl shadow-2xl border border-line p-6 space-y-4">
            <button
              onClick={() => setRevokingToken(null)}
              className="absolute top-4 right-4 text-muted hover:text-navy cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>

            <h3 className="text-base font-extrabold text-navy">Cabut Token Akses Jurusan</h3>
            <p className="text-xs text-muted">
              Anda akan mencabut token aktif untuk jurusan <strong>{revokingToken.departmentName}</strong>.
              Token ini tidak akan bisa digunakan lagi untuk membuka ruang hasil.
            </p>

            <form onSubmit={handleRevoke} className="space-y-3 pt-1">
              <div className="space-y-1">
                <label className="text-xs font-bold text-navy">Alasan Pencabutan (Wajib)</label>
                <textarea
                  value={revokeReason}
                  onChange={(e) => setRevokeReason(e.target.value)}
                  placeholder="Misal: Amplop segel saksi rusak / dilaporkan hilang oleh saksi"
                  rows={3}
                  className="w-full p-3 rounded-xl border border-line bg-surface text-xs text-navy focus:outline-none focus:ring-2 focus:ring-brand/30"
                  required
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setRevokingToken(null)}
                  className="px-4 py-2 rounded-xl border border-line text-xs font-bold text-muted hover:text-navy cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={actionLoading || revokeReason.trim().length < 5}
                  className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer transition-colors disabled:opacity-50"
                >
                  {actionLoading ? 'Mencabut...' : 'Konfirmasi Cabut'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
