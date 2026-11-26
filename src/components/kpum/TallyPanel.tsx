import React, { useCallback, useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Loader2, Lock } from 'lucide-react';
import { TallyRun, api, errMsg } from '../../lib/api';

/**
 * Penutupan, rekapitulasi, dan pengesahan hasil. Pemisahan tugas ditegakkan database:
 * rekap hanya setelah pemilihan ditutup, dan yang mengesahkan harus petugas berbeda dari yang menjalankan rekap.
 */
export const TallyPanel: React.FC<{ electionStatus: string; onChanged: () => void }> = ({ electionStatus, onChanged }) => {
  const [runs, setRuns] = useState<TallyRun[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(() => api.tally().then((r) => setRuns(r.runs)).catch(() => undefined), []);
  useEffect(() => { load(); }, [load, electionStatus]);

  const act = async (key: string, fn: () => Promise<{ status: string; message?: string }>, okText: string) => {
    if (busy) return;
    setBusy(key);
    setMsg(null);
    try {
      await fn();
      setMsg({ ok: true, text: okText });
      await load();
      onChanged();
    } catch (e) {
      setMsg({ ok: false, text: errMsg(e) });
    } finally {
      setBusy(null);
    }
  };

  const closeElection = () => {
    if (!window.confirm('Tutup pemilihan sekarang? Pemilih tidak dapat lagi masuk atau mengirim suara.')) return;
    act('close', () => api.setElectionStatus('CLOSED'), 'Pemilihan ditutup.');
  };
  const certify = (id: string) => {
    if (!window.confirm('Sahkan hasil ini? Setelah disahkan, hasil tampil di dashboard publik.')) return;
    act(`cert-${id}`, () => api.certify(id), 'Hasil disahkan dan dipublikasikan.');
  };

  const closed = ['CLOSED', 'TALLYING', 'CERTIFIED', 'ARCHIVED'].includes(electionStatus);

  return (
    <div className="bg-white p-6 rounded-2xl border border-[#D9E8F4] shadow-sm space-y-4">
      <div>
        <h3 className="text-base font-bold text-[#0B3A66]">Penutupan &amp; Rekapitulasi</h3>
        <p className="text-xs text-[#52687D] mt-1">
          Status Pemira: <span className="font-mono font-bold text-[#0B3A66]">{electionStatus}</span>. Rekap hanya dapat dijalankan setelah ditutup;
          pengesahan harus dilakukan petugas yang berbeda dari penjalan rekap.
        </p>
      </div>

      {msg && (
        <div role="status" className={`flex items-start gap-2 rounded-xl border p-3 text-xs font-medium ${msg.ok ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-rose-200 bg-rose-50 text-rose-800'}`}>
          {msg.ok ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
          <span>{msg.text}</span>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <button onClick={closeElection} disabled={closed || !!busy} className="px-3.5 py-2 rounded-lg bg-rose-600 text-white text-xs font-bold disabled:opacity-40 cursor-pointer inline-flex items-center gap-2">
          {busy === 'close' && <Loader2 className="w-4 h-4 animate-spin" />} Tutup pemilihan
        </button>
        <button onClick={() => act('run', () => api.runTally(), 'Rekapitulasi dijalankan.')} disabled={!closed || electionStatus === 'CERTIFIED' || !!busy} className="px-3.5 py-2 rounded-lg bg-[#0B3A66] text-white text-xs font-bold disabled:opacity-40 cursor-pointer inline-flex items-center gap-2">
          {busy === 'run' && <Loader2 className="w-4 h-4 animate-spin" />} Jalankan rekap
        </button>
      </div>

      {runs.length > 0 && (
        <div className="overflow-x-auto border border-[#D9E8F4] rounded-xl">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#F1F8FD] text-[#0B3A66] font-bold border-b border-[#D9E8F4]">
              <tr><th className="py-2.5 px-3">Waktu</th><th className="py-2.5 px-3">Surat suara</th><th className="py-2.5 px-3">Hak pilih terpakai</th><th className="py-2.5 px-3">Cocok</th><th className="py-2.5 px-3">Status</th><th className="py-2.5 px-3" /></tr>
            </thead>
            <tbody className="divide-y divide-[#D9E8F4]">
              {runs.map((r) => (
                <tr key={r.id}>
                  <td className="py-2.5 px-3 font-mono">{new Date(r.startedAt).toLocaleString('id-ID')}</td>
                  <td className="py-2.5 px-3 font-mono">{r.totalBallots ?? '-'}</td>
                  <td className="py-2.5 px-3 font-mono">{r.totalVoted ?? '-'}</td>
                  <td className="py-2.5 px-3">{r.reconciled === null ? '-' : r.reconciled ? 'Ya' : <strong className="text-rose-700">TIDAK</strong>}</td>
                  <td className="py-2.5 px-3 font-semibold">{r.status}</td>
                  <td className="py-2.5 px-3 text-right">
                    {r.status === 'COMPLETED' && r.reconciled && (
                      <button onClick={() => certify(r.id)} disabled={!!busy} className="px-3 py-1.5 rounded-lg bg-[#00903C] text-white font-bold disabled:opacity-50 cursor-pointer inline-flex items-center gap-1.5">
                        <Lock className="w-3.5 h-3.5" /> Sahkan
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
