import React, { useState } from 'react';
import {
  Shield,
  BarChart3,
  AlertTriangle,
  FileText,
  Clock,
  Download,
  Printer,
  Search,
  Filter,
  CheckCircle2,
  XCircle,
  Eye,
  Edit3,
  UserCheck,
  ChevronRight,
  LogOut,
  Bell,
  Lock,
  ChevronDown,
  Info,
  Network
} from 'lucide-react';
import { CountUp, LogoMark } from '../common/ui';
import { AnomalyReport, AuditLogEntry, ElectionStats, ProdiParticipation, StaffUser, StudentVoter } from '../../types/pemira';
import { ClassHierarchy } from '../kpum/ClassHierarchy';
import { FieldDesk } from './FieldDesk';

interface BawasraDashboardProps {
  staffUser: StaffUser;
  stats: ElectionStats;
  students: StudentVoter[];
  anomalies: AnomalyReport[];
  auditLogs: AuditLogEntry[];
  prodi: ProdiParticipation[];
  /** Muat ulang statistik/daftar dari server (dipanggil setelah aksi lapangan). */
  onRefresh: () => void;
  /** Cari pemilih di server (daftar lengkap ±8.000 tidak dimuat ke browser). */
  onSearchVoters: (q: string) => void;
  /** Simpan temuan ke server; melempar error bila gagal. */
  onAddFindingNote: (anomalyId: string, note: string) => Promise<void>;
  onLogout: () => void;
}

type BawasraTab = 'ringkasan' | 'hierarki' | 'partisipasi' | 'anomali' | 'audit' | 'laporan';

export const BawasraDashboard: React.FC<BawasraDashboardProps> = ({
  staffUser,
  stats,
  students,
  anomalies,
  auditLogs,
  prodi,
  onRefresh,
  onSearchVoters,
  onAddFindingNote,
  onLogout,
}) => {
  const [activeTab, setActiveTab] = useState<BawasraTab>('ringkasan');
  const [selectedAnomaly, setSelectedAnomaly] = useState<AnomalyReport | null>(null);
  const [findingModalOpen, setFindingModalOpen] = useState(false);
  const [findingText, setFindingText] = useState('');
  const [successToast, setSuccessToast] = useState<string | null>(null);

  // Filters for Data Partisipasi
  const [searchNim, setSearchNim] = useState('');
  const [statusFilter, setStatusFilter] = useState<'Semua' | 'Sudah' | 'Belum'>('Semua');
  const [prodiFilter, setProdiFilter] = useState('Semua');

  const filteredStudents = students.filter((s) => {
    const matchNim = s.nim.includes(searchNim) || s.fullName.toLowerCase().includes(searchNim.toLowerCase());
    const matchStatus =
      statusFilter === 'Semua'
        ? true
        : statusFilter === 'Sudah'
        ? s.hasVoted
        : !s.hasVoted;
    const matchProdi = prodiFilter === 'Semua' || s.prodi.includes(prodiFilter);
    return matchNim && matchStatus && matchProdi;
  });

  const handleOpenFinding = (anomaly: AnomalyReport) => {
    setSelectedAnomaly(anomaly);
    setFindingText(anomaly.findingsNote || '');
    setFindingModalOpen(true);
  };

  const handleSaveFinding = async () => {
    if (!selectedAnomaly) return;
    try {
      await onAddFindingNote(selectedAnomaly.id, findingText);
      setFindingModalOpen(false);
      setSuccessToast('Catatan telaah pengawasan berhasil disimpan ke Log Audit.');
    } catch (e) {
      setSuccessToast(e instanceof Error ? e.message : 'Catatan gagal disimpan.');
    }
    setTimeout(() => setSuccessToast(null), 3500);
  };

  const handleDownloadReport = () => {
    // Sel CSV dikutip dan diawali ' bila berawal = + - @ (cegah formula injection saat dibuka di Excel).
    const cell = (v: string | number) => {
      let t = String(v);
      if (/^[=+\-@\t\r]/.test(t)) t = `'${t}`;
      return `"${t.replace(/"/g, '""')}"`;
    };
    const lines = [
      [cell('Laporan Pengawasan Pemira Polmed 2026')],
      ['Total DPT', 'Sudah Memilih', 'Belum Memilih', 'Partisipasi (%)'].map(cell),
      [stats.totalDpt, stats.votedCount, stats.unvotedCount, stats.participationPercentage.toFixed(1)].map(cell),
      [],
      [cell(`Status hak pilih sesuai pencarian terakhir di tab Data Partisipasi (${students.length} baris, maks. 200; tanpa pilihan suara)`)],
      ['NIM', 'Nama', 'Program Studi', 'Status Hak Pilih'].map(cell),
      ...students.map((x) => [x.maskedNim || x.nim, x.fullName, x.prodi, x.hasVoted ? 'Sudah Memilih' : 'Belum Memilih'].map(cell)),
    ].map((r) => r.join(','));
    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `Rekap_Pengawasan_BAWASRA_POLMED_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="min-h-dvh bg-surface flex flex-col md:flex-row text-ink">
      {/* Toast Notification */}
      {successToast && (
        <div className="animate-fade-up fixed top-4 right-4 left-4 sm:left-auto z-[60] bg-emerald-800 text-white px-4 py-3 rounded-xl shadow-lg border border-emerald-700 text-xs flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-300" />
          <span>{successToast}</span>
        </div>
      )}

      {/* Sidebar BAWASRA */}
      <aside aria-label="BAWASRA Sidebar" className="w-full md:w-64 bg-linear-to-b from-[#0B3A66] to-[#05213A] text-slate-200 md:border-r border-[#0B73BD]/30 flex flex-col justify-between shrink-0 sticky top-0 z-30 md:h-dvh md:overflow-y-auto pt-[env(safe-area-inset-top)] md:pt-0 shadow-lg md:shadow-none">
        <div>
          {/* Logo & Identity */}
          <div className="p-3.5 md:p-6 md:border-b border-white/10 flex items-center gap-3">
            <LogoMark size={40} plate />
            <div>
              <div className="font-bold text-white text-sm">PANEL BAWASRA</div>
              <div className="text-[11px] text-slate-400">Pengawasan Pemira 2026</div>
            </div>
            <button onClick={onLogout} className="md:hidden ml-auto inline-flex items-center gap-1.5 rounded-lg border border-rose-400/30 bg-rose-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-rose-200 cursor-pointer" aria-label="Keluar"><LogOut className="w-3.5 h-3.5" />Keluar</button>
          </div>

          {/* Navigation Items */}
          <nav className="flex md:block gap-1.5 md:gap-0 md:space-y-1 p-2.5 md:p-4 text-xs overflow-x-auto md:overflow-visible [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            <button
              onClick={() => setActiveTab('ringkasan')}
              className={`md:w-full shrink-0 whitespace-nowrap flex items-center gap-2.5 px-3 py-2.5 rounded-xl font-medium transition-all duration-200 cursor-pointer ${
                activeTab === 'ringkasan'
                  ? 'bg-[#0B73BD] text-white shadow-md shadow-black/25'
                  : 'text-slate-300 hover:bg-white/5 hover:text-white'
              }`}
            >
              <BarChart3 className="w-4 h-4 text-sky-400" />
              <span>Ringkasan Pengawasan</span>
            </button>

            <button
              onClick={() => setActiveTab('hierarki')}
              className={`md:w-full shrink-0 whitespace-nowrap flex items-center gap-2.5 px-3 py-2.5 rounded-xl font-medium transition-all duration-200 cursor-pointer ${
                activeTab === 'hierarki'
                  ? 'bg-[#0B73BD] text-white shadow-md shadow-black/25'
                  : 'text-slate-300 hover:bg-white/5 hover:text-white'
              }`}
            >
              <Network className="w-4 h-4 text-indigo-400" />
              <span>Jurusan · Prodi · Kelas</span>
            </button>

            <button
              onClick={() => setActiveTab('partisipasi')}
              className={`md:w-full shrink-0 whitespace-nowrap flex items-center gap-2.5 px-3 py-2.5 rounded-xl font-medium transition-all duration-200 cursor-pointer ${
                activeTab === 'partisipasi'
                  ? 'bg-[#0B73BD] text-white shadow-md shadow-black/25'
                  : 'text-slate-300 hover:bg-white/5 hover:text-white'
              }`}
            >
              <UserCheck className="w-4 h-4 text-emerald-400" />
              <span>Data Partisipasi (DPT)</span>
            </button>

            <button
              onClick={() => setActiveTab('anomali')}
              className={`md:w-full shrink-0 whitespace-nowrap flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-xl font-medium transition-all duration-200 cursor-pointer ${
                activeTab === 'anomali'
                  ? 'bg-[#0B73BD] text-white shadow-md shadow-black/25'
                  : 'text-slate-300 hover:bg-white/5 hover:text-white'
              }`}
            >
              <div className="flex items-center gap-2.5">
                <AlertTriangle className="w-4 h-4 text-amber-400" />
                <span>Pemeriksaan Anomali</span>
              </div>
              <span className="w-5 h-5 rounded-full bg-amber-500/30 text-amber-300 text-[10px] font-bold flex items-center justify-center">
                {anomalies.filter((a) => a.status === 'Perlu Peninjauan').length}
              </span>
            </button>

            <button
              onClick={() => setActiveTab('audit')}
              className={`md:w-full shrink-0 whitespace-nowrap flex items-center gap-2.5 px-3 py-2.5 rounded-xl font-medium transition-all duration-200 cursor-pointer ${
                activeTab === 'audit'
                  ? 'bg-[#0B73BD] text-white shadow-md shadow-black/25'
                  : 'text-slate-300 hover:bg-white/5 hover:text-white'
              }`}
            >
              <Clock className="w-4 h-4 text-indigo-400" />
              <span>Log Aktivitas & Audit</span>
            </button>

            <button
              onClick={() => setActiveTab('laporan')}
              className={`md:w-full shrink-0 whitespace-nowrap flex items-center gap-2.5 px-3 py-2.5 rounded-xl font-medium transition-all duration-200 cursor-pointer ${
                activeTab === 'laporan'
                  ? 'bg-[#0B73BD] text-white shadow-md shadow-black/25'
                  : 'text-slate-300 hover:bg-white/5 hover:text-white'
              }`}
            >
              <FileText className="w-4 h-4 text-leaf-400" />
              <span>Laporan & Rekap Hasil</span>
            </button>
          </nav>
        </div>

        {/* User profile & logout */}
        <div className="hidden md:block p-4 border-t border-white/10 space-y-3">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-full bg-slate-700 text-white flex items-center justify-center text-xs font-bold font-mono">
              BW
            </div>
            <div className="truncate">
              <div className="text-xs font-bold text-white truncate">{staffUser.fullName}</div>
              <div className="text-[10px] text-slate-400 truncate">{staffUser.title || 'Petugas BAWASRA'}</div>
            </div>
          </div>

          <button
            onClick={onLogout}
            className="w-full py-2 px-3 rounded-lg text-xs font-semibold text-rose-300 bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/20 flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Keluar Panel Pengawas</span>
          </button>
        </div>
      </aside>

      {/* Main Area */}
      <main className="flex-1 flex flex-col min-w-0 overflow-y-auto">
        {/* Topbar */}
        <header className="bg-white border-b border-[#D9E8F4] px-4 sm:px-6 py-3 sm:py-4 flex items-center justify-between gap-3 sm:gap-4">
          <div>
            <div className="text-xs text-[#52687D]">
              Panel Pengawasan Terpadu / <span className="text-[#0B3A66] font-semibold uppercase">{activeTab}</span>
            </div>
            <h2 className="text-sm sm:text-lg font-bold text-[#0B3A66] mt-0.5 leading-snug line-clamp-2">
              Badan Pengawas Pemira (BAWASRA) Polmed
            </h2>
          </div>

          <div className="flex items-center gap-3 text-xs">
            <div className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200">
              <Shield className="w-3.5 h-3.5 text-emerald-600" />
              <span className="font-semibold">Integritas Pengawasan Aktif</span>
            </div>

            <div className="text-[11px] text-[#52687D] bg-[#F1F8FD] px-2.5 py-1.5 rounded-lg border border-[#D9E8F4] flex items-center gap-1.5">
              <Lock className="w-3 h-3 text-[#00903C]" />
              <span>Pilihan Pemilih Terisolasi</span>
            </div>
          </div>
        </header>

        {/* Content Body */}
        <div className="p-4 sm:p-6 space-y-5 sm:space-y-6">
          {activeTab === 'hierarki' && (
            <div className="reveal space-y-4">
              <div>
                <h3 className="text-base font-bold text-[#0B3A66]">Pemantauan per Jurusan, Program Studi, dan Kelas</h3>
                <p className="text-xs text-[#52687D] mt-0.5">Jumlah DPT, terverifikasi, sudah/belum memilih, dan status sesi tiap kelas. Hanya status — tanpa pilihan individu.</p>
              </div>
              <ClassHierarchy readOnly />
            </div>
          )}

          {/* TAB 1: RINGKASAN PENGAWASAN */}
          {activeTab === 'ringkasan' && (
            <div className="reveal space-y-6">
              {/* Stat Cards */}
              <div className="stagger grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
                <div className="bg-white p-4 sm:p-5 rounded-2xl border border-[#D9E8F4] shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md">
                  <div className="text-xs font-semibold text-[#52687D]">Total DPT Disahkan</div>
                  <div className="text-2xl font-black text-[#0B3A66] font-mono mt-1 tabular-nums">
                    <CountUp value={stats.totalDpt} />
                  </div>
                  <div className="text-[11px] text-slate-500 mt-1">Mahasiswa Terdata</div>
                </div>

                <div className="bg-white p-4 sm:p-5 rounded-2xl border border-[#D9E8F4] shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md">
                  <div className="text-xs font-semibold text-emerald-700">Sudah Menggunakan Hak</div>
                  <div className="text-2xl font-black text-emerald-700 font-mono mt-1 tabular-nums">
                    <CountUp value={stats.votedCount} />
                  </div>
                  <div className="text-[11px] text-emerald-600 mt-1">Suara Sah Masuk</div>
                </div>

                <div className="bg-white p-4 sm:p-5 rounded-2xl border border-[#D9E8F4] shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md">
                  <div className="text-xs font-semibold text-amber-700">Belum Menggunakan Hak</div>
                  <div className="text-2xl font-black text-amber-700 font-mono mt-1 tabular-nums">
                    <CountUp value={stats.unvotedCount} />
                  </div>
                  <div className="text-[11px] text-amber-600 mt-1">Menunggu Penyaluran</div>
                </div>

                <div className="bg-white p-4 sm:p-5 rounded-2xl border border-[#D9E8F4] shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md">
                  <div className="text-xs font-semibold text-[#0B73BD]">Partisipasi Agregat</div>
                  <div className="text-2xl font-black text-[#0B73BD] font-mono mt-1 tabular-nums">
                    <CountUp value={stats.participationPercentage} decimals={1} suffix="%" />
                  </div>
                  <div className="text-[11px] text-slate-500 mt-1">Ketercapaian Kuorum</div>
                </div>
              </div>

              {/* Anomaly Alerts & Quick Actions */}
              <div className="bg-white p-6 rounded-2xl border border-[#D9E8F4] shadow-sm space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-[#0B3A66] flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 text-amber-500" />
                    <span>Indikasi Anomali Yang Membutuhkan Tindakan Pengawas</span>
                  </h3>
                  <button
                    onClick={() => setActiveTab('anomali')}
                    className="text-xs font-semibold text-[#0B73BD] hover:underline"
                  >
                    Buka Semua ({anomalies.length})
                  </button>
                </div>

                <div className="space-y-3">
                  {anomalies.slice(0, 2).map((anom) => (
                    <div
                      key={anom.id}
                      className="p-4 rounded-xl border border-amber-200 bg-amber-50/50 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-bold text-[#0B3A66]">{anom.id}</span>
                          <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-200 text-amber-900">
                            {anom.type}
                          </span>
                          <span className="text-slate-500">{anom.timestamp}</span>
                        </div>
                        <p className="text-slate-700">{anom.details}</p>
                      </div>

                      <button
                        onClick={() => handleOpenFinding(anom)}
                        className="px-3 py-1.5 rounded-lg font-semibold text-xs text-white bg-[#0B3A66] hover:bg-[#0B73BD] transition-colors shrink-0 cursor-pointer"
                      >
                        Catat Temuan
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              {/* Participation per Prodi Distribution */}
              <div className="bg-white p-6 rounded-2xl border border-[#D9E8F4] shadow-sm space-y-4">
                <h3 className="text-sm font-bold text-[#0B3A66]">
                  Monitoring Partisipasi per Program Studi
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {prodi.slice(0, 6).map((item, idx) => (
                    <div key={idx} className="p-3 rounded-xl bg-[#F1F8FD] border border-[#D9E8F4] space-y-1.5 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-[#0B3A66]">{item.prodi}</span>
                        <span className="font-mono font-bold text-[#0B73BD]">{item.percentage}%</span>
                      </div>
                      <div className="w-full h-2 rounded-full bg-slate-200 overflow-hidden">
                        <div
                          className="h-full bg-[#00903C] rounded-full"
                          style={{ width: `${item.percentage}%` }}
                        />
                      </div>
                      <div className="text-[11px] text-[#52687D] flex justify-between">
                        <span>Sudah Memilih: {item.voted}</span>
                        <span>Total DPT: {item.total}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: DATA PARTISIPASI (AKSES TERBATAS) */}
          {activeTab === 'partisipasi' && (
            <div className="reveal space-y-5">
            <FieldDesk onChanged={onRefresh} />
            <div className="bg-white p-6 rounded-2xl border border-[#D9E8F4] shadow-sm space-y-4">
              <div>
                <h3 className="text-base font-bold text-[#0B3A66]">
                  Daftar Status Hak Pilih Mahasiswa (Akses Terbatas Pengawas)
                </h3>
                <p className="text-xs text-[#52687D] mt-1">
                  Pengawas berhak memeriksa status apakah mahasiswa telah menggunakan hak pilih atau belum. Sesuai prinsip kerahasiaan, kolom "kandidat yang dipilih" TIDAK ADA dan terpisah secara mutlak.
                </p>
              </div>

              {/* Filters */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
                <div className="relative">
                  <Search className="w-4 h-4 text-[#52687D] absolute left-3 top-3" />
                  <input
                    type="text"
                    value={searchNim}
                    onChange={(e) => { setSearchNim(e.target.value); onSearchVoters(e.target.value); }}
                    placeholder="Cari NIM atau Nama..."
                    className="w-full pl-9 pr-3 py-2 text-xs rounded-xl border border-[#D9E8F4] focus:outline-hidden focus:border-[#0B73BD]"
                  />
                </div>

                <div>
                  <select
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value as any)}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-[#D9E8F4] focus:outline-hidden focus:border-[#0B73BD] text-slate-700"
                  >
                    <option value="Semua">Semua Status Pemilih</option>
                    <option value="Sudah">Sudah Menggunakan Hak</option>
                    <option value="Belum">Belum Menggunakan Hak</option>
                  </select>
                </div>

                <div>
                  <select
                    value={prodiFilter}
                    onChange={(e) => setProdiFilter(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-[#D9E8F4] focus:outline-hidden focus:border-[#0B73BD] text-slate-700"
                  >
                    <option value="Semua">Semua Program Studi</option>
                    <option value="Rekayasa Perangkat Lunak">D4 RPL</option>
                    <option value="Teknik Komputer">D3 Teknik Komputer</option>
                    <option value="Teknik Mesin">D3 Teknik Mesin</option>
                    <option value="Akuntansi">D4 Akuntansi</option>
                    <option value="Administrasi Bisnis">D4 Administrasi Bisnis</option>
                  </select>
                </div>
              </div>

              {/* Table conforming to Section 6.1 */}
              <div className="overflow-x-auto border border-[#D9E8F4] rounded-xl">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#F1F8FD] text-[#0B3A66] font-bold border-b border-[#D9E8F4]">
                    <tr>
                      <th className="py-3 px-4">NIM</th>
                      <th className="py-3 px-4">Nama Mahasiswa</th>
                      <th className="py-3 px-4">Program Studi</th>
                      <th className="py-3 px-4">Kelas</th>
                      <th className="py-3 px-4">Status Penggunaan Hak</th>
                      <th className="py-3 px-4">Tinta</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#D9E8F4]">
                    {filteredStudents.map((std) => (
                      <tr key={std.id} className="hover:bg-slate-50 transition-colors">
                        <td className="py-3 px-4 font-mono font-medium text-slate-800">
                          {std.maskedNim}
                        </td>
                        <td className="py-3 px-4 font-semibold text-[#0B3A66]">
                          {std.fullName}
                        </td>
                        <td className="py-3 px-4 text-slate-600">
                          {std.prodi}
                        </td>
                        <td className="py-3 px-4 text-slate-600 font-mono">
                          {std.className}
                        </td>
                        <td className="py-3 px-4">
                          {std.hasVoted ? (
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200">
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                              Sudah Menggunakan
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">
                              <Clock className="w-3.5 h-3.5 text-amber-600" />
                              Belum Menggunakan
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-slate-600">
                          {std.hasVoted ? (std.inkMarked ? 'Sudah' : 'Belum') : '-'}
                        </td>
                      </tr>
                    ))}
                    {filteredStudents.length === 0 && (
                      <tr><td colSpan={6} className="py-6 px-4 text-center text-[#52687D]">Tidak ada data yang cocok.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>

              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 text-[11px] text-slate-600 flex items-center gap-2">
                <Info className="w-4 h-4 text-[#00903C] shrink-0" />
                <span>
                  <strong>Catatan Khusus Bawasra:</strong> Tidak ada kolom "memilih kandidat". Data ini semata-mata memverifikasi status partisipasi, bukan isi suara.
                </span>
              </div>
            </div>
            </div>
          )}

          {/* TAB 3: PEMERIKSAAN ANOMALI */}
          {activeTab === 'anomali' && (
            <div className="reveal bg-white p-6 rounded-2xl border border-[#D9E8F4] shadow-sm space-y-4">
              <div>
                <h3 className="text-base font-bold text-[#0B3A66]">
                  Pusat Pemeriksaan & Analisis Anomali Sistem
                </h3>
                <p className="text-xs text-[#52687D] mt-1">
                  Anomali merupakan indikasi teknis yang perlu ditinjau, bukan secara otomatis bukti kecurangan. Setiap temuan pengawas dicatat ke audit log.
                </p>
              </div>

              <div className="space-y-4">
                {anomalies.map((anom) => (
                  <div
                    key={anom.id}
                    className="p-5 rounded-xl border border-[#D9E8F4] hover:border-[#0B73BD]/40 transition-colors space-y-3 bg-[#F1F8FD]"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono font-bold text-xs text-[#0B3A66]">
                          {anom.id}
                        </span>
                        <span className="px-2.5 py-0.5 rounded text-[11px] font-bold bg-white border border-[#D9E8F4] text-[#0B3A66]">
                          {anom.type}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            anom.priority === 'Tinggi'
                              ? 'bg-rose-100 text-rose-800'
                              : anom.priority === 'Sedang'
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-sky-100 text-sky-800'
                          }`}
                        >
                          Prioritas {anom.priority}
                        </span>
                      </div>
                      <span className="text-[11px] text-[#52687D] font-mono">
                        {anom.timestamp}
                      </span>
                    </div>

                    <p className="text-xs text-slate-700 leading-relaxed">
                      {anom.details}
                    </p>

                    <div className="text-[11px] text-[#52687D] flex flex-wrap items-center gap-4 pt-1">
                      <span>Perangkat / IP Terdeteksi: <strong className="text-slate-800 font-mono">{anom.detectedIpOrDevice}</strong></span>
                      <span>Terdampak: <strong className="text-slate-800">{anom.affectedCount} entitas</strong></span>
                    </div>

                    {anom.findingsNote && (
                      <div className="p-3 bg-white rounded-lg border border-emerald-200 text-xs text-emerald-900 space-y-1">
                        <div className="font-bold flex items-center gap-1.5 text-emerald-800">
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                          <span>Catatan Telaah Pengawas:</span>
                        </div>
                        <p className="text-emerald-800 text-[11px] leading-relaxed">
                          {anom.findingsNote}
                        </p>
                      </div>
                    )}

                    <div className="pt-2 border-t border-[#D9E8F4] flex items-center justify-end gap-2">
                      <button
                        onClick={() => handleOpenFinding(anom)}
                        className="px-3.5 py-1.5 rounded-lg text-xs font-semibold text-white bg-[#0B3A66] hover:bg-[#0B73BD] transition-colors flex items-center gap-1.5 cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span>{anom.findingsNote ? 'Ubah Catatan Temuan' : 'Catat Temuan Pengawas'}</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* TAB 4: AUDIT LOG */}
          {activeTab === 'audit' && (
            <div className="reveal bg-white p-6 rounded-2xl border border-[#D9E8F4] shadow-sm space-y-4">
              <div>
                <h3 className="text-base font-bold text-[#0B3A66]">
                  Jejak Audit Aktivitas Pengawasan & Sistem
                </h3>
                <p className="text-xs text-[#52687D] mt-1">
                  Catatan audit immutable (tidak dapat dimanipulasi) merekam seluruh interaksi operasional.
                </p>
              </div>

              <div className="overflow-x-auto border border-[#D9E8F4] rounded-xl">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#F1F8FD] text-[#0B3A66] font-bold border-b border-[#D9E8F4]">
                    <tr>
                      <th className="py-3 px-4">Waktu</th>
                      <th className="py-3 px-4">Aktor / Petugas</th>
                      <th className="py-3 px-4">Peran</th>
                      <th className="py-3 px-4">Tindakan</th>
                      <th className="py-3 px-4">Keterangan</th>
                      <th className="py-3 px-4">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#D9E8F4]">
                    {auditLogs.map((log) => (
                      <tr key={log.id} className="hover:bg-slate-50 transition-colors">
                        <td className="py-3 px-4 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                          {log.timestamp}
                        </td>
                        <td className="py-3 px-4 font-semibold text-[#0B3A66]">
                          {log.actor}
                        </td>
                        <td className="py-3 px-4 text-slate-600">
                          {log.role}
                        </td>
                        <td className="py-3 px-4">
                          <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded bg-slate-100 text-slate-800">
                            {log.actionType}
                          </span>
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

          {/* TAB 5: LAPORAN & REKAP */}
          {activeTab === 'laporan' && (
            <div className="reveal bg-white p-6 rounded-2xl border border-[#D9E8F4] shadow-sm space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h3 className="text-base font-bold text-[#0B3A66]">
                    Laporan Resmi Pengawasan Pemira
                  </h3>
                  <p className="text-xs text-[#52687D] mt-1">
                    Ekspor data partisipasi agregat dan ringkasan audit pengawasan untuk arsip BAWASRA.
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    onClick={handleDownloadReport}
                    className="px-4 py-2 rounded-xl text-xs font-semibold text-white bg-[#0B3A66] hover:bg-[#0B73BD] transition-colors flex items-center gap-2 cursor-pointer shadow-xs"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Unduh Laporan CSV</span>
                  </button>

                  <button
                    onClick={() => window.print()}
                    className="px-3.5 py-2 rounded-xl text-xs font-semibold text-[#0B3A66] bg-[#F1F8FD] hover:bg-slate-100 border border-[#D9E8F4] transition-colors flex items-center gap-1.5 cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5 text-[#52687D]" />
                    <span>Cetak Berkas</span>
                  </button>
                </div>
              </div>

              {/* Report Summary Preview */}
              <div className="p-6 rounded-2xl bg-[#F1F8FD] border border-[#D9E8F4] space-y-4">
                <div className="border-b border-[#D9E8F4] pb-4 text-center space-y-1">
                  <h4 className="font-bold text-sm text-[#0B3A66] uppercase">
                    Badan Pengawas Pemira (BAWASRA) Politeknik Negeri Medan
                  </h4>
                  <p className="text-xs text-[#52687D]">
                    Lembar Rekapitulasi Pengawasan Partisipasi Pemilihan Raya Periode 2026/2027
                  </p>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
                  <div className="bg-white p-3 rounded-xl border border-[#D9E8F4]">
                    <div className="text-[11px] text-[#52687D]">Daftar Pemilih Tetap:</div>
                    <div className="text-lg font-bold font-mono text-[#0B3A66] mt-0.5">{stats.totalDpt.toLocaleString('id-ID')}</div>
                  </div>
                  <div className="bg-white p-3 rounded-xl border border-[#D9E8F4]">
                    <div className="text-[11px] text-[#52687D]">Sudah Menggunakan Hak Pilih:</div>
                    <div className="text-lg font-bold font-mono text-emerald-700 mt-0.5">{stats.votedCount.toLocaleString('id-ID')}</div>
                  </div>
                  <div className="bg-white p-3 rounded-xl border border-[#D9E8F4]">
                    <div className="text-[11px] text-[#52687D]">Belum Menggunakan Hak Pilih:</div>
                    <div className="text-lg font-bold font-mono text-amber-700 mt-0.5">{stats.unvotedCount.toLocaleString('id-ID')}</div>
                  </div>
                  <div className="bg-white p-3 rounded-xl border border-[#D9E8F4]">
                    <div className="text-[11px] text-[#52687D]">Rasio Partisipasi:</div>
                    <div className="text-lg font-bold font-mono text-[#0B73BD] mt-0.5">{stats.participationPercentage.toLocaleString('id-ID', { maximumFractionDigits: 1 })}%</div>
                  </div>
                </div>

                <div className="text-xs text-[#52687D] pt-2">
                  Dokumen ini diverifikasi secara digital dan tidak memuat relasi pemilih dengan pasangan calon tertentu.
                </div>
              </div>
            </div>
          )}
        </div>
      </main>

      {/* Catat Temuan Modal */}
      {findingModalOpen && selectedAnomaly && (
        <div
          role="dialog"
          aria-modal="true"
          className="animate-fade-in fixed inset-0 z-50 overflow-y-auto bg-navy/60 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="animate-pop bg-white rounded-2xl max-w-lg w-full p-6 space-y-4 shadow-xl border border-[#D9E8F4]">
            <div className="flex items-center justify-between border-b border-[#D9E8F4] pb-3">
              <div>
                <span className="text-[10px] font-mono font-bold text-[#00903C] uppercase">
                  {selectedAnomaly.id}
                </span>
                <h3 className="text-sm font-bold text-[#0B3A66]">
                  Catat Temuan Telaah Pengawas
                </h3>
              </div>
              <button
                onClick={() => setFindingModalOpen(false)}
                className="text-[#52687D] hover:text-[#0C2238] text-xs font-semibold"
              >
                Batal
              </button>
            </div>

            <div className="p-3 rounded-xl bg-[#F1F8FD] text-xs text-slate-700 space-y-1">
              <div className="font-semibold text-[#0B3A66]">{selectedAnomaly.type}</div>
              <p className="text-[11px] text-slate-600">{selectedAnomaly.details}</p>
            </div>

            <div>
              <label className="block text-xs font-bold text-[#0B3A66] mb-1.5 uppercase tracking-wide">
                Catatan Hasil Klarifikasi & Rekomendasi BAWASRA:
              </label>
              <textarea
                value={findingText}
                onChange={(e) => setFindingText(e.target.value)}
                rows={4}
                placeholder="Tuliskan hasil klarifikasi lapangan, bukti pendukung, atau tindak lanjut..."
                className="w-full p-3 text-xs rounded-xl border border-[#D9E8F4] focus:outline-hidden focus:border-[#0B73BD] leading-relaxed"
              />
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                onClick={() => setFindingModalOpen(false)}
                className="px-4 py-2 text-xs font-semibold text-[#52687D] hover:bg-slate-100 rounded-lg"
              >
                Tutup
              </button>
              <button
                onClick={handleSaveFinding}
                className="px-4 py-2 text-xs font-bold text-white bg-[#0B3A66] hover:bg-[#0B73BD] rounded-lg transition-colors"
              >
                Simpan ke Audit Log
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
