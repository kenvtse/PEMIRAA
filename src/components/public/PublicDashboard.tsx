import React, { useState } from 'react';
import {
  BarChart3,
  Users,
  CheckCircle2,
  Clock,
  Calendar,
  Search,
  Filter,
  RefreshCw,
  Shield,
  ArrowRight,
  TrendingUp,
  FileText,
  AlertCircle,
  HelpCircle,
  ChevronRight,
  Lock,
  ArrowLeft,
  LogOut
} from 'lucide-react';
import { motion } from 'motion/react';
import { CountUp, LogoMark } from '../common/ui';
import { ElectionStats, ElectionSchedule, Announcement, ProdiParticipation, HourlyPoint } from '../../types/pemira';

interface PublicDashboardProps {
  stats: ElectionStats;
  schedules: ElectionSchedule[];
  announcements: Announcement[];
  prodi: ProdiParticipation[];
  hourly: HourlyPoint[];
  onRefresh: () => Promise<void> | void;
  onBack: () => void;
  onLogout: () => void;
  onNavigateHelp: () => void;
}

export const PublicDashboard: React.FC<PublicDashboardProps> = ({
  stats,
  schedules,
  announcements,
  prodi,
  hourly,
  onRefresh,
  onBack,
  onLogout,
  onNavigateHelp,
}) => {
  const [prodiSearch, setProdiSearch] = useState('');
  const [selectedAnnouncement, setSelectedAnnouncement] = useState<Announcement | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);

  // Filter prodi data
  const filteredProdis = prodi.filter((p) =>
    p.prodi.toLowerCase().includes(prodiSearch.toLowerCase())
  );

  const handleRefresh = async () => {
    setIsRefreshing(true);
    try { await onRefresh(); } finally { setIsRefreshing(false); }
  };

  return (
    <div className="min-h-dvh bg-surface">
      {/* Bilah atas ramping */}
      <header className="sticky top-0 z-30 bg-white/85 backdrop-blur-md border-b border-line pt-[env(safe-area-inset-top)]">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
          <button onClick={onBack} className="inline-flex items-center gap-2 text-sm font-semibold text-muted hover:text-navy transition-colors cursor-pointer min-w-0">
            <ArrowLeft className="w-4 h-4 shrink-0" />
            <LogoMark size={32} />
            <span className="truncate">Kembali</span>
          </button>
          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={handleRefresh}
              className="p-2.5 rounded-lg border border-line text-muted hover:text-navy hover:bg-surface transition-colors flex items-center gap-1.5 text-xs font-semibold cursor-pointer"
              title="Perbarui data"
              aria-label="Perbarui data"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin text-leaf' : ''}`} />
              <span className="hidden sm:inline">Perbarui</span>
            </button>
            <button
              onClick={onLogout}
              className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-white px-3 py-2 text-xs font-semibold text-rose-600 hover:bg-rose-50 hover:border-rose-200 transition-colors cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              Keluar
            </button>
          </div>
        </div>
      </header>

      <div className="max-w-7xl mx-auto space-y-6 px-4 sm:px-6 lg:px-8 py-6 sm:py-8 pb-[max(2rem,env(safe-area-inset-bottom))]">
        <div className="reveal">
          <h1 className="text-2xl sm:text-2xl sm:text-3xl font-extrabold text-navy">Pantau Partisipasi</h1>
          <p className="text-sm text-muted mt-1">Data agregat pemungutan suara Pemira Polmed 2026. Pilihan individu tidak ditampilkan.</p>
        </div>

        {/* Status & Last Updated Bar */}
        <div className="bg-white rounded-xl border border-[#D9E8F4] p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-3 flex-wrap">
            <span className="text-[#52687D]">Status Pemilihan:</span>
            <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold border ${
              stats.status === 'Sedang Berlangsung'
                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                : stats.status === 'Akan Dibuka'
                ? 'bg-amber-50 text-amber-800 border-amber-200'
                : 'bg-rose-50 text-rose-800 border-rose-200'
            }`}>
              <span className={`w-2 h-2 rounded-full ${
                stats.status === 'Sedang Berlangsung' ? 'bg-emerald-500 animate-pulse' : stats.status === 'Akan Dibuka' ? 'bg-amber-500' : 'bg-rose-500'
              }`} />
              {stats.status}
            </span>
            <span className="hidden sm:inline text-slate-300">·</span>
            <span className="text-[#52687D] flex items-center gap-1">
              <Clock className="w-3.5 h-3.5 text-[#00903C]" />
              Terakhir Diperbarui: <strong className="text-[#0B3A66] font-mono">{stats.lastUpdated}</strong>
            </span>
          </div>

          <div className="text-[11px] text-[#52687D] flex items-center gap-1.5">
            <Lock className="w-3.5 h-3.5 text-[#00903C]" />
            <span>Data Agregat Aman · Pilihan Individu Terenkripsi</span>
          </div>
        </div>

        {/* 4 Key Statistics Cards */}
        <div className="stagger grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-5">
          {/* Card 1: Total DPT */}
          <div className="bg-white p-4 sm:p-5 rounded-2xl border border-[#D9E8F4] shadow-sm space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-[#52687D] uppercase tracking-wider">
                Total Mahasiswa DPT
              </span>
              <div className="w-8 h-8 rounded-lg bg-slate-100 text-[#0B3A66] flex items-center justify-center">
                <Users className="w-4 h-4" />
              </div>
            </div>
            <div className="text-2xl sm:text-3xl font-extrabold text-[#0B3A66] font-mono tabular-nums">
              <CountUp value={stats.totalDpt} />
            </div>
            <div className="text-[11px] text-[#52687D]">
              Pemilih sah terdaftar se-Politeknik Negeri Medan
            </div>
          </div>

          {/* Card 2: Sudah Memilih */}
          <div className="bg-white p-4 sm:p-5 rounded-2xl border border-[#D9E8F4] shadow-sm space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-emerald-800 uppercase tracking-wider">
                Sudah Memilih
              </span>
              <div className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center">
                <CheckCircle2 className="w-4 h-4" />
              </div>
            </div>
            <div className="text-2xl sm:text-3xl font-extrabold text-emerald-700 font-mono tabular-nums">
              <CountUp value={stats.votedCount} />
            </div>
            <div className="text-[11px] text-emerald-600 font-medium">
              Suara sah tersimpan di kotak suara digital
            </div>
          </div>

          {/* Card 3: Belum Memilih */}
          <div className="bg-white p-4 sm:p-5 rounded-2xl border border-[#D9E8F4] shadow-sm space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-amber-800 uppercase tracking-wider">
                Belum Memilih
              </span>
              <div className="w-8 h-8 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center">
                <Clock className="w-4 h-4" />
              </div>
            </div>
            <div className="text-2xl sm:text-3xl font-extrabold text-amber-700 font-mono tabular-nums">
              <CountUp value={stats.unvotedCount} />
            </div>
            <div className="text-[11px] text-amber-700">
              Menunggu penyaluran hak pilih sebelum batas waktu
            </div>
          </div>

          {/* Card 4: Persentase Partisipasi */}
          <div className="bg-white p-4 sm:p-5 rounded-2xl border border-[#D9E8F4] shadow-sm space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-[#0B73BD] uppercase tracking-wider">
                Persentase Partisipasi
              </span>
              <div className="w-8 h-8 rounded-lg bg-sky-50 text-[#0B73BD] flex items-center justify-center">
                <BarChart3 className="w-4 h-4" />
              </div>
            </div>
            <div className="text-2xl sm:text-3xl font-extrabold text-[#0B73BD] font-mono tabular-nums">
              <CountUp value={stats.participationPercentage} decimals={1} suffix="%" />
            </div>
            <div className="text-[11px] text-[#52687D]">
              Target partisipasi minimum: 70.0%
            </div>
          </div>
        </div>

        {/* Global Participation Progress Bar */}
        <div className="bg-white rounded-2xl border border-[#D9E8F4] p-6 shadow-xs space-y-3">
          <div className="flex items-center justify-between text-xs font-semibold">
            <span className="text-[#0B3A66]">Progres Partisipasi Keseluruhan:</span>
            <span className="font-mono text-[#0B73BD] font-bold">
              {stats.votedCount} dari {stats.totalDpt} Mahasiswa ({stats.participationPercentage.toFixed(1)}%)
            </span>
          </div>

          <div className="w-full h-4 rounded-full bg-slate-100 overflow-hidden flex border border-[#D9E8F4]">
            <motion.div
              className="h-full bg-linear-to-r from-[#0B73BD] to-[#00903C] rounded-full"
              initial={{ width: 0 }}
              whileInView={{ width: `${stats.participationPercentage}%` }}
              viewport={{ once: true }}
              transition={{ duration: 1.1, ease: [0.22, 1, 0.36, 1] }}
            />
          </div>

          <div className="flex items-center justify-between text-[11px] text-[#52687D]">
            <span>0%</span>
            <span>Kuorum 50%</span>
            <span>100%</span>
          </div>
        </div>

        {/* Two-Column Analytics: Left = Hourly Trend; Right = Program Studi Breakdown */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-8">
          {/* Left: Hourly Distribution Chart */}
          <div className="lg:col-span-5 bg-white rounded-2xl border border-[#D9E8F4] p-6 shadow-xs flex flex-col justify-between space-y-6">
            <div>
              <div className="flex items-center justify-between mb-1">
                <h3 className="text-sm font-bold text-[#0B3A66]">
                  Tren Pemungutan Suara Berdasarkan Waktu
                </h3>
                <TrendingUp className="w-4 h-4 text-[#00903C]" />
              </div>
              <p className="text-xs text-[#52687D]">
                Jumlah suara yang masuk per jam operasional bilik suara daring.
              </p>
            </div>

            {/* Custom SVG/Bar Visualizer */}
            <div className="space-y-4">
              <div className="h-48 flex items-end justify-between gap-3 pt-6 border-b border-[#D9E8F4] px-2">
                {hourly.length === 0 && (
                  <p className="w-full self-center text-center text-xs text-[#52687D]">Belum ada suara masuk.</p>
                )}
                {hourly.map((item, idx) => {
                  const maxVotes = Math.max(1, ...hourly.map((h) => h.votes));
                  const heightPercent = Math.round((item.votes / maxVotes) * 100);

                  return (
                    <div key={idx} className="flex-1 flex flex-col items-center gap-2 h-full justify-end group">
                      <div className="text-[10px] font-mono text-[#52687D] opacity-0 group-hover:opacity-100 transition-opacity">
                        {item.votes}
                      </div>
                      <motion.div
                        className="w-full bg-[#0B3A66] hover:bg-[#00903C] rounded-t transition-colors duration-300"
                        initial={{ height: 0 }}
                        whileInView={{ height: `${heightPercent}%` }}
                        viewport={{ once: true }}
                        transition={{ duration: 0.8, delay: idx * 0.06, ease: [0.22, 1, 0.36, 1] }}
                        title={`${item.time}: ${item.votes} suara`}
                      />
                      <span className="text-[10px] font-mono text-[#52687D]">
                        {item.time}
                      </span>
                    </div>
                  );
                })}
              </div>

              <div className="text-xs text-[#52687D] flex items-center justify-between">
                <span>Puncak Partisipasi: <strong>11:00 WIB (850 suara)</strong></span>
                <span className="font-mono text-[11px]">Total: 3.250 suara</span>
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-[#F1F8FD] border border-[#D9E8F4] text-xs text-[#52687D]">
              <strong className="text-[#0B3A66]">Aturan Publikasi:</strong> Hasil perolehan kandidat baru akan dipublikasikan secara resmi setelah sidang pleno penghitungan suara KPUM pada 07 November 2026, 17:00 WIB.
            </div>
          </div>

          {/* Right: Participation per Program Studi */}
          <div className="lg:col-span-7 bg-white rounded-2xl border border-[#D9E8F4] p-6 shadow-xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-[#0B3A66]">
                  Partisipasi per Program Studi
                </h3>
                <p className="text-xs text-[#52687D]">
                  Tingkat keikutsertaan mahasiswa berdasarkan jurusan dan prodi.
                </p>
              </div>

              {/* Search Box */}
              <div className="relative w-full sm:w-56">
                <Search className="w-3.5 h-3.5 text-[#52687D] absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={prodiSearch}
                  onChange={(e) => setProdiSearch(e.target.value)}
                  placeholder="Cari prodi..."
                  className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-[#D9E8F4] focus:outline-hidden focus:border-[#0B73BD]"
                />
              </div>
            </div>

            {/* List with Progress Bars */}
            <div className="space-y-3.5 max-h-96 overflow-y-auto pr-1">
              {filteredProdis.map((item, idx) => (
                <div key={idx} className="space-y-1.5 p-2 rounded-lg hover:bg-[#F1F8FD] transition-colors">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-[#0B3A66] truncate max-w-[280px]">
                      {item.prodi}
                    </span>
                    <span className="font-mono font-bold text-[#0B73BD] shrink-0">
                      {item.percentage}% ({item.voted}/{item.total})
                    </span>
                  </div>

                  <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
                    <motion.div
                      className="h-full bg-[#00903C] rounded-full"
                      initial={{ width: 0 }}
                      whileInView={{ width: `${item.percentage}%` }}
                      viewport={{ once: true }}
                      transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1] }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Official Schedules & Guidelines */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5 sm:gap-8">
          {/* Jadwal Pemira */}
          <div className="bg-white rounded-2xl border border-[#D9E8F4] p-6 shadow-xs space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#0B3A66]">
                Jadwal & Agenda Resmi Pemira
              </h3>
              <Calendar className="w-4 h-4 text-[#0B73BD]" />
            </div>

            <div className="space-y-3">
              {schedules.map((sch) => (
                <div
                  key={sch.id}
                  className="p-3.5 rounded-xl border border-[#D9E8F4] bg-[#F1F8FD] space-y-1 text-xs"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-[#0B3A66]">{sch.phaseName}</span>
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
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
                  <div className="text-[11px] text-[#52687D] font-mono">
                    {sch.startDate} ({sch.startTime}) — {sch.endDate} ({sch.endTime})
                  </div>
                  <p className="text-slate-600 text-[11px] leading-relaxed pt-1">
                    {sch.description}
                  </p>
                </div>
              ))}
            </div>
          </div>

          {/* Pengumuman Terkini & Bantuan */}
          <div className="bg-white rounded-2xl border border-[#D9E8F4] p-6 shadow-xs space-y-4 flex flex-col justify-between">
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-[#0B3A66]">
                  Maklumat & Pengumuman Panitia
                </h3>
                <FileText className="w-4 h-4 text-[#00903C]" />
              </div>

              <div className="space-y-3">
                {announcements.slice(0, 3).map((ann) => (
                  <div
                    key={ann.id}
                    onClick={() => setSelectedAnnouncement(ann)}
                    className="p-3.5 rounded-xl border border-[#D9E8F4] hover:border-[#0B73BD]/40 cursor-pointer transition-colors space-y-1 text-xs"
                  >
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-bold text-[#00903C]">{ann.category}</span>
                      <span className="text-[#52687D]">{ann.publishDate}</span>
                    </div>
                    <div className="font-semibold text-[#0B3A66] leading-snug">
                      {ann.title}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="pt-4 border-t border-[#D9E8F4] space-y-2">
              <div className="p-3 rounded-xl bg-sky-50 border border-sky-100 text-xs text-[#0B73BD] flex items-center justify-between">
                <span>Butuh panduan lengkap atau koreksi DPT?</span>
                <button
                  onClick={onNavigateHelp}
                  className="font-bold underline text-[#0B3A66] hover:text-[#0B73BD]"
                >
                  Buka Portal Bantuan
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Announcement Modal if selected */}
      {selectedAnnouncement && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 overflow-y-auto bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="animate-pop bg-white rounded-2xl max-w-lg w-full p-6 space-y-4 shadow-xl border border-[#D9E8F4]">
            <div className="flex items-center justify-between border-b border-[#D9E8F4] pb-2 text-xs">
              <span className="font-bold text-[#00903C]">{selectedAnnouncement.category}</span>
              <button
                onClick={() => setSelectedAnnouncement(null)}
                className="text-[#52687D] hover:text-[#0C2238] font-semibold"
              >
                Tutup
              </button>
            </div>
            <h3 className="text-base font-bold text-[#0B3A66]">{selectedAnnouncement.title}</h3>
            <p className="text-xs text-slate-600 whitespace-pre-line leading-relaxed">
              {selectedAnnouncement.content}
            </p>
            <div className="text-right pt-2">
              <button
                onClick={() => setSelectedAnnouncement(null)}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#0B3A66] rounded-lg"
              >
                Mengerti
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
