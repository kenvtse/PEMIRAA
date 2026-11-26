/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowLeft, FlaskConical, Play, Square, RotateCcw, CheckCircle2 } from 'lucide-react';
import {
  StudentFlowStep,
  Candidate,
  StudentVoter,
  StaffUser,
  ElectionSchedule,
  Announcement,
  AnomalyReport,
  AuditLogEntry,
  ElectionStats,
  ProdiParticipation,
  HourlyPoint,
} from './types/pemira';
import { ApiError, api } from './lib/api';
import { IS_DEMO } from './lib/demo';

import { LoginScreen } from './components/student/LoginScreen';
import { VoterShell } from './components/student/VoterShell';
import { StepCandidateSelection } from './components/student/StepCandidateSelection';
import { StepVoteConfirmation } from './components/student/StepVoteConfirmation';
import { StepSuccessVote } from './components/student/StepSuccessVote';
import { VotedStatusView } from './components/student/VotedStatusView';
import { WaitingVerification } from './components/student/WaitingVerification';
import { ResultsView } from './components/public/ResultsView';
import { StaffLogin } from './components/auth/StaffLogin';
import { PublicDashboard } from './components/public/PublicDashboard';
import { BawasraDashboard } from './components/bawasra/BawasraDashboard';
import { KpumDashboard } from './components/kpum/KpumDashboard';
import { HelpCenter } from './components/help/HelpCenter';

type View = 'voter' | 'staff-login' | 'help' | 'pantau' | 'results' | 'bawasra' | 'kpum';

const STEP_INDEX: Partial<Record<StudentFlowStep, number>> = {
  'waiting-verification': 0,
  'candidate-selection': 1,
  'vote-confirmation': 2,
  'vote-success': 3,
  'already-voted': 3,
};

const ease = [0.22, 1, 0.36, 1] as const;

const Screen: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <motion.div
    initial={{ opacity: 0, y: 14 }}
    animate={{ opacity: 1, y: 0 }}
    exit={{ opacity: 0, y: -10 }}
    transition={{ duration: 0.3, ease }}
  >
    {children}
  </motion.div>
);

const STEP_ORDER: StudentFlowStep[] = [
  'login',
  'waiting-verification',
  'candidate-selection',
  'vote-confirmation',
  'vote-success',
  'already-voted',
];

const slide = {
  enter: (d: number) => ({ opacity: 0, x: d * 40, scale: 0.99 }),
  center: { opacity: 1, x: 0, scale: 1 },
  exit: (d: number) => ({ opacity: 0, x: d * -40, scale: 0.99 }),
};

/** Perpindahan antar-langkah pemilih: maju meluncur dari kanan, mundur dari kiri. */
const StepScreen: React.FC<{ direction: number; children: React.ReactNode }> = ({ direction, children }) => (
  <motion.div
    custom={direction}
    variants={slide}
    initial="enter"
    animate="center"
    exit="exit"
    transition={{ duration: 0.32, ease }}
  >
    {children}
  </motion.div>
);

const EMPTY_STATS: ElectionStats = {
  totalDpt: 0,
  votedCount: 0,
  unvotedCount: 0,
  participationPercentage: 0,
  lastUpdated: '-',
  status: 'Akan Dibuka',
};

const LOCKED_STATUSES = ['SCHEDULED', 'OPEN', 'CLOSED', 'TALLYING', 'CERTIFIED', 'ARCHIVED'];

export default function App() {
  const [view, setView] = useState<View>('voter');
  const [studentStep, setStudentStep] = useState<StudentFlowStep>('login');

  // Data dari server
  const [electionStats, setElectionStats] = useState<ElectionStats>(EMPTY_STATS);
  const [electionStatus, setElectionStatus] = useState<string>('DRAFT');
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [schedules, setSchedules] = useState<ElectionSchedule[]>([]);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [prodi, setProdi] = useState<ProdiParticipation[]>([]);
  const [hourly, setHourly] = useState<HourlyPoint[]>([]);
  const [students, setStudents] = useState<StudentVoter[]>([]);
  const [anomalies, setAnomalies] = useState<AnomalyReport[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [dptFrozen, setDptFrozen] = useState(false);
  const [bootError, setBootError] = useState<string | null>(null);

  const [loggedInStudent, setLoggedInStudent] = useState<StudentVoter | null>(null);
  const [staffUser, setStaffUser] = useState<StaffUser | null>(null);
  const [provisionalCandidate, setProvisionalCandidate] = useState<Candidate | null>(null);
  const [lastReceiptCode, setLastReceiptCode] = useState<string>('');
  const [lastVoteTimestamp, setLastVoteTimestamp] = useState<string>('');
  const [loginNotice, setLoginNotice] = useState<string | null>(null);
  const [demoBusy, setDemoBusy] = useState(false);
  const [demoMsg, setDemoMsg] = useState<string | null>(null);

  const isDptLocked = dptFrozen || LOCKED_STATUSES.includes(electionStatus);

  // --- Kontrol Simulasi & Demo ---
  const handleActivateDemo = async () => {
    try {
      setDemoBusy(true);
      await api.demoActivate();
      await loadPublic();
      if (staffUser) await loadStaff();
      setDemoMsg('Pemilihan simulasi berhasil dibuka!');
      setTimeout(() => setDemoMsg(null), 3500);
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Gagal membuka demo');
    } finally {
      setDemoBusy(false);
    }
  };

  const handleCloseDemo = async () => {
    try {
      setDemoBusy(true);
      await api.demoClose();
      await loadPublic();
      if (staffUser) await loadStaff();
      setDemoMsg('Pemilihan simulasi berhasil ditutup.');
      setTimeout(() => setDemoMsg(null), 3500);
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Gagal menutup demo');
    } finally {
      setDemoBusy(false);
    }
  };

  const handleResetDemo = async () => {
    if (!window.confirm('Reset data simulasi? Seluruh suara pemilih demo dan status verifikasi akan dikembalikan ke status awal.')) return;
    try {
      setDemoBusy(true);
      await api.demoReset();
      await loadPublic();
      if (staffUser) await loadStaff();
      setLoggedInStudent(null);
      setProvisionalCandidate(null);
      setStudentStep('login');
      setDemoMsg('Data simulasi berhasil direset ke status awal.');
      setTimeout(() => setDemoMsg(null), 3500);
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Gagal mereset demo');
    } finally {
      setDemoBusy(false);
    }
  };

  // --- Pemuatan data -------------------------------------------------------
  const loadPublic = async () => {
    const [ov, t] = await Promise.all([api.overview(), api.turnout()]);
    setElectionStats(ov.stats);
    setElectionStatus(ov.election.status);
    setSchedules(ov.schedules);
    setAnnouncements(ov.announcements);
    setProdi(t.prodi);
    setHourly(t.hourly);
  };

  const loadStaff = async (searchQ = '') => {
    const [ov, v, a, an] = await Promise.all([
      api.staffOverview(),
      api.staffVoters(searchQ),
      api.staffAudit().catch(() => ({ logs: [] as AuditLogEntry[] })),
      api.staffAnomalies().catch(() => ({ anomalies: [] as AnomalyReport[] })),
    ]);
    setElectionStats(ov.stats);
    setElectionStatus(ov.election.status);
    setProdi(ov.prodi);
    setHourly(ov.hourly);
    setStudents(v.voters);
    setAuditLogs(a.logs);
    setAnomalies(an.anomalies);
  };

  useEffect(() => {
    Promise.all([loadPublic(), api.candidates().then((r) => setCandidates(r.candidates))]).catch((e) =>
      setBootError(e instanceof Error ? e.message : 'Gagal memuat data.')
    );
    // Pulihkan sesi petugas (cookie HttpOnly) setelah refresh halaman
    api
      .staffMe()
      .then((r) => setStaffUser(r.user))
      .catch(() => undefined)
  }, []);

  useEffect(() => {
    if (staffUser) loadStaff().catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [staffUser]);

  // Segarkan otomatis tiap 30 detik di dashboard
  useEffect(() => {
    if (view !== 'pantau' && view !== 'bawasra' && view !== 'kpum') return;
    const id = setInterval(() => {
      (staffUser && view !== 'pantau' ? loadStaff() : loadPublic()).catch(() => undefined);
    }, 30_000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, staffUser]);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [view, studentStep]);

  // arah transisi: +1 saat maju, -1 saat mundur
  const stepIdx = STEP_ORDER.indexOf(studentStep);
  const prevStepIdx = useRef(stepIdx);
  const direction = stepIdx >= prevStepIdx.current ? 1 : -1;
  useEffect(() => {
    prevStepIdx.current = stepIdx;
  }, [stepIdx]);

  // --- Penjagaan akses (hanya kenyamanan UI; penegakan sebenarnya di server) ---
  const canSeePantau = !!loggedInStudent?.hasVoted || IS_DEMO;
  let effectiveView: View = view;
  if (view === 'pantau' && !canSeePantau) effectiveView = 'voter';
  if ((view === 'bawasra' || view === 'kpum') && staffUser?.role !== view && staffUser?.role !== 'admin') effectiveView = 'staff-login';

  // --- Alur pemilih --------------------------------------------------------
  const handleLoginSuccess = (student: StudentVoter) => {
    setLoginNotice(null);
    setLoggedInStudent(student);
    setStudentStep('candidate-selection');
  };

  /** NIM terdaftar tapi belum boleh memilih: tunggu verifikasi KPUM (jalur kelas) atau ajukan verifikasi susulan. */
  const handleWaitingVerification = (student: StudentVoter) => {
    setLoginNotice(null);
    setLoggedInStudent(student);
    setStudentStep('waiting-verification');
  };

  const handleVerifiedProceed = (student: StudentVoter) => {
    if (student.hasVoted) return handleAlreadyVotedDirect(student);
    handleLoginSuccess(student);
  };

  const handleAlreadyVotedDirect = (student: StudentVoter) => {
    setLoggedInStudent(student);
    setStudentStep('already-voted');
  };

  const handleSelectCandidate = (candidate: Candidate) => {
    setProvisionalCandidate(candidate);
    setStudentStep('vote-confirmation');
  };

  const handleLogoutStudent = () => {
    api.logout().catch(() => undefined);
    setLoggedInStudent(null);
    setProvisionalCandidate(null);
    setStudentStep('login');
    setView('voter');
  };

  const handleConfirmVote = async () => {
    if (!provisionalCandidate) return;
    try {
      const res = await api.castVote(provisionalCandidate.id);
      const when = new Date(res.votedAt);
      const full =
        when.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' }) +
        ', ' +
        when.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', hour12: false }).replace('.', ':') +
        ' WIB';
      setLastReceiptCode(res.receiptCode);
      setLastVoteTimestamp(full);
      setLoggedInStudent((s) => (s ? { ...s, hasVoted: true, votedAt: full, receiptCode: res.receiptCode } : s));
      loadPublic().catch(() => undefined);
      setStudentStep('vote-success');
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 'ALREADY_VOTED') {
          setLoggedInStudent((s) => (s ? { ...s, hasVoted: true } : s));
          setStudentStep('already-voted');
          return;
        }
        if (err.status === 'SESSION_INVALID' || err.status === 'SESSION_EXPIRED') {
          setLoggedInStudent(null);
          setProvisionalCandidate(null);
          setLoginNotice(err.message);
          setStudentStep('login');
          return;
        }
      }
      throw err; // ditampilkan oleh StepVoteConfirmation
    }
  };

  // --- Petugas -------------------------------------------------------------
  const handleStaffLogin = (user: StaffUser) => {
    setStaffUser(user);
    setView(user.role === 'admin' ? 'kpum' : user.role);
  };

  const handleStaffLogout = () => {
    api.staffLogout().catch(() => undefined);
    setStaffUser(null);
    setStudents([]);
    setAuditLogs([]);
    setAnomalies([]);
    setView('voter');
    setStudentStep('login');
    setLoggedInStudent(null);
    loadPublic().catch(() => undefined);
  };

  const searchTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const handleSearchVoters = (q: string) => {
    clearTimeout(searchTimer.current);
    searchTimer.current = setTimeout(() => {
      api.staffVoters(q.trim()).then((r) => setStudents(r.voters)).catch(() => undefined);
    }, 300);
  };

  const handleAddBawasraFinding = async (anomalyId: string, note: string) => {
    await api.recordFinding(anomalyId, note);
    await loadStaff();
  };

  const handleFreezeDpt = async () => {
    try {
      await api.freezeDpt();
    } catch (e) {
      if (!(e instanceof ApiError && e.status === 'ALREADY_FROZEN')) throw e;
    }
    setDptFrozen(true);
    await loadStaff();
  };

  const handleAddAnnouncement = async (a: { title: string; category: string; summary: string; content: string }) => {
    await api.createAnnouncement(a);
    await Promise.all([loadStaff(), loadPublic()]);
  };

  // --- Navigasi bantuan ----------------------------------------------------
  const openHelp = () => setView('help');
  const closeHelp = () => setView('voter');

  // --- Render --------------------------------------------------------------
  const renderVoterStep = () => {
    if (!loggedInStudent) return null;
    switch (studentStep) {
      case 'waiting-verification':
        return <WaitingVerification student={loggedInStudent} onProceed={handleVerifiedProceed} onLeave={handleLogoutStudent} />;
      case 'candidate-selection':
        return (
          <StepCandidateSelection
            candidates={candidates}
            selectedCandidate={provisionalCandidate}
            onSelectCandidate={handleSelectCandidate}
            onBack={handleLogoutStudent}
          />
        );
      case 'vote-confirmation':
        return provisionalCandidate ? (
          <StepVoteConfirmation
            candidate={provisionalCandidate}
            onConfirmVote={handleConfirmVote}
            onBackToCandidates={() => setStudentStep('candidate-selection')}
          />
        ) : null;
      case 'vote-success':
        return (
          <StepSuccessVote
            receiptCode={lastReceiptCode}
            timestamp={lastVoteTimestamp}
            onLogout={handleLogoutStudent}
            onNavigatePublicDashboard={() => setView('pantau')}
          />
        );
      case 'already-voted':
        return (
          <VotedStatusView
            student={loggedInStudent}
            onLogout={handleLogoutStudent}
            onNavigatePublicDashboard={() => setView('pantau')}
          />
        );
      default:
        return null;
    }
  };

  const screenKey =
    effectiveView === 'voter' ? (studentStep === 'login' || !loggedInStudent ? 'login' : 'voter') : effectiveView;

  let screen: React.ReactNode;
  switch (screenKey) {
    case 'login':
      screen = (
        <LoginScreen
          notice={loginNotice}
          onLoginSuccess={handleLoginSuccess}
          onWaitingVerification={handleWaitingVerification}
          onAlreadyVotedDirect={handleAlreadyVotedDirect}
          resultsAvailable={['CERTIFIED', 'ARCHIVED'].includes(electionStatus)}
          onNavigateResults={() => setView('results')}
          onNavigateHelp={openHelp}
          onNavigateStaffLogin={() => setView('staff-login')}
        />
      );
      break;
    case 'voter':
      screen = (
        <VoterShell
          stepIndex={STEP_INDEX[studentStep] ?? 1}
          studentName={loggedInStudent?.fullName}
          onLogout={handleLogoutStudent}
          wide={studentStep === 'candidate-selection'}
        >
          <AnimatePresence mode="wait" custom={direction}>
            <StepScreen key={studentStep} direction={direction}>
              {renderVoterStep()}
            </StepScreen>
          </AnimatePresence>
        </VoterShell>
      );
      break;
    case 'staff-login':
      screen = <StaffLogin onLoginSuccess={handleStaffLogin} onBack={() => setView('voter')} />;
      break;
    case 'help':
      screen = (
        <div className="min-h-dvh bg-surface">
          <div className="sticky top-0 z-30 bg-white/85 backdrop-blur-md border-b border-line pt-[env(safe-area-inset-top)]">
            <div className="mx-auto max-w-5xl px-4 h-14 flex items-center">
              <button onClick={closeHelp} className="inline-flex items-center gap-2 text-sm font-semibold text-muted hover:text-navy transition-colors cursor-pointer">
                <ArrowLeft className="w-4 h-4" />
                Kembali
              </button>
            </div>
          </div>
          <HelpCenter
            onNavigateHome={closeHelp}
            onNavigateLogin={closeHelp}
            onNavigatePublicDashboard={() => setView(canSeePantau ? 'pantau' : 'voter')}
          />
        </div>
      );
      break;
    case 'pantau':
      screen = (
        <PublicDashboard
          stats={electionStats}
          schedules={schedules}
          announcements={announcements}
          prodi={prodi}
          hourly={hourly}
          onRefresh={() => loadPublic()}
          onBack={() => setView('voter')}
          onLogout={handleLogoutStudent}
          onNavigateHelp={openHelp}
        />
      );
      break;
    case 'results':
      screen = <ResultsView stats={electionStats} candidates={candidates} onBack={() => setView('voter')} />;
      break;
    case 'bawasra':
      screen = (
        <BawasraDashboard
          staffUser={staffUser as StaffUser}
          stats={electionStats}
          students={students}
          anomalies={anomalies}
          auditLogs={auditLogs}
          prodi={prodi}
          onRefresh={() => loadStaff().catch(() => undefined)}
          onSearchVoters={handleSearchVoters}
          onAddFindingNote={handleAddBawasraFinding}
          onLogout={handleStaffLogout}
        />
      );
      break;
    case 'kpum':
      screen = (
        <KpumDashboard
          staffUser={staffUser as StaffUser}
          stats={electionStats}
          students={students}
          candidates={candidates}
          schedules={schedules}
          announcements={announcements}
          auditLogs={auditLogs}
          isDptLocked={isDptLocked}
          electionStatus={electionStatus}
          onFreezeDpt={handleFreezeDpt}
          onAddAnnouncement={handleAddAnnouncement}
          onRefresh={() => loadStaff().catch(() => undefined)}
          onLogout={handleStaffLogout}
        />
      );
      break;
  }

  return (
    <div className="min-h-dvh flex flex-col bg-surface text-ink selection:bg-brand/20">
      {IS_DEMO && (
        <aside aria-label="Simulator Controls" className="sticky top-0 z-50 bg-amber-500 text-slate-950 border-b border-amber-600 px-4 py-2 text-xs md:text-sm font-medium shadow-sm">
          <div className="mx-auto max-w-7xl flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-900 text-amber-100 uppercase tracking-wide">
                <FlaskConical className="w-3.5 h-3.5" />
                Mode Simulasi
              </span>
              <span className="hidden sm:inline text-amber-950">|</span>
              <span className="text-xs">
                Status Pemilihan: <strong className="font-bold uppercase text-slate-950 px-1.5 py-0.5 bg-amber-400 rounded">{electionStatus}</strong>
              </span>
              {demoMsg && (
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-950 bg-emerald-300 px-2 py-0.5 rounded animate-pulse">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  {demoMsg}
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              {electionStatus !== 'OPEN' ? (
                <button
                  type="button"
                  onClick={handleActivateDemo}
                  disabled={demoBusy}
                  className="inline-flex items-center gap-1 px-2.5 py-1 bg-emerald-700 hover:bg-emerald-800 text-white rounded text-xs font-bold shadow-xs cursor-pointer disabled:opacity-50 transition-colors"
                  title="Aktifkan status OPEN pada pemilihan simulasi agar mahasiswa demo dapat memilih"
                >
                  <Play className="w-3 h-3 fill-current" />
                  {demoBusy ? 'Proses...' : 'Buka Pemilihan (Simulasi)'}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleCloseDemo}
                  disabled={demoBusy}
                  className="inline-flex items-center gap-1 px-2.5 py-1 bg-rose-700 hover:bg-rose-800 text-white rounded text-xs font-bold shadow-xs cursor-pointer disabled:opacity-50 transition-colors"
                  title="Ubah status menjadi CLOSED untuk mengunci pemungutan suara"
                >
                  <Square className="w-3 h-3 fill-current" />
                  {demoBusy ? 'Proses...' : 'Tutup Pemilihan'}
                </button>
              )}
              <button
                type="button"
                onClick={handleResetDemo}
                disabled={demoBusy}
                className="inline-flex items-center gap-1 px-2.5 py-1 bg-slate-900 hover:bg-black text-white rounded text-xs font-bold shadow-xs cursor-pointer disabled:opacity-50 transition-colors"
                title="Kembalikan semua data mahasiswa simulasi ke status awal sebelum memilih"
              >
                <RotateCcw className="w-3 h-3" />
                {demoBusy ? 'Proses...' : 'Reset Data'}
              </button>
            </div>
          </div>
        </aside>
      )}

      {bootError && (
        <div role="alert" className="bg-rose-600 text-white text-xs text-center px-4 py-2">
          {bootError} Muat ulang halaman bila masalah berlanjut.
        </div>
      )}
      <div className="flex-1">
        <AnimatePresence mode="wait">
          <Screen key={screenKey}>{screen}</Screen>
        </AnimatePresence>
      </div>
    </div>
  );
}
