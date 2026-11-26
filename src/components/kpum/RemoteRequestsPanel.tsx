import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, ExternalLink, Info, Loader2, RefreshCw, XCircle } from 'lucide-react';
import { RemoteRequestRow, api, errMsg } from '../../lib/api';
import { CATEGORY_LABEL, fmtDateTime, safeHttpUrl } from '../common/verification';

type Tab = 'PENDING' | 'APPROVED' | 'REJECTED';

interface Props {
  /** Dilaporkan ke induk untuk lencana jumlah permohonan menunggu. */
  onPendingCount?: (n: number) => void;
  onChanged?: () => void;
}

/**
 * Jalur B: pemilih yang tidak hadir di kelas. KPUM memeriksa identitas & alasan, lalu menyetujui/menolak.
 * Persetujuan wajib mencatat DASAR pemeriksaan identitas (masuk audit log). Cara pemeriksaan jarak jauh
 * yang sah (video call, konfirmasi dosen/pembimbing, dsb.) harus ditetapkan KPUM/kampus — sistem tidak memutuskannya.
 */
export const RemoteRequestsPanel: React.FC<Props> = ({ onPendingCount, onChanged }) => {
  const [rows, setRows] = useState<RemoteRequestRow[]>([]);
  const [tab, setTab] = useState<Tab>('PENDING');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState<{ nim: string; decision: 'APPROVE' | 'REJECT' } | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ ok: boolean; text: string } | null>(null);
  const cb = useRef(onPendingCount);
  cb.current = onPendingCount;

  const load = useCallback(async () => {
    try {
      const r = (await api.remoteRequests()).requests;
      setRows(r);
      cb.current?.(r.filter((x) => x.verificationStatus === 'REMOTE_PENDING').length);
      setError(null);
    } catch (e) { setError(errMsg(e)); } finally { setLoading(false); }
  }, []);

  useEffect(() => {
    load();
    const id = setInterval(() => { if (document.visibilityState === 'visible') load(); }, 20_000);
    return () => clearInterval(id);
  }, [load]);

  const group = (r: RemoteRequestRow): Tab => (r.verificationStatus === 'REMOTE_PENDING' ? 'PENDING' : r.verificationStatus === 'REJECTED' ? 'REJECTED' : 'APPROVED');
  const counts = { PENDING: 0, APPROVED: 0, REJECTED: 0 } as Record<Tab, number>;
  rows.forEach((r) => { counts[group(r)]++; });
  const shown = rows.filter((r) => group(r) === tab);

  const decide = async (r: RemoteRequestRow) => {
    if (!open || busy) return;
    if (note.trim().length < 5) return setToast({ ok: false, text: open.decision === 'APPROVE' ? 'Tuliskan dasar pemeriksaan identitas (min. 5 karakter).' : 'Tuliskan alasan penolakan (min. 5 karakter).' });
    setBusy(true);
    try {
      const res = await api.reviewRemote(r.nim, open.decision, note.trim());
      setToast({ ok: true, text: res.message ?? 'Tersimpan.' });
      setOpen(null); setNote('');
      await load(); onChanged?.();
    } catch (e) { setToast({ ok: false, text: errMsg(e) }); await load(); } finally { setBusy(false); }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-start gap-2 rounded-xl border border-sky-200 bg-sky-50 p-3 text-xs text-sky-900">
        <Info className="w-4 h-4 shrink-0 mt-0.5" />
        <p className="leading-relaxed">
          Mahasiswa yang tidak hadir <strong>tidak kehilangan hak pilih</strong>. Periksa alasan dan identitasnya sesuai prosedur yang disepakati KPUM/kampus,
          lalu putuskan. Bila disetujui, mahasiswa memilih lewat sistem yang sama dan suaranya masuk penghitungan yang sama.
          Dasar pemeriksaan yang Anda tulis dicatat di audit log.
        </p>
      </div>

      <div className="flex items-center justify-between gap-2">
        <div className="flex gap-1.5 overflow-x-auto [scrollbar-width:none]">
          {([['PENDING', 'Menunggu peninjauan'], ['APPROVED', 'Disetujui'], ['REJECTED', 'Ditolak']] as [Tab, string][]).map(([k, label]) => (
            <button key={k} type="button" onClick={() => setTab(k)} className={`shrink-0 rounded-full px-3 py-1.5 text-[11px] font-semibold border cursor-pointer ${tab === k ? 'bg-navy text-white border-navy' : 'bg-white text-muted border-line'}`}>
              {label} ({counts[k]})
            </button>
          ))}
        </div>
        <button type="button" onClick={() => { setLoading(true); load(); }} className="inline-flex items-center gap-1 text-[11px] font-semibold text-brand cursor-pointer"><RefreshCw className="w-3.5 h-3.5" />Muat ulang</button>
      </div>

      {error && <div role="alert" className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800"><AlertCircle className="w-4 h-4 shrink-0" /><span>{error}</span></div>}
      {toast && (
        <div role="status" className={`flex items-start gap-2 rounded-xl border p-3 text-xs font-medium ${toast.ok ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-rose-200 bg-rose-50 text-rose-800'}`}>
          {toast.ok ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}<span>{toast.text}</span>
        </div>
      )}
      {loading && <div className="flex justify-center py-8 text-muted"><Loader2 className="w-5 h-5 animate-spin" /></div>}

      <ul className="space-y-3">
        {shown.map((r) => {
          const url = safeHttpUrl(r.evidenceUrl);
          const isOpen = open?.nim === r.nim;
          return (
            <li key={r.eligibilityId} className="card p-4 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                <div>
                  <div className="font-bold text-navy">{r.fullName}</div>
                  <div className="text-[11px] text-muted"><span className="font-mono">{r.nim}</span> · {r.prodiName ?? '-'} · {r.className ?? '-'} · {r.departmentName ?? '-'}</div>
                </div>
                <span className="self-start rounded-full bg-amber-100 text-amber-800 px-2.5 py-0.5 text-[10px] font-bold">{r.category ? CATEGORY_LABEL[r.category] ?? r.category : '-'}</span>
              </div>
              <p className="text-sm text-ink whitespace-pre-wrap break-words rounded-lg bg-surface/70 border border-line p-3">{r.reason || '(tanpa keterangan)'}</p>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-muted">
                <span>Diajukan {fmtDateTime(r.submittedAt)}</span>
                {url ? (
                  <a href={url} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex items-center gap-1 font-semibold text-brand hover:underline">
                    Buka bukti<ExternalLink className="w-3 h-3" />
                  </a>
                ) : r.evidenceUrl ? <span className="text-rose-700">Tautan bukti tidak valid</span> : <span>Tanpa tautan bukti</span>}
                {r.reviewerName && <span>Ditinjau oleh {r.reviewerName} · {fmtDateTime(r.verifiedAt)}</span>}
              </div>
              {r.verificationStatus === 'REJECTED' && r.rejectionReason && <div className="text-xs text-rose-800 bg-rose-50 border border-rose-200 rounded-lg p-2.5">Alasan penolakan: {r.rejectionReason}</div>}

              {r.verificationStatus === 'REMOTE_PENDING' && !isOpen && (
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => { setOpen({ nim: r.nim, decision: 'APPROVE' }); setNote(''); setToast(null); }} className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-800 cursor-pointer"><CheckCircle2 className="w-3.5 h-3.5" />Setujui</button>
                  <button type="button" onClick={() => { setOpen({ nim: r.nim, decision: 'REJECT' }); setNote(''); setToast(null); }} className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2 text-xs font-bold text-rose-700 hover:bg-rose-100 cursor-pointer"><XCircle className="w-3.5 h-3.5" />Tolak</button>
                </div>
              )}

              {isOpen && open && (
                <div className="rounded-xl border border-line bg-surface/60 p-3 space-y-2">
                  <label className="block text-xs font-semibold text-ink" htmlFor={`n-${r.eligibilityId}`}>
                    {open.decision === 'APPROVE' ? 'Dasar pemeriksaan identitas (wajib, dicatat di audit log)' : 'Alasan penolakan (wajib; dilihat petugas, bukan publik)'}
                  </label>
                  <textarea id={`n-${r.eligibilityId}`} className="field min-h-20 text-xs" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)}
                    placeholder={open.decision === 'APPROVE' ? 'Mis. identitas dikonfirmasi lewat video call dengan KTM + konfirmasi dosen pembimbing magang.' : 'Mis. bukti tidak dapat diverifikasi; mohon hadir di sesi kelas.'} />
                  <div className="flex justify-end gap-2">
                    <button type="button" onClick={() => setOpen(null)} className="rounded-lg border border-line bg-white px-3 py-1.5 text-xs font-semibold text-muted cursor-pointer">Batal</button>
                    <button type="button" disabled={busy} onClick={() => decide(r)} className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-1.5 text-xs font-bold text-white cursor-pointer disabled:opacity-60 ${open.decision === 'APPROVE' ? 'bg-emerald-700 hover:bg-emerald-800' : 'bg-rose-700 hover:bg-rose-800'}`}>
                      {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}{open.decision === 'APPROVE' ? 'Konfirmasi persetujuan' : 'Konfirmasi penolakan'}
                    </button>
                  </div>
                </div>
              )}
            </li>
          );
        })}
        {!loading && shown.length === 0 && <li className="card p-8 text-center text-sm text-muted">Tidak ada permohonan pada kategori ini.</li>}
      </ul>
    </div>
  );
};
