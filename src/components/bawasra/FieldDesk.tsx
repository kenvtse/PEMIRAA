import React, { useState } from 'react';
import { AlertCircle, CheckCircle2, Droplet, Loader2, Search, Unlock } from 'lucide-react';
import { LookupResult, api, errMsg } from '../../lib/api';

/**
 * Meja lapangan BAWASRA: cek apakah suatu NIM sudah memilih, catat tinta jari, atau lepas sesi yang macet.
 * Semua aturan (tinta hanya untuk yang sudah memilih, kelas daring tanpa tinta) ditegakkan oleh database.
 */
export const FieldDesk: React.FC<{ onChanged: () => void }> = ({ onChanged }) => {
  const [nim, setNim] = useState('');
  const [busy, setBusy] = useState(false);
  const [voter, setVoter] = useState<LookupResult | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [releaseReason, setReleaseReason] = useState('');

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setMessage(null);
    try { await fn(); } catch (e) { setMessage({ ok: false, text: errMsg(e) }); } finally { setBusy(false); }
  };

  const lookup = (n = nim) =>
    run(async () => {
      if (!/^\d{8,12}$/.test(n)) throw new Error('NIM harus 8–12 digit angka.');
      const r = await api.lookup(n);
      setVoter(r.voter);
    });

  const markInk = () =>
    run(async () => {
      const r = await api.markInk(nim);
      setMessage({ ok: r.status === 'OK', text: r.message });
      await lookup();
      onChanged();
    }).catch(() => undefined);

  const release = () =>
    run(async () => {
      const r = await api.releaseSession(nim, releaseReason);
      setMessage({ ok: r.status === 'OK', text: r.message });
      setReleaseReason('');
      await lookup();
    });

  return (
    <div className="bg-white p-5 rounded-2xl border border-[#D9E8F4] shadow-sm space-y-4">
      <div>
        <h3 className="text-base font-bold text-[#0B3A66]">Meja Lapangan</h3>
        <p className="text-xs text-[#52687D] mt-1">
          Ketik NIM mahasiswa untuk memeriksa status, lalu catat tinta jari hanya bila statusnya <strong>sudah memilih</strong>.
        </p>
      </div>

      <form onSubmit={(e) => { e.preventDefault(); lookup(); }} className="flex gap-2">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[#52687D] absolute left-3 top-3" />
          <input
            value={nim}
            onChange={(e) => { setNim(e.target.value.replace(/\D/g, '')); setVoter(null); setMessage(null); }}
            inputMode="numeric"
            maxLength={12}
            placeholder="NIM mahasiswa"
            className="w-full pl-9 pr-3 py-2 text-sm font-mono rounded-xl border border-[#D9E8F4] focus:outline-hidden focus:border-[#0B73BD]"
          />
        </div>
        <button type="submit" disabled={busy} className="px-4 py-2 rounded-xl bg-[#0B3A66] text-white text-xs font-bold disabled:opacity-60 cursor-pointer inline-flex items-center gap-2">
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
          Periksa
        </button>
      </form>

      {message && (
        <div role="status" className={`flex items-start gap-2 rounded-xl border p-3 text-xs font-medium ${message.ok ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-rose-200 bg-rose-50 text-rose-800'}`}>
          {message.ok ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
          <span>{message.text}</span>
        </div>
      )}

      {voter && (
        <div className="rounded-xl border border-[#D9E8F4] bg-[#F1F8FD] p-4 space-y-3 text-xs">
          <div>
            <div className="text-sm font-bold text-[#0B3A66]">{voter.fullName}</div>
            <div className="text-[#52687D]">{voter.prodi} · <span className="font-mono">{voter.className}</span></div>
          </div>
          <div className="flex flex-wrap gap-2">
            <span className={`px-2.5 py-1 rounded-full font-bold border ${voter.hasVoted ? 'bg-emerald-50 text-emerald-800 border-emerald-200' : 'bg-amber-50 text-amber-800 border-amber-200'}`}>
              {voter.hasVoted ? 'Sudah memilih' : 'Belum memilih'}
            </span>
            <span className={`px-2.5 py-1 rounded-full font-bold border ${voter.inkMarked ? 'bg-sky-50 text-sky-800 border-sky-200' : 'bg-white text-slate-600 border-slate-200'}`}>
              {voter.inkMarked ? 'Sudah bertinta' : 'Belum bertinta'}
            </span>
            {voter.hasActiveSession && (
              <span className="px-2.5 py-1 rounded-full font-bold border bg-violet-50 text-violet-800 border-violet-200">Sedang ada sesi aktif</span>
            )}
          </div>

          {voter.hasVoted && !voter.inkMarked && (
            <button onClick={markInk} disabled={busy} className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[#00903C] text-white font-bold disabled:opacity-60 cursor-pointer">
              <Droplet className="w-4 h-4" /> Catat tinta jari
            </button>
          )}
          {!voter.hasVoted && (
            <p className="text-[#52687D]">Belum memilih: <strong>jangan beri tinta</strong>.</p>
          )}

          {voter.hasActiveSession && !voter.hasVoted && (
            <div className="space-y-2 pt-1 border-t border-[#D9E8F4]">
              <label className="block font-semibold text-[#0B3A66]" htmlFor="release-reason">Lepas sesi yang macet (mis. HP mati saat memilih)</label>
              <div className="flex gap-2">
                <input id="release-reason" value={releaseReason} onChange={(e) => setReleaseReason(e.target.value)} placeholder="Alasan (min. 5 karakter)" className="flex-1 px-3 py-2 rounded-lg border border-[#D9E8F4] text-xs" />
                <button onClick={release} disabled={busy || releaseReason.trim().length < 5} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#0B3A66] text-white font-bold disabled:opacity-50 cursor-pointer">
                  <Unlock className="w-4 h-4" /> Lepas
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
