import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, ChevronRight, Copy, Loader2, Lock, Play, RefreshCw, Search, Square, UserCheck } from 'lucide-react';
import {
  ApiError, ClassStudentRow, ClassSummary, DeptSummary, ProdiSummary, api, errMsg,
} from '../../lib/api';
import { STATE_LABEL, STATE_STYLE, StudentState, fmtDateTime, studentState } from '../common/verification';

interface Props {
  /** BAWASRA: hanya memantau. KPUM: boleh membuka/menutup sesi dan memverifikasi. */
  readOnly?: boolean;
  /** Dipanggil setelah aksi yang mengubah angka (agar ringkasan di tab lain ikut segar). */
  onChanged?: () => void;
}

const SESSION_BADGE: Record<ClassSummary['sessionStatus'], { label: string; cls: string }> = {
  NOT_STARTED: { label: 'Belum dimulai', cls: 'bg-slate-100 text-slate-700' },
  IN_PROGRESS: { label: 'Berlangsung', cls: 'bg-emerald-100 text-emerald-800' },
  COMPLETED: { label: 'Selesai', cls: 'bg-sky-100 text-sky-800' },
};

const Bar: React.FC<{ pct: number }> = ({ pct }) => (
  <div className="h-2 rounded-full bg-line overflow-hidden" role="img" aria-label={`Partisipasi ${pct}%`}>
    <div className="h-full rounded-full bg-linear-to-r from-brand to-leaf" style={{ width: `${Math.min(100, Math.max(0, pct))}%` }} />
  </div>
);

const Mini: React.FC<{ label: string; value: number; tone?: string }> = ({ label, value, tone = 'text-navy' }) => (
  <div className="rounded-xl bg-surface/70 border border-line px-3 py-2">
    <div className="text-[10px] text-muted leading-tight">{label}</div>
    <div className={`text-base font-extrabold tabular-nums ${tone}`}>{value.toLocaleString('id-ID')}</div>
  </div>
);

type Counts = Pick<DeptSummary, 'totalDpt' | 'verifiedCount' | 'votedCount' | 'unverifiedCount'> & { remotePendingCount?: number; participationPct?: number };

const CountsGrid: React.FC<{ c: Counts }> = ({ c }) => (
  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
    <Mini label="Total DPT" value={c.totalDpt} />
    <Mini label="Terverifikasi" value={c.verifiedCount} tone="text-sky-700" />
    <Mini label="Sudah memilih" value={c.votedCount} tone="text-emerald-700" />
    <Mini label="Belum diverifikasi" value={c.unverifiedCount} tone="text-amber-700" />
  </div>
);

/** Polling ringan: panggil `fn` sekarang lalu tiap `ms` selama tab terlihat. */
function usePoll(fn: () => Promise<void>, ms: number, key: string) {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    let alive = true;
    const run = () => { if (alive) ref.current().catch(() => undefined); };
    run();
    const id = setInterval(() => { if (document.visibilityState === 'visible') run(); }, ms);
    return () => { alive = false; clearInterval(id); };
  }, [ms, key]);
}

export const ClassHierarchy: React.FC<Props> = ({ readOnly = false, onChanged }) => {
  const [dept, setDept] = useState<DeptSummary | null>(null);
  const [prodi, setProdi] = useState<ProdiSummary | null>(null);
  const [cls, setCls] = useState<ClassSummary | null>(null);

  const [depts, setDepts] = useState<DeptSummary[]>([]);
  const [prodis, setProdis] = useState<ProdiSummary[]>([]);
  const [classes, setClasses] = useState<ClassSummary[]>([]);
  const [students, setStudents] = useState<ClassStudentRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);

  const level = cls ? 3 : prodi ? 2 : dept ? 1 : 0;

  const guard = async (fn: () => Promise<void>) => {
    try { await fn(); setError(null); setUpdatedAt(new Date()); } catch (e) { setError(errMsg(e)); } finally { setLoading(false); }
  };

  const loadLevel = useCallback(() => guard(async () => {
    if (level === 0) setDepts((await api.hierDepartments()).departments);
    else if (level === 1 && dept) setProdis((await api.hierProdi(dept.id)).prodi);
    else if (level === 2 && prodi) setClasses((await api.hierClasses(prodi.id)).classes);
    else if (level === 3 && cls) {
      const [cl, st] = await Promise.all([api.hierClasses(cls.prodiId), api.classStudents(cls.id)]);
      const fresh = cl.classes.find((c) => c.id === cls.id);
      if (fresh) setCls(fresh);
      setClasses(cl.classes);
      setStudents(st.students);
    }
  }), [level, dept, prodi, cls?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  usePoll(loadLevel, level === 3 ? 10_000 : 30_000, `${level}:${dept?.id}:${prodi?.id}:${cls?.id}`);

  const go = (d: DeptSummary | null, p: ProdiSummary | null, c: ClassSummary | null) => {
    setLoading(true); setError(null); setStudents([]); setDept(d); setProdi(p); setCls(c);
  };

  const crumbs = (
    <nav aria-label="Navigasi bertingkat" className="flex flex-wrap items-center gap-1 text-xs">
      <button className={`font-semibold ${level === 0 ? 'text-navy' : 'text-brand hover:underline cursor-pointer'}`} onClick={() => go(null, null, null)}>Semua jurusan</button>
      {dept && (<><ChevronRight className="w-3.5 h-3.5 text-muted" /><button className={`font-semibold ${level === 1 ? 'text-navy' : 'text-brand hover:underline cursor-pointer'}`} onClick={() => go(dept, null, null)}>{dept.name}</button></>)}
      {prodi && (<><ChevronRight className="w-3.5 h-3.5 text-muted" /><button className={`font-semibold ${level === 2 ? 'text-navy' : 'text-brand hover:underline cursor-pointer'}`} onClick={() => go(dept, prodi, null)}>{prodi.name}</button></>)}
      {cls && (<><ChevronRight className="w-3.5 h-3.5 text-muted" /><span className="font-semibold text-navy">{cls.className}</span></>)}
    </nav>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        {crumbs}
        <div className="flex items-center gap-2 text-[11px] text-muted">
          {updatedAt && <span>Diperbarui {updatedAt.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).replace(/\./g, ':')} · otomatis</span>}
          <button type="button" onClick={() => loadLevel()} className="inline-flex items-center gap-1 font-semibold text-brand cursor-pointer" aria-label="Muat ulang">
            <RefreshCw className="w-3.5 h-3.5" />Muat ulang
          </button>
        </div>
      </div>

      {error && (
        <div role="alert" className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" /><span>{error}</span>
        </div>
      )}
      {loading && <div className="flex justify-center py-10 text-muted"><Loader2 className="w-5 h-5 animate-spin" /></div>}

      {!loading && level === 0 && (
        <div className="grid gap-3 md:grid-cols-2">
          {depts.map((d) => (
            <button key={d.id} onClick={() => go(d, null, null)} className="card p-4 text-left space-y-3 hover:border-brand/40 hover:shadow-md transition cursor-pointer">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="font-bold text-navy">{d.name}</div>
                  <div className="text-[11px] text-muted">{d.prodiCount} program studi · {d.classCount} kelas</div>
                </div>
                <ChevronRight className="w-4 h-4 text-muted shrink-0 mt-1" />
              </div>
              <CountsGrid c={d} />
              <div className="space-y-1"><div className="flex justify-between text-[11px] text-muted"><span>Partisipasi</span><strong className="text-ink">{d.participationPct.toLocaleString('id-ID')}%</strong></div><Bar pct={d.participationPct} /></div>
            </button>
          ))}
          {depts.length === 0 && !error && <p className="text-sm text-muted">Belum ada data jurusan.</p>}
        </div>
      )}

      {!loading && level === 1 && (
        <div className="grid gap-3 md:grid-cols-2">
          {prodis.map((p) => (
            <button key={p.id} onClick={() => go(dept, p, null)} className="card p-4 text-left space-y-3 hover:border-brand/40 hover:shadow-md transition cursor-pointer">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="font-bold text-navy">{p.name}</div>
                  <div className="text-[11px] text-muted">{p.code} · {p.classCount} kelas{p.remotePendingCount > 0 && <span className="text-amber-700 font-semibold"> · {p.remotePendingCount} pengajuan susulan</span>}</div>
                </div>
                <ChevronRight className="w-4 h-4 text-muted shrink-0 mt-1" />
              </div>
              <CountsGrid c={p} />
              <Bar pct={p.participationPct} />
            </button>
          ))}
          {prodis.length === 0 && !error && <p className="text-sm text-muted">Jurusan ini belum memiliki program studi.</p>}
        </div>
      )}

      {!loading && level === 2 && (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {classes.map((c) => (
            <button key={c.id} onClick={() => go(dept, prodi, c)} className="card p-4 text-left space-y-3 hover:border-brand/40 hover:shadow-md transition cursor-pointer">
              <div className="flex items-start justify-between gap-2">
                <div className="font-bold text-navy">{c.className}</div>
                <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${SESSION_BADGE[c.sessionStatus].cls}`}>Sesi: {SESSION_BADGE[c.sessionStatus].label}</span>
              </div>
              <CountsGrid c={c} />
              {c.remotePendingCount > 0 && <div className="text-[11px] font-semibold text-amber-700">{c.remotePendingCount} mahasiswa mengajukan verifikasi susulan</div>}
            </button>
          ))}
          {classes.length === 0 && !error && <p className="text-sm text-muted">Program studi ini belum memiliki kelas aktif.</p>}
        </div>
      )}

      {!loading && level === 3 && cls && (
        <ClassDetail cls={cls} students={students} readOnly={readOnly} onChanged={() => { loadLevel(); onChanged?.(); }} />
      )}
    </div>
  );
};

// ---------------------------------------------------------------------------
type Filter = 'ALL' | StudentState;
const FILTERS: { key: Filter; label: string }[] = [
  { key: 'ALL', label: 'Semua' },
  { key: 'UNVERIFIED', label: 'Belum diverifikasi' },
  { key: 'REMOTE_PENDING', label: 'Pengajuan susulan' },
  { key: 'VERIFIED', label: 'Terverifikasi' },
  { key: 'VOTED', label: 'Sudah memilih' },
  { key: 'REJECTED', label: 'Ditolak' },
  { key: 'INELIGIBLE', label: 'Tidak memenuhi syarat' },
];

const ClassDetail: React.FC<{ cls: ClassSummary; students: ClassStudentRow[]; readOnly: boolean; onChanged: () => void }> = ({ cls, students, readOnly, onChanged }) => {
  const [filter, setFilter] = useState<Filter>('ALL');
  const [q, setQ] = useState('');
  const [busyNim, setBusyNim] = useState<string | null>(null);
  const [toast, setToast] = useState<{ ok: boolean; text: string } | null>(null);
  const [mode, setMode] = useState<'LURING' | 'DARING'>('LURING');
  const [location, setLocation] = useState('');
  const [sessBusy, setSessBusy] = useState(false);
  const [issuedCode, setIssuedCode] = useState<string | null>(null);

  const active = cls.sessionStatus === 'IN_PROGRESS';
  const notify = (ok: boolean, text: string) => { setToast({ ok, text }); setTimeout(() => setToast(null), 5000); };

  const states = useMemo(() => students.map((s) => ({ s, st: studentState(s) })), [students]);
  const count = (k: StudentState) => states.filter((x) => x.st === k).length;
  const visible = states.filter(({ s, st }) =>
    (filter === 'ALL' || st === filter) &&
    (!q.trim() || s.nim.startsWith(q.trim()) || s.fullName.toLowerCase().includes(q.trim().toLowerCase())));

  const startSession = async () => {
    if (sessBusy) return;
    setSessBusy(true);
    try {
      const r = await api.startClassSession(cls.id, mode, location.trim() || undefined);
      setIssuedCode(r.sessionCode);
      notify(true, `Sesi kelas ${cls.className} dibuka.`);
      onChanged();
    } catch (e) {
      notify(false, errMsg(e));
      if (e instanceof ApiError && e.status === 'SESSION_ALREADY_OPEN') onChanged();
    } finally { setSessBusy(false); }
  };

  const closeSession = async () => {
    if (!cls.sessionId || sessBusy) return;
    const left = states.filter((x) => x.st === 'UNVERIFIED').length;
    if (!window.confirm(`Tutup sesi kelas ${cls.className}?${left ? `\n\n${left} mahasiswa masih belum diverifikasi. Mereka tetap dapat mengajukan verifikasi susulan.` : ''}`)) return;
    setSessBusy(true);
    try { await api.closeClassSession(cls.sessionId); setIssuedCode(null); notify(true, 'Sesi kelas ditutup.'); onChanged(); }
    catch (e) { notify(false, errMsg(e)); } finally { setSessBusy(false); }
  };

  const verify = async (s: ClassStudentRow) => {
    if (busyNim || !cls.sessionId) return;
    if (!window.confirm(`Verifikasi ${s.fullName} (NIM ${s.nim})?\n\nPastikan Anda sudah memeriksa identitas orangnya secara langsung (mis. KTM) dan ia hadir di kelas ini.`)) return;
    setBusyNim(s.nim);
    try { const r = await api.verifyStudent(s.nim, cls.sessionId); notify(true, r.message ?? 'Terverifikasi.'); onChanged(); }
    catch (e) { notify(false, errMsg(e)); onChanged(); } finally { setBusyNim(null); }
  };

  const beUnvoted = cls.totalDpt - cls.votedCount;
  const copy = () => issuedCode && navigator.clipboard?.writeText(issuedCode).then(() => notify(true, 'Kode disalin.')).catch(() => undefined);

  return (
    <div className="space-y-4">
      <div className="card p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div>
            <div className="text-[11px] text-muted">{cls.departmentName} › {cls.prodiName}</div>
            <h3 className="text-lg font-extrabold text-navy">Kelas {cls.className}{cls.semester ? ` · Semester ${cls.semester}` : ''}</h3>
          </div>
          <span className={`self-start rounded-full px-3 py-1 text-[11px] font-bold ${SESSION_BADGE[cls.sessionStatus].cls}`}>
            Sesi: {SESSION_BADGE[cls.sessionStatus].label}
            {cls.sessionMode && ` · ${cls.sessionMode === 'LURING' ? 'Luring' : 'Daring'}`}
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
          <Mini label="Mahasiswa di DPT" value={cls.totalDpt} />
          <Mini label="Sudah diverifikasi" value={cls.verifiedCount} tone="text-sky-700" />
          <Mini label="Sudah memberi suara" value={cls.votedCount} tone="text-emerald-700" />
          <Mini label="Belum memberi suara" value={beUnvoted} tone="text-slate-700" />
          <Mini label="Belum hadir / belum diverifikasi" value={cls.unverifiedCount} tone="text-amber-700" />
          <Mini label="Pengajuan susulan" value={cls.remotePendingCount} tone="text-amber-700" />
        </div>
        {cls.sessionOpenedAt && (
          <div className="text-[11px] text-muted">
            Dibuka {fmtDateTime(cls.sessionOpenedAt)}{cls.sessionClosedAt && <> · ditutup {fmtDateTime(cls.sessionClosedAt)}</>}
          </div>
        )}

        {!readOnly && (
          <div className="rounded-xl border border-line bg-surface/60 p-3 space-y-3">
            {active ? (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <p className="text-xs text-muted">Sesi sedang berlangsung. Verifikasi mahasiswa satu per satu di daftar di bawah.</p>
                <button type="button" onClick={closeSession} disabled={sessBusy} className="inline-flex items-center justify-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2 text-xs font-bold text-rose-700 hover:bg-rose-100 cursor-pointer disabled:opacity-60">
                  <Square className="w-3.5 h-3.5" />Tutup sesi kelas
                </button>
              </div>
            ) : (
              <div className="grid sm:grid-cols-[auto_1fr_auto] gap-2 items-end">
                <label className="text-xs font-semibold text-ink">Mode
                  <select className="field mt-1 py-2 text-xs" value={mode} onChange={(e) => setMode(e.target.value as 'LURING' | 'DARING')}>
                    <option value="LURING">Luring (di kelas)</option>
                    <option value="DARING">Daring</option>
                  </select>
                </label>
                <label className="text-xs font-semibold text-ink">Lokasi / tautan rapat <span className="font-normal text-muted">(opsional)</span>
                  <input className="field mt-1 py-2 text-xs" maxLength={120} value={location} onChange={(e) => setLocation(e.target.value)} placeholder="Mis. Ruang A.3.2" />
                </label>
                <button type="button" onClick={startSession} disabled={sessBusy} className="inline-flex items-center justify-center gap-2 rounded-xl bg-navy px-4 py-2.5 text-xs font-bold text-white hover:bg-brand cursor-pointer disabled:opacity-60">
                  {sessBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}Buka sesi kelas
                </button>
              </div>
            )}
            {issuedCode && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 space-y-1.5" role="status">
                <div className="text-[11px] font-bold text-amber-900">Kode sesi kelas — ditampilkan SEKALI. Bagikan hanya kepada mahasiswa kelas ini.</div>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-2xl tracking-[0.3em] font-extrabold text-navy">{issuedCode}</span>
                  <button type="button" onClick={copy} className="inline-flex items-center gap-1 text-xs font-semibold text-brand cursor-pointer"><Copy className="w-3.5 h-3.5" />Salin</button>
                </div>
                <p className="text-[11px] text-amber-900">Kode hanya dipakai bila pengaturan Pemira mewajibkan kode sesi. Setelah halaman ini ditutup kode tidak dapat dilihat lagi.</p>
              </div>
            )}
          </div>
        )}
        {readOnly && <p className="text-[11px] text-muted flex items-center gap-1.5"><Lock className="w-3.5 h-3.5" />Mode pengawasan: BAWASRA hanya memantau; verifikasi dan pembukaan sesi dilakukan KPUM.</p>}
      </div>

      {toast && (
        <div role="status" className={`flex items-start gap-2 rounded-xl border p-3 text-xs font-medium ${toast.ok ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-rose-200 bg-rose-50 text-rose-800'}`}>
          {toast.ok ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}<span>{toast.text}</span>
        </div>
      )}

      <div className="card p-4 sm:p-5 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <h4 className="text-sm font-bold text-navy">Daftar mahasiswa kelas ({students.length})</h4>
          <div className="relative w-full lg:w-64">
            <Search className="w-4 h-4 text-muted absolute left-3 top-2.5" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cari NIM atau nama…" className="w-full pl-9 pr-3 py-2 text-xs rounded-xl border border-line focus:outline-hidden focus:border-brand" />
          </div>
        </div>
        <div className="flex gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none]">
          {FILTERS.map((f) => {
            const n = f.key === 'ALL' ? students.length : count(f.key as StudentState);
            return (
              <button key={f.key} type="button" onClick={() => setFilter(f.key)} className={`shrink-0 rounded-full px-3 py-1.5 text-[11px] font-semibold border cursor-pointer transition-colors ${filter === f.key ? 'bg-navy text-white border-navy' : 'bg-white text-muted border-line hover:border-brand/40'}`}>
                {f.label} ({n})
              </button>
            );
          })}
        </div>

        {!readOnly && !active && states.some((x) => x.st === 'UNVERIFIED' || x.st === 'REJECTED' || x.st === 'REMOTE_PENDING') && (
          <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">Buka sesi kelas lebih dulu untuk dapat memverifikasi mahasiswa yang hadir.</p>
        )}

        <ul className="divide-y divide-line border border-line rounded-xl overflow-hidden">
          {visible.map(({ s, st }) => {
            const canVerify = !readOnly && (st === 'UNVERIFIED' || st === 'REJECTED' || st === 'REMOTE_PENDING');
            return (
              <li key={s.id} className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4 px-3 sm:px-4 py-3 bg-white">
                <div className="min-w-0 flex-1">
                  <div className="font-semibold text-sm text-ink truncate">{s.fullName}</div>
                  <div className="font-mono text-[11px] text-muted">{s.nim}</div>
                </div>
                <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                  <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${STATE_STYLE[st]}`}>{STATE_LABEL[st]}</span>
                  {st === 'VOTED' && s.votedChannel && <span className="text-[10px] text-muted">{s.votedChannel === 'LURING' ? 'luring' : 'daring'} · {fmtDateTime(s.participationRecordedAt)}</span>}
                  {st === 'VERIFIED' && <span className="text-[10px] text-muted">{s.verificationMethod === 'REMOTE_REQUEST' ? 'via pengajuan susulan' : 'di kelas'} · {fmtDateTime(s.verifiedAt)}</span>}
                  {canVerify && (
                    <button type="button" disabled={!active || busyNim === s.nim} onClick={() => verify(s)} title={active ? 'Verifikasi identitas' : 'Buka sesi kelas dulu'} className="inline-flex items-center gap-1.5 rounded-lg bg-navy px-3 py-1.5 text-[11px] font-bold text-white hover:bg-brand cursor-pointer disabled:opacity-40 disabled:pointer-events-none">
                      {busyNim === s.nim ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <UserCheck className="w-3.5 h-3.5" />}Verifikasi
                    </button>
                  )}
                </div>
              </li>
            );
          })}
          {visible.length === 0 && <li className="px-4 py-8 text-center text-xs text-muted bg-white">Tidak ada mahasiswa pada filter ini.</li>}
        </ul>
        <p className="text-[11px] text-muted">Pilihan kandidat tidak pernah ditampilkan kepada KPUM maupun BAWASRA; daftar ini hanya memuat status verifikasi dan partisipasi.</p>
      </div>
    </div>
  );
};
