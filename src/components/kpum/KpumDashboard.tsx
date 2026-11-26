import React, { useState, useEffect } from 'react';
import {
  Users,
  Vote,
  Calendar,
  FileText,
  BarChart3,
  UserCheck,
  Shield,
  Settings,
  Plus,
  Search,
  Filter,
  CheckCircle2,
  AlertCircle,
  Lock,
  Unlock,
  Upload,
  Edit,
  Trash2,
  Eye,
  Download,
  Clock,
  LogOut,
  ChevronRight,
  Save,
  X,
  ShieldCheck,
  Inbox,
  KeyRound,
  Loader2,
} from 'lucide-react';
import { CountUp, LogoMark } from '../common/ui';
import { Candidate, ElectionSchedule, Announcement, ElectionStats, StudentVoter, AuditLogEntry, StaffUser } from '../../types/pemira';
import { ClassHierarchy } from './ClassHierarchy';
import { RemoteRequestsPanel } from './RemoteRequestsPanel';
import { DptImportPanel } from './DptImportPanel';
import { CandidateDetailModal } from '../student/CandidateDetailModal';
import { TallyPanel } from './TallyPanel';
import { DepartmentTokensPanel } from './DepartmentTokensPanel';
import { api } from '../../lib/api';
import { IS_DEMO } from '../../lib/demo';

interface KpumDashboardProps {
  /** Petugas yang login (dari server). Dipakai untuk identitas di sidebar. */
  staffUser: StaffUser;
  stats: ElectionStats;
  students: StudentVoter[];
  candidates: Candidate[];
  schedules: ElectionSchedule[];
  announcements: Announcement[];
  auditLogs: AuditLogEntry[];
  isDptLocked: boolean;
  electionStatus: string;
  /** Membekukan DPT di server. Melempar error bila gagal. Pembekuan tidak dapat dibuka kembali. */
  onFreezeDpt: () => Promise<void>;
  /** Menerbitkan pengumuman di server. Melempar error bila gagal. */
  onAddAnnouncement: (a: { title: string; category: string; summary: string; content: string }) => Promise<void>;
  onRefresh: () => void;
  onLogout: () => void;
}

type KpumTab =
  | 'overview'
  | 'verifikasi'
  | 'susulan'
  | 'dpt'
  | 'kandidat'
  | 'jadwal'
  | 'pengumuman'
  | 'laporan'
  | 'token-jurusan'
  | 'akun'
  | 'audit'
  | 'pengaturan';

export const KpumDashboard: React.FC<KpumDashboardProps> = ({
  staffUser,
  stats,
  students,
  candidates,
  schedules,
  announcements,
  auditLogs,
  isDptLocked,
  electionStatus,
  onFreezeDpt,
  onAddAnnouncement,
  onRefresh,
  onLogout,
}) => {
  const [activeTab, setActiveTab] = useState<KpumTab>('overview');
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // DPT management states
  const [dptSearch, setDptSearch] = useState('');
  const [dptTabFilter, setDptTabFilter] = useState<'all' | 'valid' | 'bermasalah'>('all');
  const [showImportModal, setShowImportModal] = useState(false);
  const [pendingRemote, setPendingRemote] = useState(0);

  // Candidate management states
  const [previewCandidate, setPreviewCandidate] = useState<Candidate | null>(null);
  const [showAddCandidateModal, setShowAddCandidateModal] = useState(false);
  const [newOrderNumber, setNewOrderNumber] = useState('04');
  const [newChairperson, setNewChairperson] = useState('');
  const [newViceChairperson, setNewViceChairperson] = useState('');
  const [newTagline, setNewTagline] = useState('');
  const [newVision, setNewVision] = useState('');

  // Announcement management states
  const [showAddAnnounceModal, setShowAddAnnounceModal] = useState(false);
  const [newAnnTitle, setNewAnnTitle] = useState('');
  const [newAnnCategory, setNewAnnCategory] = useState<'Tahapan' | 'Pemberitahuan' | 'Regulasi' | 'Sosialisasi' | 'Hasil'>('Pemberitahuan');
  const [newAnnSummary, setNewAnnSummary] = useState('');
  const [newAnnContent, setNewAnnContent] = useState('');

  // Schedule modal state
  const [editingSchedules, setEditingSchedules] = useState<ElectionSchedule[]>(schedules);
  const [showConfirmScheduleModal, setShowConfirmScheduleModal] = useState(false);

  // Helper toast
  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3000);
  };

  const handleToggleLock = async () => {
    if (isDptLocked) {
      showToast('DPT sudah dibekukan. Perubahan setelahnya harus lewat pengajuan satu petugas dan persetujuan petugas lain.');
      return;
    }
    if (!window.confirm('Bekukan DPT? Setelah dibekukan, DPT tidak dapat dibuka kembali.')) return;
    try {
      await onFreezeDpt();
      showToast('DPT berhasil dibekukan.');
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'DPT gagal dibekukan.');
    }
  };

  const [staffList, setStaffList] = useState<any[]>([]);
  const [dptChanges, setDptChanges] = useState<any[]>([]);
  const [isSubmittingCandidate, setIsSubmittingCandidate] = useState(false);
  const [isSavingSchedule, setIsSavingSchedule] = useState(false);

  // Modal Buka Pemilihan Resmi (OPEN)
  const [showOpenElectionModal, setShowOpenElectionModal] = useState(false);
  const [openElectionConfirmText, setOpenElectionConfirmText] = useState('');
  const [isOpenElectionLoading, setIsOpenElectionLoading] = useState(false);
  const [openElectionError, setOpenElectionError] = useState<string | null>(null);

  // Modal Ganti Kata Sandi Petugas
  const [showChangePasswordModal, setShowChangePasswordModal] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordChangeError, setPasswordChangeError] = useState<string | null>(null);
  const [isChangingPassword, setIsChangingPassword] = useState(false);

  // Modal Tambah Petugas (Operator)
  const [showCreateUserModal, setShowCreateUserModal] = useState(false);
  const [newUsername, setNewUsername] = useState('');
  const [newFullName, setNewFullName] = useState('');
  const [newTitle, setNewTitle] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newRole, setNewRole] = useState('KPUM_OPERATOR');
  const [newUserPassword, setNewUserPassword] = useState('');
  const [createUserError, setCreateUserError] = useState<string | null>(null);
  const [isCreatingUser, setIsCreatingUser] = useState(false);

  const handleOpenOfficialElection = async () => {
    if (openElectionConfirmText.trim().toUpperCase() !== 'PEMIRA POLMED 2026') {
      setOpenElectionError('Ketik "PEMIRA POLMED 2026" dengan tepat untuk mengonfirmasi.');
      return;
    }
    setIsOpenElectionLoading(true);
    setOpenElectionError(null);
    try {
      await api.setElectionStatus('OPEN');
      setShowOpenElectionModal(false);
      setOpenElectionConfirmText('');
      showToast('Pemilihan resmi PEMIRA POLMED 2026 berhasil DIBUKA!');
      onRefresh();
    } catch (err: any) {
      setOpenElectionError(err.message || 'Gagal membuka pemilihan resmi.');
    } finally {
      setIsOpenElectionLoading(false);
    }
  };

  const handleUnlockStaffUser = async (userId: string, username: string) => {
    if (!window.confirm(`Buka kunci akun petugas "${username}"?`)) return;
    try {
      await api.unlockStaffUser(userId);
      showToast(`Kunci akun ${username} berhasil dibuka.`);
      const r = await api.staffUsers();
      setStaffList(r.users);
    } catch (err: any) {
      showToast(err.message || 'Gagal membuka kunci akun.');
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentPassword || !newPassword) {
      setPasswordChangeError('Kata sandi saat ini dan kata sandi baru wajib diisi.');
      return;
    }
    if (newPassword.length < 8) {
      setPasswordChangeError('Kata sandi baru minimal 8 karakter.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordChangeError('Konfirmasi kata sandi baru tidak cocok.');
      return;
    }
    setIsChangingPassword(true);
    setPasswordChangeError(null);
    try {
      await api.changeStaffPassword(currentPassword, newPassword);
      setShowChangePasswordModal(false);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      showToast('Kata sandi akun Anda berhasil diperbarui.');
    } catch (err: any) {
      setPasswordChangeError(err.message || 'Gagal memperbarui kata sandi.');
    } finally {
      setIsChangingPassword(false);
    }
  };

  const handleCreateStaffUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newUsername || !newFullName || !newRole || !newUserPassword) {
      setCreateUserError('Username, nama lengkap, peran, dan kata sandi wajib diisi.');
      return;
    }
    if (newUserPassword.length < 8) {
      setCreateUserError('Kata sandi minimal 8 karakter.');
      return;
    }
    setIsCreatingUser(true);
    setCreateUserError(null);
    try {
      await api.createStaffUser({
        username: newUsername.trim().toLowerCase(),
        fullName: newFullName.trim(),
        title: newTitle.trim() || undefined,
        email: newEmail.trim() || undefined,
        role: newRole,
        password: newUserPassword,
      });
      setShowCreateUserModal(false);
      setNewUsername('');
      setNewFullName('');
      setNewTitle('');
      setNewEmail('');
      setNewUserPassword('');
      showToast('Akun petugas baru berhasil dibuat.');
      const r = await api.staffUsers();
      setStaffList(r.users);
    } catch (err: any) {
      setCreateUserError(err.message || 'Gagal membuat akun petugas.');
    } finally {
      setIsCreatingUser(false);
    }
  };

  useEffect(() => {
    if (activeTab === 'akun') {
      api.staffUsers().then((r) => setStaffList(r.users)).catch(() => undefined);
    }
    if (activeTab === 'dpt') {
      api.dptChanges().then((r) => setDptChanges(r.changes)).catch(() => undefined);
    }
  }, [activeTab]);

  const handleDemoActivate = async () => {
    try {
      await api.demoActivate();
      showToast('Pemilihan simulasi berhasil dibuka kembali.');
      onRefresh();
    } catch (e: any) {
      showToast(e.message || 'Gagal mengaktifkan pemilihan.');
    }
  };

  const handleDemoClose = async () => {
    try {
      await api.demoClose();
      showToast('Pemilihan simulasi berhasil ditutup.');
      onRefresh();
    } catch (e: any) {
      showToast(e.message || 'Gagal menutup pemilihan.');
    }
  };

  const handleDemoReset = async () => {
    if (!window.confirm('Reset seluruh surat suara dan data pemilih simulasi ke status awal?')) return;
    try {
      await api.demoReset();
      showToast('Data pemilih dan surat suara simulasi berhasil direset ke status awal.');
      onRefresh();
    } catch (e: any) {
      showToast(e.message || 'Gagal mereset simulasi.');
    }
  };

  const handleCreateCandidate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newChairperson || !newViceChairperson) return;

    setIsSubmittingCandidate(true);
    try {
      await api.createCandidate({
        orderNumber: Number(newOrderNumber) || candidates.length + 1,
        chairpersonName: newChairperson,
        chairpersonProdi: 'D4 Rekayasa Perangkat Lunak',
        chairpersonSemester: 7,
        chairpersonBio: 'Aktivis mahasiswa Politeknik Negeri Medan.',
        viceChairpersonName: newViceChairperson,
        viceChairpersonProdi: 'D4 Akuntansi Keuangan Publik',
        viceChairpersonSemester: 5,
        viceChairpersonBio: 'Penggerak riset dan pemberdayaan mahasiswa vokasi.',
        tagline: newTagline || 'Menuju Polmed Berkemajuan dan Transparan',
        photoUrl: `/images/paslon_0${Math.min(3, candidates.length + 1)}_pair_1793937823634.jpg`,
        visionSummary: newVision || 'Mewujudkan BEM Politeknik Negeri Medan yang transformatif dan inklusif.',
        vision: newVision || 'Mewujudkan BEM Politeknik Negeri Medan yang transformatif dan inklusif.',
        missionSummary: [
          'Optimalisasi layanan advokasi mahasiswa.',
          'Penguatan jejaring karir dan industri politeknik.',
        ],
        mission: [
          'Optimalisasi layanan advokasi mahasiswa.',
          'Penguatan jejaring karir dan industri politeknik.',
        ],
      });
      setShowAddCandidateModal(false);
      setNewChairperson('');
      setNewViceChairperson('');
      setNewTagline('');
      setNewVision('');
      showToast('Pasangan calon baru berhasil didaftarkan ke sistem.');
      onRefresh();
    } catch (err: any) {
      showToast(err.message || 'Gagal menambahkan paslon.');
    } finally {
      setIsSubmittingCandidate(false);
    }
  };

  const handleCreateAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newAnnTitle || !newAnnContent) return;
    try {
      await onAddAnnouncement({
        title: newAnnTitle,
        category: newAnnCategory,
        summary: newAnnSummary || newAnnContent.slice(0, 100),
        content: newAnnContent,
      });
      setShowAddAnnounceModal(false);
      setNewAnnTitle('');
      setNewAnnSummary('');
      setNewAnnContent('');
      showToast('Pengumuman resmi berhasil diterbitkan.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Pengumuman gagal diterbitkan.');
    }
  };

  const handleSaveSchedules = async () => {
    setIsSavingSchedule(true);
    try {
      await api.updateSchedule(editingSchedules);
      setShowConfirmScheduleModal(false);
      showToast('Perubahan jadwal tahapan pemira berhasil disimpan.');
      onRefresh();
    } catch (err: any) {
      showToast(err.message || 'Gagal menyimpan perubahan jadwal.');
    } finally {
      setIsSavingSchedule(false);
    }
  };

  return (
    <div className="min-h-dvh bg-surface flex flex-col md:flex-row text-ink">
      {/* Toast Alert */}
      {toastMessage && (
        <div className="animate-fade-up fixed top-4 right-4 left-4 sm:left-auto z-[60] bg-[#0B3A66] text-white px-4 py-3 rounded-xl shadow-lg border border-[#0B73BD] text-xs flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-[#00903C]" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* KPUM Sidebar */}
      <aside aria-label="KPUM Sidebar" className="w-full md:w-64 bg-linear-to-b from-[#0B3A66] to-[#05213A] text-slate-200 md:border-r border-[#0B73BD]/30 flex flex-col justify-between shrink-0 sticky top-0 z-30 md:h-dvh md:overflow-y-auto pt-[env(safe-area-inset-top)] md:pt-0 shadow-lg md:shadow-none">
        <div>
          {/* Brand & Admin Lockup */}
          <div className="p-3.5 md:p-6 md:border-b border-white/10 flex items-center gap-3">
            <LogoMark size={40} plate />
            <div>
              <div className="font-bold text-white text-sm">PANEL KPUM</div>
              <div className="text-[11px] text-slate-400">Penyelenggara Pemira 2026</div>
            </div>
            <button onClick={onLogout} className="md:hidden ml-auto inline-flex items-center gap-1.5 rounded-lg border border-rose-400/30 bg-rose-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-rose-200 cursor-pointer" aria-label="Keluar"><LogOut className="w-3.5 h-3.5" />Keluar</button>
          </div>

          {/* Navigation Links */}
          <nav className="flex md:block gap-1.5 md:gap-0 md:space-y-1 p-2.5 md:p-4 text-xs overflow-x-auto md:overflow-visible [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            <button
              onClick={() => setActiveTab('overview')}
              className={`md:w-full shrink-0 whitespace-nowrap flex items-center gap-2.5 px-3 py-2.5 rounded-xl font-medium transition-all duration-200 cursor-pointer ${
                activeTab === 'overview'
                  ? 'bg-[#0B73BD] text-white shadow-md shadow-black/25'
                  : 'text-slate-300 hover:bg-white/5 hover:text-white'
              }`}
            >
              <BarChart3 className="w-4 h-4 text-sky-400" />
              <span>Dashboard Overview</span>
            </button>

            <button
              onClick={() => setActiveTab('verifikasi')}
              className={`md:w-full shrink-0 whitespace-nowrap flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-xl font-medium transition-all duration-200 cursor-pointer ${
                activeTab === 'verifikasi'
                  ? 'bg-[#0B73BD] text-white shadow-md shadow-black/25'
                  : 'text-slate-300 hover:bg-white/5 hover:text-white'
              }`}
            >
              <div className="flex items-center gap-2.5">
                <ShieldCheck className="w-4 h-4 text-emerald-400" />
                <span>Verifikasi & Kelas</span>
              </div>
            </button>

            <button
              onClick={() => setActiveTab('susulan')}
              className={`md:w-full shrink-0 whitespace-nowrap flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-xl font-medium transition-all duration-200 cursor-pointer ${
                activeTab === 'susulan'
                  ? 'bg-[#0B73BD] text-white shadow-md shadow-black/25'
                  : 'text-slate-300 hover:bg-white/5 hover:text-white'
              }`}
            >
              <div className="flex items-center gap-2.5">
                <Inbox className="w-4 h-4 text-amber-400" />
                <span>Permohonan Susulan</span>
              </div>
              {pendingRemote > 0 && <span className="min-w-5 h-5 px-1.5 rounded-full bg-amber-400 text-[#05213A] text-[10px] font-extrabold flex items-center justify-center">{pendingRemote}</span>}
            </button>

            <button
              onClick={() => setActiveTab('dpt')}
              className={`md:w-full shrink-0 whitespace-nowrap flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-xl font-medium transition-all duration-200 cursor-pointer ${
                activeTab === 'dpt'
                  ? 'bg-[#0B73BD] text-white shadow-md shadow-black/25'
                  : 'text-slate-300 hover:bg-white/5 hover:text-white'
              }`}
            >
              <div className="flex items-center gap-2.5">
                <UserCheck className="w-4 h-4 text-emerald-400" />
                <span>Manajemen DPT</span>
              </div>
              {isDptLocked && <Lock className="w-3.5 h-3.5 text-amber-300" />}
            </button>

            <button
              onClick={() => setActiveTab('kandidat')}
              className={`md:w-full shrink-0 whitespace-nowrap flex items-center gap-2.5 px-3 py-2.5 rounded-xl font-medium transition-all duration-200 cursor-pointer ${
                activeTab === 'kandidat'
                  ? 'bg-[#0B73BD] text-white shadow-md shadow-black/25'
                  : 'text-slate-300 hover:bg-white/5 hover:text-white'
              }`}
            >
              <Vote className="w-4 h-4 text-purple-400" />
              <span>Manajemen Kandidat</span>
            </button>

            <button
              onClick={() => setActiveTab('jadwal')}
              className={`md:w-full shrink-0 whitespace-nowrap flex items-center gap-2.5 px-3 py-2.5 rounded-xl font-medium transition-all duration-200 cursor-pointer ${
                activeTab === 'jadwal'
                  ? 'bg-[#0B73BD] text-white shadow-md shadow-black/25'
                  : 'text-slate-300 hover:bg-white/5 hover:text-white'
              }`}
            >
              <Calendar className="w-4 h-4 text-amber-400" />
              <span>Jadwal & Tahapan</span>
            </button>

            <button
              onClick={() => setActiveTab('pengumuman')}
              className={`md:w-full shrink-0 whitespace-nowrap flex items-center gap-2.5 px-3 py-2.5 rounded-xl font-medium transition-all duration-200 cursor-pointer ${
                activeTab === 'pengumuman'
                  ? 'bg-[#0B73BD] text-white shadow-md shadow-black/25'
                  : 'text-slate-300 hover:bg-white/5 hover:text-white'
              }`}
            >
              <FileText className="w-4 h-4 text-leaf-400" />
              <span>Pengumuman</span>
            </button>

            <button
              onClick={() => setActiveTab('laporan')}
              className={`md:w-full shrink-0 whitespace-nowrap flex items-center gap-2.5 px-3 py-2.5 rounded-xl font-medium transition-all duration-200 cursor-pointer ${
                activeTab === 'laporan'
                  ? 'bg-[#0B73BD] text-white shadow-md shadow-black/25'
                  : 'text-slate-300 hover:bg-white/5 hover:text-white'
              }`}
            >
              <BarChart3 className="w-4 h-4 text-indigo-400" />
              <span>Laporan & Berita Acara</span>
            </button>

            <button
              onClick={() => setActiveTab('token-jurusan')}
              className={`md:w-full shrink-0 whitespace-nowrap flex items-center gap-2.5 px-3 py-2.5 rounded-xl font-medium transition-all duration-200 cursor-pointer ${
                activeTab === 'token-jurusan'
                  ? 'bg-[#0B73BD] text-white shadow-md shadow-black/25'
                  : 'text-slate-300 hover:bg-white/5 hover:text-white'
              }`}
            >
              <KeyRound className="w-4 h-4 text-amber-400" />
              <span>Token Jurusan</span>
            </button>

            <button
              onClick={() => setActiveTab('akun')}
              className={`md:w-full shrink-0 whitespace-nowrap flex items-center gap-2.5 px-3 py-2.5 rounded-xl font-medium transition-all duration-200 cursor-pointer ${
                activeTab === 'akun'
                  ? 'bg-[#0B73BD] text-white shadow-md shadow-black/25'
                  : 'text-slate-300 hover:bg-white/5 hover:text-white'
              }`}
            >
              <Users className="w-4 h-4 text-rose-400" />
              <span>Akun & Peran</span>
            </button>

            <button
              onClick={() => setActiveTab('audit')}
              className={`md:w-full shrink-0 whitespace-nowrap flex items-center gap-2.5 px-3 py-2.5 rounded-xl font-medium transition-all duration-200 cursor-pointer ${
                activeTab === 'audit'
                  ? 'bg-[#0B73BD] text-white shadow-md shadow-black/25'
                  : 'text-slate-300 hover:bg-white/5 hover:text-white'
              }`}
            >
              <Clock className="w-4 h-4 text-sky-400" />
              <span>Audit Aktivitas</span>
            </button>

            <button
              onClick={() => setActiveTab('pengaturan')}
              className={`md:w-full shrink-0 whitespace-nowrap flex items-center gap-2.5 px-3 py-2.5 rounded-xl font-medium transition-all duration-200 cursor-pointer ${
                activeTab === 'pengaturan'
                  ? 'bg-[#0B73BD] text-white shadow-md shadow-black/25'
                  : 'text-slate-300 hover:bg-white/5 hover:text-white'
              }`}
            >
              <Settings className="w-4 h-4 text-slate-400" />
              <span>Pengaturan Sistem</span>
            </button>
          </nav>
        </div>

        {/* Bottom Profile */}
        <div className="hidden md:block p-4 border-t border-white/10 space-y-3">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-full bg-[#0B73BD] text-white flex items-center justify-center text-xs font-bold font-mono">
              {staffUser.fullName.split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase()}
            </div>
            <div className="truncate">
              <div className="text-xs font-bold text-white truncate">{staffUser.fullName}</div>
              <div className="text-[10px] text-slate-400 truncate">{staffUser.title || 'Petugas KPUM'}</div>
            </div>
          </div>

          <button
            onClick={onLogout}
            className="w-full py-2 px-3 rounded-lg text-xs font-semibold text-rose-300 bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/20 flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Keluar Panel KPUM</span>
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <main className="flex-1 flex flex-col min-w-0 overflow-y-auto">
        {/* Topbar */}
        <header className="bg-white border-b border-[#D9E8F4] px-4 sm:px-6 py-3 sm:py-4 flex items-center justify-between gap-3 sm:gap-4">
          <div>
            <div className="text-xs text-[#52687D]">
              Panel Administrasi KPUM / <span className="text-[#0B3A66] font-semibold uppercase">{activeTab}</span>
            </div>
            <h2 className="text-sm sm:text-lg font-bold text-[#0B3A66] mt-0.5 leading-snug line-clamp-2">
              Komisi Pemilihan Umum Mahasiswa Politeknik Negeri Medan
            </h2>
          </div>

          <div className="flex items-center gap-3">
            {/* Tombol Buka Pemilihan Resmi (OPEN) jika status DRAFT / SCHEDULED */}
            {(electionStatus === 'DRAFT' || electionStatus === 'SCHEDULED') && (
              <button
                onClick={() => {
                  setOpenElectionConfirmText('');
                  setOpenElectionError(null);
                  setShowOpenElectionModal(true);
                }}
                className="px-3.5 py-1.5 rounded-lg text-xs font-black bg-emerald-600 hover:bg-emerald-700 text-white flex items-center gap-1.5 shadow-md shadow-emerald-700/20 transition-all cursor-pointer animate-pulse"
                title="Buka Pemilihan Resmi untuk seluruh mahasiswa"
              >
                <Vote className="w-3.5 h-3.5" />
                <span>Buka Pemilihan Resmi (OPEN)</span>
              </button>
            )}

            {/* DPT Freeze indicator */}
            <button
              onClick={handleToggleLock}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold border flex items-center gap-1.5 transition-colors cursor-pointer ${
                isDptLocked
                  ? 'bg-amber-50 text-amber-800 border-amber-300 hover:bg-amber-100'
                  : 'bg-emerald-50 text-emerald-800 border-emerald-300 hover:bg-emerald-100'
              }`}
              title="Klik untuk mengubah status penguncian DPT"
            >
              {isDptLocked ? (
                <>
                  <Lock className="w-3.5 h-3.5 text-amber-600" />
                  <span>DPT Terkunci</span>
                </>
              ) : (
                <>
                  <Unlock className="w-3.5 h-3.5 text-emerald-600" />
                  <span>DPT Terbuka (Edit Aktif)</span>
                </>
              )}
            </button>
          </div>
        </header>

        {/* Content Views */}
        <div className="p-4 sm:p-6 space-y-5 sm:space-y-6">
          {/* TAB 1: OVERVIEW */}
          {activeTab === 'overview' && (
            <div className="reveal space-y-6">
              {/* Quick KPI stats */}
              <div className="stagger grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
                <div className="bg-white p-4 sm:p-5 rounded-2xl border border-[#D9E8F4] shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md">
                  <div className="text-xs font-semibold text-[#52687D]">Total Pemilih DPT</div>
                  <div className="text-2xl font-black text-[#0B3A66] font-mono mt-1 tabular-nums">
                    <CountUp value={stats.totalDpt} />
                  </div>
                  <div className="text-[11px] text-emerald-600 font-medium mt-1">100% Terverifikasi SIAKAD</div>
                </div>

                <div className="bg-white p-4 sm:p-5 rounded-2xl border border-[#D9E8F4] shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md">
                  <div className="text-xs font-semibold text-emerald-700">Partisipasi Saat Ini</div>
                  <div className="text-2xl font-black text-emerald-700 font-mono mt-1 tabular-nums">
                    <CountUp value={stats.votedCount} /> ({stats.participationPercentage.toFixed(1)}%)
                  </div>
                  <div className="text-[11px] text-slate-500 mt-1">Suara Sah Masuk</div>
                </div>

                <div className="bg-white p-4 sm:p-5 rounded-2xl border border-[#D9E8F4] shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md">
                  <div className="text-xs font-semibold text-purple-700">Pasangan Calon Sah</div>
                  <div className="text-2xl font-black text-purple-700 font-mono mt-1 tabular-nums">
                    {candidates.length} Paslon
                  </div>
                  <div className="text-[11px] text-slate-500 mt-1">Status: Dipublikasikan</div>
                </div>

                <div className="bg-white p-4 sm:p-5 rounded-2xl border border-[#D9E8F4] shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md">
                  <div className="text-xs font-semibold text-[#0B73BD]">Status Pemungutan</div>
                  <div className="text-2xl font-black text-[#0B73BD] mt-1 text-sm">
                    {stats.status}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-1">SLA Selesai: 07 Nov 16:00</div>
                </div>
              </div>

              {/* Operational notice */}
              <div className="p-4 rounded-xl bg-sky-50 border border-sky-200 text-sky-950 text-xs flex items-start gap-3">
                <Shield className="w-5 h-5 text-[#0B73BD] shrink-0 mt-0.5" />
                <div>
                  <div className="font-bold">Pengingat Operasional Penyelenggara:</div>
                  <p className="mt-0.5 text-sky-900 leading-relaxed">
                    Sistem pemungutan suara beroperasi penuh. Seluruh pembukaan kotak suara terenkripsi hanya dapat dilakukan pada Sidang Pleno Resmi dihadiri oleh Saksi Paslon dan Pengawas BAWASRA.
                  </p>
                </div>
              </div>

              {/* Upcoming Milestones */}
              <div className="bg-white p-6 rounded-2xl border border-[#D9E8F4] shadow-sm space-y-4">
                <h3 className="text-sm font-bold text-[#0B3A66]">Agenda Operasional Terdekat</h3>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                  {schedules.slice(3, 6).map((item) => (
                    <div key={item.id} className="p-4 rounded-xl bg-[#F1F8FD] border border-[#D9E8F4] space-y-2">
                      <div className="font-bold text-[#0B3A66]">{item.phaseName}</div>
                      <div className="text-[11px] font-mono text-[#52687D]">
                        {item.startDate} — {item.endDate}
                      </div>
                      <span className="inline-block px-2 py-0.5 rounded text-[10px] font-bold bg-white text-slate-700 border border-[#D9E8F4]">
                        {item.status}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: MANAJEMEN DPT */}
          {activeTab === 'verifikasi' && (
            <div className="reveal space-y-4">
              <div>
                <h3 className="text-base font-bold text-[#0B3A66]">Verifikasi Mahasiswa per Kelas</h3>
                <p className="text-xs text-[#52687D] mt-0.5">
                  Pilih jurusan → program studi → kelas, buka sesi pemilihan kelas, lalu verifikasi mahasiswa satu per satu setelah memeriksa identitasnya.
                </p>
              </div>
              <ClassHierarchy onChanged={onRefresh} />
            </div>
          )}

          {activeTab === 'susulan' && (
            <div className="reveal space-y-4">
              <div>
                <h3 className="text-base font-bold text-[#0B3A66]">Permohonan Verifikasi Susulan / Jarak Jauh</h3>
                <p className="text-xs text-[#52687D] mt-0.5">Untuk mahasiswa yang magang, sakit, di luar kampus, atau berhalangan hadir saat KPUM berkunjung ke kelas.</p>
              </div>
              <RemoteRequestsPanel onPendingCount={setPendingRemote} onChanged={onRefresh} />
            </div>
          )}

          {activeTab === 'dpt' && (
            <div className="reveal bg-white p-6 rounded-2xl border border-[#D9E8F4] shadow-sm space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h3 className="text-base font-bold text-[#0B3A66]">
                    Pengelolaan Daftar Pemilih Tetap (DPT)
                  </h3>
                  <p className="text-xs text-[#52687D] mt-0.5">
                    Basis data pemilih sah yang disinkronisasi dari data akademik Polmed.
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setShowImportModal((v) => !v)}
                    className="px-3.5 py-2 rounded-xl text-xs font-semibold text-[#0B3A66] bg-[#F1F8FD] hover:bg-slate-100 border border-[#D9E8F4] flex items-center gap-1.5 transition-colors disabled:opacity-50 cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5 text-[#00903C]" />
                    <span>Impor CSV/Excel</span>
                  </button>

                </div>
              </div>

              {showImportModal && (
                <DptImportPanel locked={isDptLocked} onClose={() => setShowImportModal(false)} onCommitted={onRefresh} />
              )}

              {/* Search & Tabs */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2">
                <div className="relative w-full sm:w-64">
                  <Search className="w-4 h-4 text-[#52687D] absolute left-3 top-2.5" />
                  <input
                    type="text"
                    value={dptSearch}
                    onChange={(e) => setDptSearch(e.target.value)}
                    placeholder="Cari NIM atau Nama..."
                    className="w-full pl-9 pr-3 py-1.5 text-xs rounded-xl border border-[#D9E8F4] focus:outline-hidden focus:border-[#0B73BD]"
                  />
                </div>

                <div className="flex items-center gap-1 bg-[#F1F8FD] p-1 rounded-xl border border-[#D9E8F4] text-xs">
                  <button
                    onClick={() => setDptTabFilter('all')}
                    className={`px-3 py-1 rounded-lg font-medium transition-colors ${
                      dptTabFilter === 'all' ? 'bg-white text-[#0B3A66] shadow-xs' : 'text-[#52687D]'
                    }`}
                  >
                    Semua Data ({students.length})
                  </button>
                  <button
                    onClick={() => setDptTabFilter('valid')}
                    className={`px-3 py-1 rounded-lg font-medium transition-colors ${
                      dptTabFilter === 'valid' ? 'bg-white text-emerald-800 shadow-xs' : 'text-[#52687D]'
                    }`}
                  >
                    Valid (DPT Sah)
                  </button>
                  <button
                    onClick={() => setDptTabFilter('bermasalah')}
                    className={`px-3 py-1 rounded-lg font-medium transition-colors ${
                      dptTabFilter === 'bermasalah' ? 'bg-white text-rose-800 shadow-xs' : 'text-[#52687D]'
                    }`}
                  >
                    Perlu Perbaikan ({students.filter((x) => !x.isRegisteredDpt).length})
                  </button>
                </div>
              </div>

              {/* Table */}
              <div className="overflow-x-auto border border-[#D9E8F4] rounded-xl">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#F1F8FD] text-[#0B3A66] font-bold border-b border-[#D9E8F4]">
                    <tr>
                      <th className="py-3 px-4">NIM</th>
                      <th className="py-3 px-4">Nama Lengkap</th>
                      <th className="py-3 px-4">Prodi & Kelas</th>
                      <th className="py-3 px-4">Status Data</th>
                      <th className="py-3 px-4">Status Hak</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#D9E8F4]">
                    {students
                      .filter((s) => {
                        const match = s.nim.includes(dptSearch) || s.fullName.toLowerCase().includes(dptSearch.toLowerCase());
                        if (dptTabFilter === 'valid') return match && s.isRegisteredDpt;
                        if (dptTabFilter === 'bermasalah') return match && !s.isRegisteredDpt;
                        return match;
                      })
                      .map((std) => (
                        <tr key={std.id} className="hover:bg-slate-50 transition-colors">
                          <td className="py-3 px-4 font-mono font-bold text-[#0B3A66]">
                            {std.nim}
                          </td>
                          <td className="py-3 px-4 font-semibold text-slate-800">
                            {std.fullName}
                          </td>
                          <td className="py-3 px-4 text-slate-600">
                            {std.prodi} · <span className="font-mono">{std.className}</span>
                          </td>
                          <td className="py-3 px-4">
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                std.statusData === 'Valid'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : 'bg-rose-100 text-rose-800'
                              }`}
                            >
                              {std.statusData}
                            </span>
                          </td>
                          <td className="py-3 px-4">
                            {std.hasVoted ? (
                              <span className="text-emerald-700 font-semibold flex items-center gap-1">
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                Sudah Memilih
                              </span>
                            ) : (
                              <span className="text-slate-500 font-medium">Belum Memilih</span>
                            )}
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* TAB 3: MANAJEMEN KANDIDAT */}
          {activeTab === 'kandidat' && (
            <div className="reveal bg-white p-6 rounded-2xl border border-[#D9E8F4] shadow-sm space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h3 className="text-base font-bold text-[#0B3A66]">
                    Manajemen Pasangan Calon (Kandidat)
                  </h3>
                  <p className="text-xs text-[#52687D] mt-0.5">
                    Daftar resmi pasangan calon ketua dan wakil ketua BEM Polmed periode 2026/2027.
                  </p>
                </div>

                <button
                  onClick={() => setShowAddCandidateModal(true)}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-white bg-[#0B3A66] hover:bg-[#0B73BD] flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Tambah Paslon Baru</span>
                </button>
              </div>

              {/* Table conforming to Section 7.1 */}
              <div className="overflow-x-auto border border-[#D9E8F4] rounded-xl">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#F1F8FD] text-[#0B3A66] font-bold border-b border-[#D9E8F4]">
                    <tr>
                      <th className="py-3 px-4">No. Urut</th>
                      <th className="py-3 px-4">Foto</th>
                      <th className="py-3 px-4">Pasangan Calon</th>
                      <th className="py-3 px-4">Tagline</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#D9E8F4]">
                    {candidates.map((cand) => (
                      <tr key={cand.id} className="hover:bg-slate-50 transition-colors">
                        <td className="py-3 px-4 font-mono font-bold text-base text-[#0B3A66]">
                          {cand.orderNumber}
                        </td>
                        <td className="py-3 px-4">
                          <img
                            src={cand.photoUrl}
                            alt=""
                            className="w-12 h-9 rounded object-cover border border-[#D9E8F4]"
                          />
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-bold text-[#0B3A66]">{cand.chairpersonName}</div>
                          <div className="text-slate-600">& {cand.viceChairpersonName}</div>
                        </td>
                        <td className="py-3 px-4 text-slate-600 italic">
                          "{cand.tagline}"
                        </td>
                        <td className="py-3 px-4">
                          <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800">
                            {cand.status}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right space-x-2">
                          <button
                            onClick={() => setPreviewCandidate(cand)}
                            className="px-2.5 py-1 text-xs font-semibold text-[#0B3A66] hover:bg-slate-100 rounded border border-[#D9E8F4]"
                          >
                            Detail / Pratinjau
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="p-3 bg-amber-50 rounded-xl border border-amber-200 text-xs text-amber-900 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                <span>
                  Perubahan informasi kandidat setelah pemilihan dibuka dibatasi ketat dan wajib tercatat dalam Jejak Audit.
                </span>
              </div>
            </div>
          )}

          {/* TAB 4: JADWAL & TAHAPAN */}
          {activeTab === 'jadwal' && (
            <div className="reveal bg-white p-6 rounded-2xl border border-[#D9E8F4] shadow-sm space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-base font-bold text-[#0B3A66]">
                    Pengaturan Jadwal & Tahapan Pemira
                  </h3>
                  <p className="text-xs text-[#52687D]">
                    Timeline resmi rangkaian pemilu mahasiswa Politeknik Negeri Medan.
                  </p>
                </div>

                <button
                  onClick={() => setShowConfirmScheduleModal(true)}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-white bg-[#0B3A66] hover:bg-[#0B73BD] flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>Simpan Perubahan Jadwal</span>
                </button>
              </div>

              <div className="space-y-3">
                {editingSchedules.map((sch, idx) => (
                  <div
                    key={sch.id}
                    className="p-4 rounded-xl border border-[#D9E8F4] bg-[#F1F8FD] grid grid-cols-1 md:grid-cols-12 gap-3 items-center text-xs"
                  >
                    <div className="md:col-span-4">
                      <div className="font-bold text-[#0B3A66] text-sm">{sch.phaseName}</div>
                      <p className="text-[11px] text-[#52687D] mt-0.5">{sch.description}</p>
                    </div>

                    <div className="md:col-span-3">
                      <span className="text-[10px] text-[#52687D] uppercase font-semibold">Mulai:</span>
                      <div className="font-mono text-slate-800">{sch.startDate} ({sch.startTime})</div>
                    </div>

                    <div className="md:col-span-3">
                      <span className="text-[10px] text-[#52687D] uppercase font-semibold">Selesai:</span>
                      <div className="font-mono text-slate-800">{sch.endDate} ({sch.endTime})</div>
                    </div>

                    <div className="md:col-span-2 text-right">
                      <span
                        className={`px-2.5 py-1 rounded text-[11px] font-bold ${
                          sch.status === 'Sedang Berlangsung'
                            ? 'bg-emerald-100 text-emerald-800'
                            : sch.status === 'Selesai'
                            ? 'bg-slate-200 text-slate-700'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {sch.status}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* TAB 5: PENGUMUMAN */}
          {activeTab === 'pengumuman' && (
            <div className="reveal bg-white p-6 rounded-2xl border border-[#D9E8F4] shadow-sm space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-base font-bold text-[#0B3A66]">
                    Manajemen Pengumuman & Berita Resmi
                  </h3>
                  <p className="text-xs text-[#52687D]">
                    Publikasikan maklumat, sosialisasi, dan regulasi kepada seluruh mahasiswa.
                  </p>
                </div>

                <button
                  onClick={() => setShowAddAnnounceModal(true)}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-white bg-[#0B3A66] hover:bg-[#0B73BD] flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Buat Pengumuman Baru</span>
                </button>
              </div>

              <div className="space-y-3">
                {announcements.map((ann) => (
                  <div
                    key={ann.id}
                    className="p-4 rounded-xl border border-[#D9E8F4] bg-[#F1F8FD] flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-white text-[#00903C] border border-[#D9E8F4]">
                          {ann.category}
                        </span>
                        <span className="text-[#52687D]">{ann.publishDate}</span>
                        <span className="font-semibold text-slate-500">· {ann.author}</span>
                      </div>
                      <h4 className="font-bold text-sm text-[#0B3A66]">{ann.title}</h4>
                      <p className="text-slate-600 line-clamp-1">{ann.summary}</p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <span className="px-2.5 py-1 rounded text-[11px] font-bold bg-emerald-100 text-emerald-800">
                        {ann.status}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* TAB 6: LAPORAN */}
          {activeTab === 'laporan' && (
            <div className="reveal space-y-6">
              <TallyPanel electionStatus={electionStatus} onChanged={onRefresh} />
            </div>
          )}
          {activeTab === 'laporan' && (
            <div className="reveal bg-white p-6 rounded-2xl border border-[#D9E8F4] shadow-sm space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h3 className="text-base font-bold text-[#0B3A66]">
                    Laporan & Rekapitulasi Pemira 2026
                  </h3>
                  <p className="text-xs text-[#52687D]">
                    Rekap partisipasi di bawah dibaca langsung dari database (bukan angka contoh). Berita acara resmi dibuat KPUM dari hasil rekapitulasi yang disahkan.
                  </p>
                </div>

              </div>

              <div className="p-6 rounded-2xl bg-[#F1F8FD] border border-[#D9E8F4] space-y-4 text-xs">
                <div className="text-center space-y-1 border-b border-[#D9E8F4] pb-3">
                  <h4 className="font-bold text-sm text-[#0B3A66]">
                    KOMISI PEMILIHAN UMUM MAHASISWA POLITEKNIK NEGERI MEDAN
                  </h4>
                  <p className="text-[#52687D]">Rekapitulasi Suara Pemilihan Mahasiswa Periode 2026/2027</p>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                  <div className="bg-white p-3 rounded-xl border border-[#D9E8F4]">
                    <div className="text-[11px] text-[#52687D]">Total DPT:</div>
                    <div className="text-lg font-bold font-mono text-[#0B3A66]">{stats.totalDpt.toLocaleString('id-ID')}</div>
                  </div>
                  <div className="bg-white p-3 rounded-xl border border-[#D9E8F4]">
                    <div className="text-[11px] text-[#52687D]">Sudah Memberikan Suara:</div>
                    <div className="text-lg font-bold font-mono text-emerald-700">{stats.votedCount.toLocaleString('id-ID')}</div>
                  </div>
                  <div className="bg-white p-3 rounded-xl border border-[#D9E8F4]">
                    <div className="text-[11px] text-[#52687D]">Belum Memberikan Suara:</div>
                    <div className="text-lg font-bold font-mono text-amber-700">{stats.unvotedCount.toLocaleString('id-ID')}</div>
                  </div>
                  <div className="bg-white p-3 rounded-xl border border-[#D9E8F4]">
                    <div className="text-[11px] text-[#52687D]">Persentase:</div>
                    <div className="text-lg font-bold font-mono text-[#0B73BD]">{stats.participationPercentage.toLocaleString('id-ID', { maximumFractionDigits: 1 })}%</div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 6.5: TOKEN JURUSAN */}
          {activeTab === 'token-jurusan' && (
            <div className="reveal space-y-6">
              <DepartmentTokensPanel electionStatus={electionStatus} />
            </div>
          )}

          {/* TAB 7: AKUN & PERAN */}
          {activeTab === 'akun' && (
            <div className="reveal bg-white p-6 rounded-2xl border border-[#D9E8F4] shadow-sm space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h3 className="text-base font-bold text-[#0B3A66]">
                    Manajemen Akun & Hak Akses Petugas
                  </h3>
                  <p className="text-xs text-[#52687D]">
                    Daftar petugas penyelenggara pemira terotorisasi dengan pembagian tugas berjenjang (RBAC).
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => {
                      setPasswordChangeError(null);
                      setCurrentPassword('');
                      setNewPassword('');
                      setConfirmPassword('');
                      setShowChangePasswordModal(true);
                    }}
                    className="px-3 py-1.5 rounded-lg border border-line bg-surface hover:bg-slate-200 text-navy text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <KeyRound className="w-3.5 h-3.5" />
                    <span>Ganti Kata Sandi</span>
                  </button>
                  <button
                    onClick={() => {
                      setCreateUserError(null);
                      setNewUsername('');
                      setNewFullName('');
                      setNewTitle('');
                      setNewEmail('');
                      setNewRole('KPUM_OPERATOR');
                      setNewUserPassword('');
                      setShowCreateUserModal(true);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-[#0B3A66] hover:bg-[#0B73BD] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors shadow-xs"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Tambah Petugas</span>
                  </button>
                </div>
              </div>

              <div className="p-4 rounded-xl border border-[#D9E8F4] bg-[#F1F8FD] text-xs flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2">
                <div>
                  <div className="text-[11px] text-muted">Akun Sedang Masuk</div>
                  <div className="text-slate-800 font-bold text-sm">{staffUser.fullName}</div>
                  <div className="text-slate-600">{staffUser.title || 'Petugas KPUM'} · <span className="font-mono">{staffUser.username}</span></div>
                </div>
                <span className="px-2.5 py-1 rounded-lg text-xs font-bold bg-[#0B3A66] text-white">
                  {staffUser.role.toUpperCase()}
                </span>
              </div>

              <div className="overflow-x-auto border border-[#D9E8F4] rounded-xl">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#F1F8FD] text-[#0B3A66] font-bold border-b border-[#D9E8F4]">
                    <tr>
                      <th className="py-3 px-4">Username</th>
                      <th className="py-3 px-4">Nama Lengkap</th>
                      <th className="py-3 px-4">Jabatan</th>
                      <th className="py-3 px-4">Peran (Role)</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#D9E8F4]">
                    {staffList.length > 0 ? (
                      staffList.map((u: any) => (
                        <tr key={u.id} className="hover:bg-slate-50">
                          <td className="py-3 px-4 font-mono font-bold text-[#0B3A66]">{u.username}</td>
                          <td className="py-3 px-4 font-semibold text-slate-800">{u.fullName}</td>
                          <td className="py-3 px-4 text-slate-600">{u.title || '-'}</td>
                          <td className="py-3 px-4">
                            <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-blue-100 text-blue-800">
                              {Array.isArray(u.roles) ? u.roles.join(', ') : u.roles || '-'}
                            </span>
                          </td>
                          <td className="py-3 px-4">
                            <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                              u.status === 'LOCKED'
                                ? 'bg-rose-100 text-rose-800 border border-rose-300'
                                : 'bg-emerald-100 text-emerald-800'
                            }`}>
                              {u.status || 'ACTIVE'}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-right">
                            {u.status === 'LOCKED' && (
                              <button
                                onClick={() => handleUnlockStaffUser(u.id, u.username)}
                                className="px-2.5 py-1 rounded bg-amber-500 hover:bg-amber-600 text-white font-bold text-[11px] cursor-pointer"
                              >
                                Buka Kunci
                              </button>
                            )}
                          </td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan={6} className="py-6 text-center text-muted">Memuat daftar akun petugas...</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* TAB 8: AUDIT AKTIVITAS */}
          {activeTab === 'audit' && (
            <div className="reveal bg-white p-6 rounded-2xl border border-[#D9E8F4] shadow-sm space-y-4">
              <div>
                <h3 className="text-base font-bold text-[#0B3A66]">
                  Audit Aktivitas Administratif KPUM
                </h3>
                <p className="text-xs text-[#52687D]">
                  Seluruh perubahan konfigurasi jadwal, pengumuman, dan data DPT tercatat secara kronologis.
                </p>
              </div>

              <div className="overflow-x-auto border border-[#D9E8F4] rounded-xl">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#F1F8FD] text-[#0B3A66] font-bold border-b border-[#D9E8F4]">
                    <tr>
                      <th className="py-3 px-4">Waktu</th>
                      <th className="py-3 px-4">Aktor Petugas</th>
                      <th className="py-3 px-4">Tindakan</th>
                      <th className="py-3 px-4">Keterangan</th>
                      <th className="py-3 px-4">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#D9E8F4]">
                    {auditLogs
                      .filter((l) => l.role.includes('KPUM') || l.role.includes('Sistem'))
                      .map((log) => (
                        <tr key={log.id} className="hover:bg-slate-50">
                          <td className="py-3 px-4 font-mono text-[11px] text-slate-600">
                            {log.timestamp}
                          </td>
                          <td className="py-3 px-4 font-semibold text-[#0B3A66]">
                            {log.actor}
                          </td>
                          <td className="py-3 px-4 font-mono font-bold text-slate-800">
                            {log.actionType}
                          </td>
                          <td className="py-3 px-4 text-slate-700">
                            {log.description}
                          </td>
                          <td className="py-3 px-4">
                            <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-100 text-emerald-800">
                              {log.status}
                            </span>
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* TAB 9: PENGATURAN SISTEM & SIMULASI DEMO */}
          {activeTab === 'pengaturan' && (
            <div className="reveal space-y-6 max-w-3xl">
              {/* Kontrol Mode Simulasi / Demo */}
              <div className="bg-white p-6 rounded-2xl border border-sky-200 shadow-sm space-y-4">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <span className="px-2.5 py-0.5 rounded text-[11px] font-bold bg-sky-100 text-sky-800 border border-sky-200">
                      MODE SIMULASI & UJI COBA
                    </span>
                    <h3 className="text-base font-bold text-[#0B3A66] mt-1.5">
                      Kontrol Pelaksanaan Pemilihan
                    </h3>
                    <p className="text-xs text-[#52687D]">
                      Gunakan tombol berikut untuk membuka atau menutup pemilihan serta mereset data pemilih selama pengujian.
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-[10px] text-muted font-semibold uppercase">Status Pemira</div>
                    <span className={`inline-block px-3 py-1 rounded-full text-xs font-bold mt-0.5 ${
                      electionStatus === 'OPEN'
                        ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                        : electionStatus === 'CLOSED'
                        ? 'bg-rose-100 text-rose-800 border border-rose-300'
                        : 'bg-slate-100 text-slate-800 border border-slate-300'
                    }`}>
                      {electionStatus}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-2">
                  {(electionStatus === 'DRAFT' || electionStatus === 'SCHEDULED') && (
                    <button
                      type="button"
                      onClick={() => {
                        setOpenElectionConfirmText('');
                        setOpenElectionError(null);
                        setShowOpenElectionModal(true);
                      }}
                      className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-black transition-all cursor-pointer shadow-md flex items-center gap-2"
                    >
                      <Vote className="w-4 h-4" />
                      <span>Buka Pemilihan Resmi (OPEN)</span>
                    </button>
                  )}

                  {IS_DEMO ? (
                    <>
                      <button
                        type="button"
                        onClick={handleDemoActivate}
                        disabled={electionStatus === 'OPEN'}
                        className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white rounded-xl text-xs font-bold transition-all cursor-pointer shadow-xs"
                      >
                        Buka Pemilihan (Simulasi)
                      </button>
                      <button
                        type="button"
                        onClick={handleDemoClose}
                        disabled={electionStatus === 'CLOSED'}
                        className="px-4 py-2 bg-rose-600 hover:bg-rose-700 disabled:opacity-40 text-white rounded-xl text-xs font-bold transition-all cursor-pointer shadow-xs"
                      >
                        Tutup Pemilihan
                      </button>
                      <button
                        type="button"
                        onClick={handleDemoReset}
                        className="px-4 py-2 bg-amber-500 hover:bg-amber-600 text-white rounded-xl text-xs font-bold transition-all cursor-pointer shadow-xs"
                      >
                        Reset Data Suara & Pemilih
                      </button>
                    </>
                  ) : (
                    <div className="text-xs text-muted italic bg-slate-50 border border-slate-200 px-3.5 py-2 rounded-xl">
                      Mode Produksi: Kontrol simulasi demo dinonaktifkan demi integritas data suara dan audit.
                    </div>
                  )}
                </div>
              </div>

              {/* Parameter Keamanan */}
              <div className="bg-white p-6 rounded-2xl border border-[#D9E8F4] shadow-sm space-y-4">
                <div>
                  <h3 className="text-base font-bold text-[#0B3A66]">
                    Parameter Keamanan Sistem (OWASP ASVS Standard)
                  </h3>
                  <p className="text-xs text-[#52687D]">
                    Konfigurasi proteksi brute force, durasi sesi pemilih, dan pembatasan laju (rate limiting).
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div className="p-3.5 rounded-xl border border-line bg-surface">
                    <div className="text-[11px] text-muted font-medium">Batas Percobaan Login Salah</div>
                    <div className="text-sm font-bold text-navy mt-0.5">5 kali percobaan per NIM</div>
                    <p className="text-[10px] text-muted mt-1">Akun dikunci sementara 15 menit jika terlampaui.</p>
                  </div>
                  <div className="p-3.5 rounded-xl border border-line bg-surface">
                    <div className="text-[11px] text-muted font-medium">Masa Aktif Sesi Pemilih (TTL)</div>
                    <div className="text-sm font-bold text-navy mt-0.5">10 Menit</div>
                    <p className="text-[10px] text-muted mt-1">Sesi ditutup otomatis jika tidak segera mengirim suara.</p>
                  </div>
                  <div className="p-3.5 rounded-xl border border-line bg-surface">
                    <div className="text-[11px] text-muted font-medium">Kewajiban Verifikasi Identitas</div>
                    <div className="text-sm font-bold text-emerald-700 mt-0.5">Ditegakkan di Database</div>
                    <p className="text-[10px] text-muted mt-1">Hanya status VERIFIED yang diizinkan mengambil surat suara.</p>
                  </div>
                  <div className="p-3.5 rounded-xl border border-line bg-surface">
                    <div className="text-[11px] text-muted font-medium">Kerahasiaan Suara (Anonymous Token)</div>
                    <div className="text-sm font-bold text-[#0B73BD] mt-0.5">Anonim & Terpisah (Ballotbox)</div>
                    <p className="text-[10px] text-muted mt-1">Tidak ada kaitan antara identitas pemilih dan pilihan paslon.</p>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </main>

      {/* Candidate Modal Preview */}
      <CandidateDetailModal
        candidate={previewCandidate}
        onClose={() => setPreviewCandidate(null)}
        isVotingMode={false}
      />

      {/* Add Candidate Modal */}
      {showAddCandidateModal && (
        <div
          role="dialog"
          aria-modal="true"
          className="animate-fade-in fixed inset-0 z-50 overflow-y-auto bg-navy/60 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="animate-pop bg-white rounded-2xl max-w-lg w-full p-6 space-y-4 shadow-xl border border-[#D9E8F4]">
            <div className="flex items-center justify-between border-b border-[#D9E8F4] pb-3">
              <h3 className="text-base font-bold text-[#0B3A66]">Formulir Pendaftaran Paslon</h3>
              <button onClick={() => setShowAddCandidateModal(false)} className="text-[#52687D]">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateCandidate} className="space-y-3 text-xs">
              <div>
                <label className="block font-bold mb-1">Nomor Urut Paslon</label>
                <input
                  type="text"
                  value={newOrderNumber}
                  onChange={(e) => setNewOrderNumber(e.target.value)}
                  className="w-full p-2 border rounded-lg"
                  required
                />
              </div>

              <div>
                <label className="block font-bold mb-1">Nama Calon Ketua</label>
                <input
                  type="text"
                  value={newChairperson}
                  onChange={(e) => setNewChairperson(e.target.value)}
                  placeholder="Contoh: Ilham Syahputra"
                  className="w-full p-2 border rounded-lg"
                  required
                />
              </div>

              <div>
                <label className="block font-bold mb-1">Nama Calon Wakil Ketua</label>
                <input
                  type="text"
                  value={newViceChairperson}
                  onChange={(e) => setNewViceChairperson(e.target.value)}
                  placeholder="Contoh: Rina Anggraini"
                  className="w-full p-2 border rounded-lg"
                  required
                />
              </div>

              <div>
                <label className="block font-bold mb-1">Tagline</label>
                <input
                  type="text"
                  value={newTagline}
                  onChange={(e) => setNewTagline(e.target.value)}
                  placeholder="Contoh: Integritas Tanpa Batas"
                  className="w-full p-2 border rounded-lg"
                />
              </div>

              <div>
                <label className="block font-bold mb-1">Ringkasan Visi</label>
                <textarea
                  value={newVision}
                  onChange={(e) => setNewVision(e.target.value)}
                  rows={2}
                  className="w-full p-2 border rounded-lg"
                  placeholder="Visi pasangan calon..."
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddCandidateModal(false)}
                  className="px-3 py-1.5 border rounded-lg text-slate-600"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 bg-[#0B3A66] text-white rounded-lg font-bold hover:bg-[#0B73BD]"
                >
                  Simpan & Sahkan
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add Announcement Modal */}
      {showAddAnnounceModal && (
        <div
          role="dialog"
          aria-modal="true"
          className="animate-fade-in fixed inset-0 z-50 overflow-y-auto bg-navy/60 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="animate-pop bg-white rounded-2xl max-w-lg w-full p-6 space-y-4 shadow-xl border border-[#D9E8F4]">
            <div className="flex items-center justify-between border-b border-[#D9E8F4] pb-3">
              <h3 className="text-base font-bold text-[#0B3A66]">Penerbitan Pengumuman Resmi</h3>
              <button onClick={() => setShowAddAnnounceModal(false)} className="text-[#52687D]">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateAnnouncement} className="space-y-3 text-xs">
              <div>
                <label className="block font-bold mb-1">Judul Pengumuman</label>
                <input
                  type="text"
                  value={newAnnTitle}
                  onChange={(e) => setNewAnnTitle(e.target.value)}
                  className="w-full p-2 border rounded-lg"
                  required
                />
              </div>

              <div>
                <label className="block font-bold mb-1">Kategori</label>
                <select
                  value={newAnnCategory}
                  onChange={(e) => setNewAnnCategory(e.target.value as any)}
                  className="w-full p-2 border rounded-lg"
                >
                  <option value="Pemberitahuan">Pemberitahuan</option>
                  <option value="Regulasi">Regulasi</option>
                  <option value="Tahapan">Tahapan</option>
                  <option value="Sosialisasi">Sosialisasi</option>
                  <option value="Hasil">Hasil</option>
                </select>
              </div>

              <div>
                <label className="block font-bold mb-1">Isi Lengkap Pengumuman</label>
                <textarea
                  value={newAnnContent}
                  onChange={(e) => setNewAnnContent(e.target.value)}
                  rows={4}
                  className="w-full p-2 border rounded-lg"
                  required
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddAnnounceModal(false)}
                  className="px-3 py-1.5 border rounded-lg text-slate-600"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 bg-[#0B3A66] text-white rounded-lg font-bold hover:bg-[#0B73BD]"
                >
                  Publikasikan Sekarang
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Buka Pemilihan Resmi (OPEN) */}
      {showOpenElectionModal && (
        <div
          role="dialog"
          aria-modal="true"
          className="animate-fade-in fixed inset-0 z-50 overflow-y-auto bg-navy/70 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="animate-pop bg-white rounded-3xl max-w-lg w-full p-6 sm:p-7 space-y-5 shadow-2xl border border-line">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-2xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                <Vote className="w-6 h-6" />
              </div>
              <div>
                <span className="text-[11px] font-bold tracking-wider uppercase text-emerald-700">Tindakan Kritis KPUM</span>
                <h3 className="text-lg font-black text-navy">Buka Pemilihan Resmi (OPEN)</h3>
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-900 leading-relaxed space-y-2">
              <div className="font-bold flex items-center gap-1.5 text-amber-800">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>Persyaratan Peluncuran Pemilihan:</span>
              </div>
              <ul className="list-disc list-inside space-y-1 text-[11px]">
                <li>Daftar Pemilih Tetap (DPT) harus dalam status <strong>DIBEKUKAN (LOCKED)</strong>.</li>
                <li>Minimal <strong>2 Pasangan Calon (Paslon)</strong> telah diverifikasi dan dipublikasikan.</li>
                <li>Setelah dibuka (status OPEN), pemilih dapat mulai login dan memberikan suara secara sah.</li>
              </ul>
            </div>

            {openElectionError && (
              <div role="alert" className="p-3.5 rounded-xl border border-rose-200 bg-rose-50 text-xs font-medium text-rose-800 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <span>{openElectionError}</span>
              </div>
            )}

            <div className="space-y-2">
              <label className="block text-xs font-bold text-navy">
                Ketik <span className="font-mono text-rose-600 font-extrabold select-all">PEMIRA POLMED 2026</span> untuk konfirmasi:
              </label>
              <input
                type="text"
                value={openElectionConfirmText}
                onChange={(e) => setOpenElectionConfirmText(e.target.value)}
                placeholder="PEMIRA POLMED 2026"
                className="w-full px-3.5 py-2.5 rounded-xl border border-line text-sm font-bold font-mono focus:outline-hidden focus:border-emerald-600"
              />
            </div>

            <div className="flex justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => {
                  setShowOpenElectionModal(false);
                  setOpenElectionConfirmText('');
                  setOpenElectionError(null);
                }}
                disabled={isOpenElectionLoading}
                className="px-4 py-2 border border-line rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleOpenOfficialElection}
                disabled={isOpenElectionLoading || openElectionConfirmText.trim().toUpperCase() !== 'PEMIRA POLMED 2026'}
                className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white rounded-xl text-xs font-bold flex items-center gap-2 cursor-pointer shadow-md"
              >
                {isOpenElectionLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Vote className="w-4 h-4" />}
                <span>Buka Pemilihan Resmi Sekarang</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Ganti Kata Sandi */}
      {showChangePasswordModal && (
        <div
          role="dialog"
          aria-modal="true"
          className="animate-fade-in fixed inset-0 z-50 overflow-y-auto bg-navy/60 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="animate-pop bg-white rounded-2xl max-w-md w-full p-6 space-y-4 shadow-xl border border-[#D9E8F4]">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[#0B3A66]">Ganti Kata Sandi Akun</h3>
              <button
                onClick={() => setShowChangePasswordModal(false)}
                className="p-1 rounded-lg hover:bg-slate-100 text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {passwordChangeError && (
              <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs">
                {passwordChangeError}
              </div>
            )}

            <form onSubmit={handleChangePassword} className="space-y-3 text-xs">
              <div>
                <label className="block font-bold mb-1 text-slate-700">Kata Sandi Saat Ini</label>
                <input
                  type="password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="w-full p-2 border border-line rounded-lg"
                  required
                />
              </div>
              <div>
                <label className="block font-bold mb-1 text-slate-700">Kata Sandi Baru (Min. 8 karakter)</label>
                <input
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full p-2 border border-line rounded-lg"
                  required
                />
              </div>
              <div>
                <label className="block font-bold mb-1 text-slate-700">Konfirmasi Kata Sandi Baru</label>
                <input
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="w-full p-2 border border-line rounded-lg"
                  required
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowChangePasswordModal(false)}
                  className="px-3 py-1.5 border rounded-lg text-slate-600"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isChangingPassword}
                  className="px-4 py-1.5 bg-[#0B3A66] text-white rounded-lg font-bold hover:bg-[#0B73BD] disabled:opacity-50"
                >
                  {isChangingPassword ? 'Menyimpan...' : 'Simpan Kata Sandi'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Tambah Petugas */}
      {showCreateUserModal && (
        <div
          role="dialog"
          aria-modal="true"
          className="animate-fade-in fixed inset-0 z-50 overflow-y-auto bg-navy/60 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="animate-pop bg-white rounded-2xl max-w-md w-full p-6 space-y-4 shadow-xl border border-[#D9E8F4]">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[#0B3A66]">Tambah Akun Petugas Baru</h3>
              <button
                onClick={() => setShowCreateUserModal(false)}
                className="p-1 rounded-lg hover:bg-slate-100 text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {createUserError && (
              <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs">
                {createUserError}
              </div>
            )}

            <form onSubmit={handleCreateStaffUser} className="space-y-3 text-xs">
              <div>
                <label className="block font-bold mb-1 text-slate-700">Username</label>
                <input
                  type="text"
                  value={newUsername}
                  onChange={(e) => setNewUsername(e.target.value)}
                  placeholder="mis. operator_teknik"
                  className="w-full p-2 border border-line rounded-lg"
                  required
                />
              </div>
              <div>
                <label className="block font-bold mb-1 text-slate-700">Nama Lengkap</label>
                <input
                  type="text"
                  value={newFullName}
                  onChange={(e) => setNewFullName(e.target.value)}
                  placeholder="Nama Lengkap Petugas"
                  className="w-full p-2 border border-line rounded-lg"
                  required
                />
              </div>
              <div>
                <label className="block font-bold mb-1 text-slate-700">Jabatan / Keterangan</label>
                <input
                  type="text"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="Operator Verifikasi Lapangan"
                  className="w-full p-2 border border-line rounded-lg"
                />
              </div>
              <div>
                <label className="block font-bold mb-1 text-slate-700">Peran (Role)</label>
                <select
                  value={newRole}
                  onChange={(e) => setNewRole(e.target.value)}
                  className="w-full p-2 border border-line rounded-lg bg-white"
                >
                  <option value="KPUM_OPERATOR">Operator KPUM (Verifikasi & DPT)</option>
                  <option value="BAWASRA">Petugas Pengawas BAWASRA</option>
                  <option value="KPUM_CHAIR">Ketua KPUM</option>
                </select>
              </div>
              <div>
                <label className="block font-bold mb-1 text-slate-700">Kata Sandi Awal (Min. 8 karakter)</label>
                <input
                  type="password"
                  value={newUserPassword}
                  onChange={(e) => setNewUserPassword(e.target.value)}
                  placeholder="Minimal 8 karakter"
                  className="w-full p-2 border border-line rounded-lg"
                  required
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateUserModal(false)}
                  className="px-3 py-1.5 border rounded-lg text-slate-600"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isCreatingUser}
                  className="px-4 py-1.5 bg-[#0B3A66] text-white rounded-lg font-bold hover:bg-[#0B73BD] disabled:opacity-50"
                >
                  {isCreatingUser ? 'Membuat...' : 'Buat Akun Petugas'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
