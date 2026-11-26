import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  BadgeCheck,
  CheckCircle2,
  Clock,
  Download,
  FileCheck2,
  Lock,
  Printer,
  Shield,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import { Candidate, DepartmentResult } from '../../types/pemira';
import { api } from '../../lib/api';
import { LogoMark } from '../common/ui';

interface Props {
  result: DepartmentResult;
  candidates: Candidate[];
  onBack: () => void;
  onLock: () => void;
}

const BAR = ['bg-brand', 'bg-leaf', 'bg-gold', 'bg-sky', 'bg-navy'];

export const DepartmentResultsView: React.FC<Props> = ({
  result,
  candidates,
  onBack,
  onLock,
}) => {
  // Inactivity timer: 15 menit (900 detik)
  const [secondsLeft, setSecondsLeft] = useState<number>(15 * 60);

  useEffect(() => {
    const timer = setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          clearInterval(timer);
          handleLock();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(timer);
  }, []);

  const handleLock = async () => {
    try {
      await api.lockDepartmentSession();
    } catch {
      // ignore
    }
    onLock();
  };

  const byTicket = new Map(candidates.map((c) => [Number(c.orderNumber), c]));
  const results = result.results;
  const winnerVotes = Math.max(0, ...results.map((r) => r.votes));
  const leaders = results.filter((r) => r.votes === winnerVotes && winnerVotes > 0);
  const minutes = Math.floor(secondsLeft / 60);
  const seconds = secondsLeft % 60;

  return (
    <div className="min-h-dvh bg-surface">
      {/* Print Stylesheet khusus Berita Acara Resmi */}
      <style>{`
        @media print {
          body { background: white !important; color: black !important; font-size: 11pt !important; }
          .no-print { display: none !important; }
          .print-only { display: block !important; }
          .card-print { border: 1px solid #000 !important; box-shadow: none !important; border-radius: 0 !important; }
          @page { margin: 1.5cm; size: A4 portrait; }
        }
        @media screen {
          .print-only { display: none !important; }
        }
      `}</style>

      {/* Header Interaktif */}
      <header className="sticky top-0 z-30 bg-white/90 backdrop-blur-md border-b border-line no-print">
        <div className="mx-auto max-w-4xl px-4 h-14 flex items-center justify-between">
          <button
            onClick={onBack}
            className="inline-flex items-center gap-2 text-sm font-semibold text-muted hover:text-navy cursor-pointer transition-colors"
          >
            <ArrowLeft className="w-4 h-4" /> Kembali ke Hasil Kampus
          </button>

          <div className="flex items-center gap-3">
            <div className="hidden sm:flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-50 border border-amber-200 text-amber-900 text-xs font-semibold">
              <Clock className="w-3.5 h-3.5 text-amber-600" />
              <span>Kunci otomatis: {minutes}:{seconds < 10 ? `0${seconds}` : seconds}</span>
            </div>
            <button
              onClick={handleLock}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-800 text-xs font-bold cursor-pointer transition-colors"
            >
              <Lock className="w-3.5 h-3.5" /> Kunci Ruang Hasil
            </button>
          </div>
        </div>
      </header>

      {/* Konten Halaman */}
      <main className="mx-auto max-w-4xl px-4 py-8 space-y-6">
        {/* Banner Dokumen Resmi */}
        <div className="card p-6 sm:p-7 border-l-4 border-l-brand space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <span className="px-2.5 py-0.5 rounded-md bg-brand text-white text-[11px] font-extrabold uppercase tracking-wider">
                  {result.department.code}
                </span>
                <span className="text-xs font-bold text-muted uppercase tracking-wider">
                  Berita Acara Resmi Tingkat Jurusan
                </span>
              </div>
              <h1 className="text-2xl font-black text-navy tracking-tight">
                {result.department.name}
              </h1>
              <p className="text-xs text-muted font-mono">
                No. BA: <span className="font-bold text-navy">{result.baNumber}</span>
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0 no-print">
              <button
                onClick={() => window.print()}
                className="px-4 py-2 rounded-xl border border-line bg-white hover:bg-surface text-xs font-bold text-navy shadow-xs flex items-center gap-2 cursor-pointer transition-colors"
              >
                <Printer className="w-4 h-4 text-brand" /> Cetak Berita Acara
              </button>
            </div>
          </div>

          <div className="pt-2 border-t border-line/60 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-muted">
            <div className="flex items-center gap-1.5">
              <Shield className="w-4 h-4 text-emerald-600" />
              <span>Status: <strong className="text-emerald-700">Disahkan KPUM</strong></span>
            </div>
            {result.certifiedAt && (
              <div>
                Waktu Pengesahan: <strong className="text-ink">{new Date(result.certifiedAt).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' })} WIB</strong>
              </div>
            )}
          </div>
        </div>

        {/* Metrik & Status Rekonsiliasi */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="card p-4 space-y-1">
            <div className="text-[11px] text-muted font-semibold">Total Surat Suara Jurusan</div>
            <div className="text-2xl font-black text-navy">{result.totalBallots.toLocaleString('id-ID')}</div>
            <div className="text-[10px] text-muted">Surat suara sah di kotak suara</div>
          </div>

          <div className="card p-4 space-y-1">
            <div className="text-[11px] text-muted font-semibold">Hak Pilih Digunakan</div>
            <div className="text-2xl font-black text-navy">{result.totalVoted.toLocaleString('id-ID')}</div>
            <div className="text-[10px] text-muted">Mahasiswa berhak yang memilih</div>
          </div>

          <div className="card p-4 space-y-1 bg-emerald-50/60 border-emerald-200">
            <div className="text-[11px] text-emerald-900 font-semibold flex items-center gap-1">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> Rekonsiliasi Saksi
            </div>
            <div className="text-lg font-black text-emerald-800">
              {result.reconciled ? '100% Cocok' : 'Ada Selisih'}
            </div>
            <div className="text-[10px] text-emerald-700">
              {result.reconciled ? 'Kotak suara = Pemilih (0 selisih)' : 'Perlu investigasi KPUM/BAWASRA'}
            </div>
          </div>

          <div className="card p-4 space-y-1">
            <div className="text-[11px] text-muted font-semibold">Kontribusi Suara Kampus</div>
            <div className="text-2xl font-black text-brand">{result.campusContributionPct}%</div>
            <div className="text-[10px] text-muted">dari {result.totalCampusVotes.toLocaleString('id-ID')} total kampus</div>
          </div>
        </div>

        {/* Perlindungan Kerahasiaan (Threshold < 30) */}
        {result.thresholdProtected ? (
          <div className="card p-6 border-amber-200 bg-amber-50/70 space-y-3">
            <div className="flex items-center gap-2.5 text-amber-900 font-bold text-sm">
              <ShieldAlert className="w-5 h-5 text-amber-600 shrink-0" />
              <span>Perlindungan Kerahasiaan Suara (Ambang Batas Minimum)</span>
            </div>
            <p className="text-xs text-amber-950/80 leading-relaxed">
              Sesuai regulasi PEMIRA POLMED 2026 Bab V, perolehan suara sebuah jurusan tidak dipublikasikan secara rincian
              per paslon apabila jumlah suara sahnya kurang dari 30 suara ({result.totalBallots} suara tercatat).
              Hal ini diberlakukan demi menjaga kerahasiaan pilihan individu pemilih. Seluruh suara di jurusan ini tetap
              <strong> sah 100%</strong> dan telah terhitung secara penuh pada akumulasi hasil total kampus.
            </p>
          </div>
        ) : (
          /* Perolehan Suara Pasangan Calon di Jurusan Ini */
          <section className="card p-5 sm:p-6 space-y-5" aria-label="Perolehan suara jurusan">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-navy">Perolehan Suara di {result.department.name}</h2>
                <p className="text-xs text-muted">Dihitung dari surat suara sah pemilih terdaftar jurusan ini</p>
              </div>

              {leaders.length === 1 && (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 text-emerald-800 text-[11px] font-bold px-3 py-1">
                  <BadgeCheck className="w-3.5 h-3.5" /> Paslon {String(leaders[0].ticketNumber).padStart(2, '0')} Unggul di Jurusan
                </span>
              )}
            </div>

            <ul className="space-y-4">
              {results.map((r, i) => {
                const c = byTicket.get(r.ticketNumber);
                const isWinner = leaders.length === 1 && leaders[0].ticketNumber === r.ticketNumber;

                return (
                  <li
                    key={r.ticketNumber}
                    className={`p-4 rounded-2xl border transition-all ${
                      isWinner ? 'bg-amber-50/40 border-amber-200 shadow-xs' : 'bg-white border-line'
                    }`}
                  >
                    <div className="flex items-baseline justify-between gap-3 text-sm">
                      <div className="min-w-0">
                        <span className="font-extrabold text-navy">
                          Paslon {String(r.ticketNumber).padStart(2, '0')}
                        </span>
                        {c && (
                          <span className="text-muted text-xs">
                            {' '}· {c.chairpersonName} &amp; {c.viceChairpersonName}
                          </span>
                        )}
                        {r.tagline && (
                          <div className="text-[11px] text-muted italic mt-0.5 line-clamp-1">
                            "{r.tagline}"
                          </div>
                        )}
                      </div>

                      <div className="shrink-0 text-right tabular-nums">
                        <span className="text-base font-black text-navy">{r.votes.toLocaleString('id-ID')}</span>
                        <span className="text-xs text-muted"> suara</span>
                        <div className="text-xs font-bold text-brand">{r.percentage}%</div>
                      </div>
                    </div>

                    <div className="h-3 rounded-full bg-line overflow-hidden mt-3" role="img" aria-label={`Paslon ${r.ticketNumber}: ${r.percentage}%`}>
                      <div
                        className={`h-full rounded-full transition-all duration-500 ${BAR[i % BAR.length]}`}
                        style={{ width: `${Math.min(100, Math.max(0, r.percentage))}%` }}
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        {/* Hash & Informasi Integritas Kriptografis */}
        <section className="card p-5 text-xs text-muted space-y-2 border-line bg-slate-50/50">
          <div className="flex items-center gap-2 font-bold text-navy text-xs">
            <FileCheck2 className="w-4 h-4 text-brand" />
            <span>Verifikasi Integritas Kotak Suara Jurusan</span>
          </div>
          <p className="text-[11px] text-muted leading-relaxed">
            Hash kriptografis di bawah ini dihasilkan secara deterministik dari seluruh surat suara jurusan ini
            saat proses rekapitulasi disahkan. Nilai ini harus sama persis dengan yang tercantum pada Berita Acara Fisik:
          </p>
          <div className="p-2.5 rounded-xl bg-white border border-line font-mono text-[11px] text-navy break-all select-all">
            {result.resultHash}
          </div>
        </section>

        {/* TAMPILAN KHUSUS CETAK BERITA ACARA RESMI (Hanya Muncul Saat Print / PDF) */}
        <div className="print-only card-print p-8 space-y-6 text-black bg-white">
          <div className="text-center pb-4 border-b-2 border-black space-y-1">
            <div className="text-xs font-bold uppercase tracking-widest">Politeknik Negeri Medan</div>
            <div className="text-base font-black uppercase">Komisi Pemilihan Umum Mahasiswa (KPUM) 2026</div>
            <div className="text-xs">Sekretariat: Gedung Direktorat Lt. 2 Kampus POLMED Medan</div>
            <div className="text-sm font-bold pt-2 underline uppercase">
              Berita Acara Rekapitulasi Suara Tingkat Jurusan
            </div>
            <div className="text-xs font-mono">Nomor: {result.baNumber}</div>
          </div>

          <p className="text-xs leading-relaxed text-justify">
            Pada hari ini setelah selesainya pemungutan suara PEMIRA POLMED 2026, telah dilaksanakan pembukaan dan
            pemeriksaan hasil perolehan suara untuk <strong>Jurusan {result.department.name}</strong> dengan rincian
            sebagai berikut:
          </p>

          <table className="w-full text-xs border-collapse border border-black">
            <thead>
              <tr className="bg-slate-100">
                <th className="border border-black p-2 text-center w-12">No</th>
                <th className="border border-black p-2 text-left">Pasangan Calon</th>
                <th className="border border-black p-2 text-center w-28">Perolehan Suara</th>
                <th className="border border-black p-2 text-center w-24">Persentase</th>
              </tr>
            </thead>
            <tbody>
              {result.results.map((r) => (
                <tr key={r.ticketNumber}>
                  <td className="border border-black p-2 text-center font-bold">{String(r.ticketNumber).padStart(2, '0')}</td>
                  <td className="border border-black p-2">Paslon {r.ticketNumber} — {r.tagline}</td>
                  <td className="border border-black p-2 text-center font-bold">{r.votes.toLocaleString('id-ID')}</td>
                  <td className="border border-black p-2 text-center">{r.percentage}%</td>
                </tr>
              ))}
              <tr className="font-bold bg-slate-50">
                <td colSpan={2} className="border border-black p-2 text-right">TOTAL SUARA SAH JURUSAN:</td>
                <td className="border border-black p-2 text-center">{result.totalBallots.toLocaleString('id-ID')}</td>
                <td className="border border-black p-2 text-center">100.0%</td>
              </tr>
              <tr className="font-bold bg-slate-50">
                <td colSpan={2} className="border border-black p-2 text-right">PEMILIH MENGGUNAKAN HAK PILIH:</td>
                <td className="border border-black p-2 text-center">{result.totalVoted.toLocaleString('id-ID')}</td>
                <td className="border border-black p-2 text-center">
                  {result.reconciled ? 'COCOK (0 SELISIH)' : 'ADA SELISIH'}
                </td>
              </tr>
            </tbody>
          </table>

          <div className="text-[10px] space-y-1 font-mono">
            <div>Result Hash: {result.resultHash}</div>
            <div>Waktu Cetak: {new Date().toLocaleString('id-ID')}</div>
          </div>

          <div className="pt-6 grid grid-cols-3 gap-6 text-center text-xs">
            <div className="space-y-12">
              <div>Saksi Ketua HMJ,</div>
              <div className="border-t border-black pt-1 font-bold">(................................................)</div>
            </div>
            <div className="space-y-12">
              <div>Saksi BAWASRA Jurusan,</div>
              <div className="border-t border-black pt-1 font-bold">(................................................)</div>
            </div>
            <div className="space-y-12">
              <div>Ketua KPUM Polmed 2026,</div>
              <div className="border-t border-black pt-1 font-bold">(................................................)</div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
};
