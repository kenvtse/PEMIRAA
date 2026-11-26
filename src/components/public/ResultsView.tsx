import React, { useEffect, useState } from 'react';
import { ArrowLeft, BadgeCheck, KeyRound, Loader2, Lock, ShieldCheck, ChevronRight } from 'lucide-react';
import { Candidate, DepartmentPublicCard, DepartmentResult, ElectionStats } from '../../types/pemira';
import { PublicResults, api, errMsg } from '../../lib/api';
import { CountUp, LogoMark } from '../common/ui';
import { DepartmentResultsGate } from './DepartmentResultsGate';
import { DepartmentResultsView } from './DepartmentResultsView';

interface Props {
  stats: ElectionStats;
  candidates: Candidate[];
  onBack: () => void;
}

const BAR = ['bg-brand', 'bg-leaf', 'bg-gold', 'bg-sky', 'bg-navy'];

/**
 * Hasil resmi. Server (view api.v_public_results) hanya mengembalikan baris setelah rekap disahkan KPUM
 * dan status Pemira CERTIFIED/ARCHIVED, jadi halaman ini tidak pernah menampilkan perolehan sementara.
 */
export const ResultsView: React.FC<Props> = ({ stats, candidates, onBack }) => {
  const [data, setData] = useState<PublicResults | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [departments, setDepartments] = useState<DepartmentPublicCard[]>([]);

  // Modal gerbang token & tampilan hasil jurusan
  const [selectedDept, setSelectedDept] = useState<DepartmentPublicCard | null>(null);
  const [isGateOpen, setIsGateOpen] = useState<boolean>(false);
  const [activeDeptResult, setActiveDeptResult] = useState<DepartmentResult | null>(null);

  useEffect(() => {
    api.results().then(setData).catch((e) => setError(errMsg(e)));
    api.publicDepartmentsList()
      .then((res) => setDepartments(res.departments))
      .catch(() => {});
  }, []);

  const byTicket = new Map(candidates.map((c) => [Number(c.orderNumber), c]));
  const results = data?.results ?? [];
  const validVotes = results.reduce((a, r) => a + r.votes, 0);
  const winnerVotes = Math.max(0, ...results.map((r) => r.votes));
  const leaders = results.filter((r) => r.votes === winnerVotes && winnerVotes > 0);
  const certifiedAt = results[0]?.certifiedAt ? new Date(results[0].certifiedAt) : null;
  const hash = results[0]?.resultHash;

  // Jika saksi sudah berhasil membuka ruang hasil jurusan tertentu
  if (activeDeptResult) {
    return (
      <DepartmentResultsView
        result={activeDeptResult}
        candidates={candidates}
        onBack={() => setActiveDeptResult(null)}
        onLock={() => setActiveDeptResult(null)}
      />
    );
  }

  const isCertified = Boolean(data?.certified);

  return (
    <div className="min-h-dvh bg-surface">
      <header className="sticky top-0 z-30 bg-white/85 backdrop-blur-md border-b border-line pt-[env(safe-area-inset-top)]">
        <div className="mx-auto max-w-4xl px-4 h-14 flex items-center justify-between">
          <button onClick={onBack} className="inline-flex items-center gap-2 text-sm font-semibold text-muted hover:text-navy cursor-pointer">
            <ArrowLeft className="w-4 h-4" />Kembali
          </button>
          <div className="flex items-center gap-2"><LogoMark size={30} /><span className="text-sm font-extrabold text-navy">Hasil PEMIRA POLMED 2026</span></div>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-4 py-8 space-y-8">
        {!data && !error && <div className="flex justify-center py-16 text-muted"><Loader2 className="w-6 h-6 animate-spin" /></div>}
        {error && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">{error}</div>}

        {data && !data.certified && (
          <div className="card p-8 text-center space-y-3">
            <div className="mx-auto w-14 h-14 rounded-2xl bg-amber-100 text-amber-700 flex items-center justify-center"><Lock className="w-7 h-7" /></div>
            <h1 className="text-xl font-extrabold text-navy">Hasil belum dipublikasikan</h1>
            <p className="text-sm text-muted max-w-md mx-auto">
              Hasil hanya ditampilkan setelah pemungutan suara ditutup, direkapitulasi, dan disahkan KPUM sesuai prosedur.
              Selama pemungutan berlangsung tidak ada perolehan sementara.
            </p>
          </div>
        )}

        {data?.certified && (
          <>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              {[
                ['Suara sah', <CountUp key="a" value={validVotes} />],
                ['Pemilih menggunakan hak pilih', <CountUp key="b" value={stats.votedCount} />],
                ['Total DPT', <CountUp key="c" value={stats.totalDpt} />],
                ['Tingkat partisipasi', <CountUp key="d" value={stats.participationPercentage} decimals={1} suffix="%" />],
              ].map(([label, val]) => (
                <div key={String(label)} className="card p-4">
                  <div className="text-[11px] text-muted">{label}</div>
                  <div className="text-2xl font-extrabold text-navy mt-1">{val}</div>
                </div>
              ))}
            </div>

            <section className="card p-5 sm:p-6 space-y-4" aria-label="Perolehan suara">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-base font-bold text-navy">Perolehan suara pasangan calon (Total Kampus)</h2>
                {leaders.length === 1 && (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 text-emerald-800 text-[11px] font-bold px-3 py-1">
                    <BadgeCheck className="w-3.5 h-3.5" />Paslon {String(leaders[0].ticketNumber).padStart(2, '0')} unggul
                  </span>
                )}
                {leaders.length > 1 && (
                  <span className="rounded-full bg-amber-100 text-amber-800 text-[11px] font-bold px-3 py-1">Suara seri — ikuti keputusan KPUM</span>
                )}
              </div>

              <ul className="space-y-4">
                {results.map((r, i) => {
                  const c = byTicket.get(r.ticketNumber);
                  return (
                    <li key={r.ticketNumber} className="space-y-1.5">
                      <div className="flex items-baseline justify-between gap-3 text-sm">
                        <div className="min-w-0">
                          <span className="font-extrabold text-navy">Paslon {String(r.ticketNumber).padStart(2, '0')}</span>
                          {c && <span className="text-muted"> · {c.chairpersonName} &amp; {c.viceChairpersonName}</span>}
                        </div>
                        <div className="shrink-0 tabular-nums"><strong className="text-ink">{r.votes.toLocaleString('id-ID')}</strong> suara · {r.percentage.toLocaleString('id-ID', { maximumFractionDigits: 2 })}%</div>
                      </div>
                      <div className="h-3 rounded-full bg-line overflow-hidden" role="img" aria-label={`Paslon ${r.ticketNumber}: ${r.percentage}%`}>
                        <div className={`h-full rounded-full ${BAR[i % BAR.length]}`} style={{ width: `${Math.min(100, Math.max(0, r.percentage))}%` }} />
                      </div>
                    </li>
                  );
                })}
              </ul>
              <p className="text-[11px] text-muted">
                Sistem tidak menyediakan suara kosong/tidak sah: setiap suara yang direkam adalah suara untuk salah satu pasangan calon.
                Karena itu jumlah suara sah sama dengan jumlah pemilih yang menggunakan hak pilih.
              </p>
            </section>

            <section className="card p-5 text-xs text-muted space-y-1.5">
              {certifiedAt && <div>Disahkan KPUM: <strong className="text-ink">{certifiedAt.toLocaleString('id-ID', { dateStyle: 'long', timeStyle: 'short' })}</strong></div>}
              {hash && <div className="break-all">Hash hasil (untuk verifikasi berita acara): <span className="font-mono text-ink">{hash}</span></div>}
            </section>

            {/* SEKSI HASIL PER JURUSAN (DENGAN AKSES TOKEN SAKSI) */}
            <section className="space-y-4 pt-2">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h2 className="text-lg font-black text-navy flex items-center gap-2">
                    <KeyRound className="w-5 h-5 text-brand" />
                    <span>Ruang Hasil Per Jurusan</span>
                  </h2>
                  <p className="text-xs text-muted">
                    Rincian perolehan suara per jurusan untuk saksi HMJ, saksi paslon, dan dosen pembina
                  </p>
                </div>
                <button
                  onClick={() => {
                    setSelectedDept(departments[0] || null);
                    setIsGateOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-navy hover:bg-navy/90 text-white text-xs font-bold shadow-xs cursor-pointer transition-colors shrink-0"
                >
                  <ShieldCheck className="w-4 h-4 text-gold" />
                  <span>Masukkan Token Jurusan</span>
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
                {departments.map((dept) => (
                  <div
                    key={dept.id}
                    className="card p-4 sm:p-5 flex flex-col justify-between hover:border-brand/40 transition-all hover:shadow-sm"
                  >
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="px-2 py-0.5 rounded-md bg-surface text-navy font-mono font-bold text-[11px] border border-line">
                          {dept.code}
                        </span>
                        {isCertified ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-bold text-brand">
                            <KeyRound className="w-3 h-3" /> Token Diperlukan
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[11px] font-bold text-muted">
                            <Lock className="w-3 h-3" /> Belum Dibuka
                          </span>
                        )}
                      </div>

                      <h3 className="text-sm font-extrabold text-navy line-clamp-1">{dept.name}</h3>

                      <div className="grid grid-cols-2 gap-2 text-xs pt-1">
                        <div>
                          <div className="text-[10px] text-muted">Total DPT</div>
                          <div className="font-bold text-navy">{dept.totalDpt.toLocaleString('id-ID')}</div>
                        </div>
                        <div>
                          <div className="text-[10px] text-muted">Partisipasi</div>
                          <div className="font-bold text-navy">{dept.participationPct}%</div>
                        </div>
                      </div>
                    </div>

                    <div className="pt-4 border-t border-line/60 mt-3">
                      <button
                        onClick={() => {
                          setSelectedDept(dept);
                          setIsGateOpen(true);
                        }}
                        className="w-full py-2 px-3 rounded-xl bg-surface hover:bg-brand/10 hover:text-brand text-xs font-bold text-navy border border-line flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                      >
                        <span>Buka Hasil {dept.code}</span>
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          </>
        )}
      </main>

      {/* Modal Gerbang Token */}
      <DepartmentResultsGate
        isOpen={isGateOpen}
        department={selectedDept}
        departments={departments}
        onClose={() => setIsGateOpen(false)}
        onSuccess={(result) => {
          setIsGateOpen(false);
          setActiveDeptResult(result);
        }}
      />
    </div>
  );
};

