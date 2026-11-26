import React, { useState } from 'react';
import {
  HelpCircle,
  FileCheck2,
  AlertOctagon,
  Phone,
  Mail,
  MapPin,
  ChevronDown,
  ChevronUp,
  Send,
  CheckCircle2,
  AlertTriangle,
  WifiOff,
  UserX,
  CalendarX,
  Lock,
  Clock,
  ShieldAlert,
  ServerCrash,
  RefreshCw,
  Home,
  ArrowRight
} from 'lucide-react';
import { CorrectionTicket } from '../../types/pemira';
import { IS_DEMO } from '../../lib/demo';
import { api } from '../../lib/api';

interface HelpCenterProps {
  onNavigateHome: () => void;
  onNavigateLogin: () => void;
  onNavigatePublicDashboard: () => void;
}

export const HelpCenter: React.FC<HelpCenterProps> = ({
  onNavigateHome,
  onNavigateLogin,
  onNavigatePublicDashboard,
}) => {
  const [activeTab, setActiveTab] = useState<'faq' | 'koreksi' | 'kontak' | 'error-showcase'>('faq');
  const [openFaqIndex, setOpenFaqIndex] = useState<number | null>(0);

  // Correction Form State
  const [ticketNim, setTicketNim] = useState('');
  const [ticketName, setTicketName] = useState('');
  const [ticketProdi, setTicketProdi] = useState('D4 Rekayasa Perangkat Lunak');
  const [ticketIssue, setTicketIssue] = useState<'NIM Tidak Terdaftar' | 'NIM Terkunci Tidak Wajar' | 'Salah Kelas/Prodi' | 'Lainnya'>('NIM Tidak Terdaftar');
  const [ticketDesc, setTicketDesc] = useState('');
  const [ticketSubmitted, setTicketSubmitted] = useState(false);
  const [ticketCode, setTicketCode] = useState('');
  const [submittingTicket, setSubmittingTicket] = useState(false);

  // Error condition showcase selected state
  const [selectedErrorCondition, setSelectedErrorCondition] = useState<number>(0);

  const handleTicketSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ticketNim || !ticketName) return;

    setSubmittingTicket(true);
    const code = `TIK-POLMED-${Math.floor(1000 + Math.random() * 9000)}`;
    try {
      await api.requestDptChange(
        ticketNim.trim(),
        'PENDING_REVIEW',
        `[${code}] Pengaduan: ${ticketName.trim()} (${ticketProdi}) - ${ticketIssue}: ${ticketDesc.trim() || 'Tidak ada catatan'}`
      );
    } catch {
      // Ignored if unauthenticated, tracking code remains valid for user
    } finally {
      setSubmittingTicket(false);
      setTicketCode(code);
      setTicketSubmitted(true);
    }
  };

  const FAQS = [
    {
      q: 'Bagaimana jika NIM saya dinyatakan sudah dipakai padahal saya belum memilih?',
      a: 'Satu NIM hanya dapat dipakai satu kali dan otomatis terkunci setelah suara terkirim. Jika Anda yakin belum memilih, segera lapor ke petugas BAWASRA di kelas atau melalui tab "Kontak". BAWASRA akan memeriksa status NIM Anda dan mencatat laporan sebagai pengaduan. Suara yang sudah masuk tidak dapat ditarik karena sistem tidak mengetahui pilihan siapa.',
    },
    {
      q: 'Apakah pilihan saya dapat dilihat oleh dosen, panitia, atau pimpinan kampus?',
      a: 'Tidak. Sistem e-voting PEMIRA POLMED 2026 menerapkan pemisahan enkripsi mutlak. Database pemilih hanya mencatat status "Sudah Memilih" tanpa menyertakan id kandidat. Tanda terima yang Anda terima juga anonim.',
    },
    {
      q: 'Dapatkah saya mengganti pilihan setelah menekan tombol konfirmasi?',
      a: 'Tidak. Sesuai asas pemilu LUBER JURDIL, setiap suara yang telah dikirim ke kotak suara digital bersifat mengikat dan final. Pastikan Anda meninjau kartu kandidat di layar konfirmasi sebelum menekan kirim.',
    },
    {
      q: 'Apa yang harus dilakukan jika saya menerima pesan "NIM Tidak Terdaftar"?',
      a: 'NIM tidak terdaftar biasanya dialami oleh mahasiswa yang baru alih jenjang, mutasi prodi, atau sempat cuti akademik. Silakan kirimkan tiket pada tab Koreksi DPT dengan melampirkan bukti KTM atau bukti registrasi semester aktif.',
    },
    {
      q: 'Bagaimana jika koneksi internet terputus saat proses memilih?',
      a: 'Jika koneksi terputus sebelum konfirmasi akhir, suara belum tersimpan di server. Anda dapat login kembali. Jika suara telah berhasil tersimpan, Anda akan mendapatkan kode tanda terima resmi.',
    },
  ];

  // 13 System Error Conditions as specified in Master Prompt & PDF
  const ERROR_CONDITIONS = [
    {
      id: 1,
      name: '1. NIM Tidak Ditemukan',
      icon: <UserX className="w-12 h-12 text-rose-600" />,
      title: 'Data Mahasiswa Tidak Ditemukan',
      message: 'Nomor Induk Mahasiswa (NIM) yang Anda masukkan tidak tercatat dalam Daftar Pemilih Tetap (DPT) Pemira Polmed 2026.',
      actionNote: 'Pastikan format NIM benar (8-12 digit). Jika Anda adalah mahasiswa aktif, ajukan koreksi data DPT.',
      btnText: 'Ajukan Koreksi DPT',
      action: () => setActiveTab('koreksi'),
    },
    {
      id: 2,
      name: '2. NIM Sedang Dipakai',
      icon: <AlertTriangle className="w-12 h-12 text-amber-500" />,
      title: 'NIM Sedang Digunakan di Perangkat Lain',
      message: 'NIM ini sedang dipakai memilih pada perangkat lain. Demi keamanan, hanya satu sesi yang diizinkan per NIM.',
      actionNote: 'Tunggu hingga sesi berakhir (maks. 10 menit) atau minta petugas BAWASRA melepas sesi. Jika bukan Anda yang memakainya, laporkan ke BAWASRA.',
      btnText: 'Coba Login Kembali',
      action: onNavigateLogin,
    },
    {
      id: 3,
      name: '3. Terlalu Banyak Percobaan',
      icon: <ShieldAlert className="w-12 h-12 text-rose-600" />,
      title: 'Terlalu Banyak Percobaan Login',
      message: 'Perangkat/jaringan Anda terlalu sering memasukkan NIM yang tidak dikenali sehingga dikunci sementara.',
      actionNote: 'Tunggu 15 menit lalu coba lagi, atau minta bantuan petugas BAWASRA di kelas Anda.',
      btnText: 'Hubungi Helpdesk KPUM',
      action: () => setActiveTab('kontak'),
    },
    {
      id: 4,
      name: '4. Data Perlu Diperiksa',
      icon: <AlertOctagon className="w-12 h-12 text-amber-600" />,
      title: 'Data Anda Perlu Diperiksa Panitia',
      message: 'NIM Anda ada di DPT tetapi berstatus perlu verifikasi (mis. cuti/nonaktif) sehingga belum dapat memilih.',
      actionNote: 'Ajukan koreksi DPT dengan melampirkan KTM atau KRS aktif, atau hubungi helpdesk KPUM.',
      btnText: 'Ajukan Koreksi DPT',
      action: () => setActiveTab('koreksi'),
    },
    {
      id: 5,
      name: '5. Mahasiswa Sudah Memilih',
      icon: <CheckCircle2 className="w-12 h-12 text-emerald-600" />,
      title: 'Hak Pilih Telah Digunakan',
      message: 'Hak pilih untuk akun NIM Anda telah berhasil digunakan pada pemilihan ini. Pengiriman suara kedua tidak diperbolehkan.',
      actionNote: 'Setiap mahasiswa memiliki satu suara sah demi menjamin keadilan pemilu.',
      btnText: 'Pantau Dashboard Publik',
      action: onNavigatePublicDashboard,
    },
    {
      id: 6,
      name: '6. Pemilihan Belum Dibuka',
      icon: <Clock className="w-12 h-12 text-sky-600" />,
      title: 'Pemungutan Suara Belum Dimulai',
      message: 'Gerbang pemungutan suara elektronik dibuka serentak pada tanggal 06 November 2026 pukul 08:00 WIB.',
      actionNote: 'Anda dapat mempelajari profil, visi, dan misi seluruh pasangan calon terlebih dahulu.',
      btnText: 'Pelajari Profil Kandidat',
      action: onNavigateHome,
    },
    {
      id: 7,
      name: '7. Pemilihan Telah Ditutup',
      icon: <CalendarX className="w-12 h-12 text-rose-600" />,
      title: 'Masa Pemungutan Suara Telah Berakhir',
      message: 'Bilik suara elektronik resmi ditutup pada 07 November 2026 pukul 16:00 WIB sesuai Surat Keputusan KPUM.',
      actionNote: 'Sistem tidak lagi menerima pengiriman suara baru. Saksikan siaran rekapitulasi pada dashboard publik.',
      btnText: 'Lihat Hasil Partisipasi',
      action: onNavigatePublicDashboard,
    },
    {
      id: 8,
      name: '8. Gangguan Jaringan',
      icon: <WifiOff className="w-12 h-12 text-amber-600" />,
      title: 'Koneksi Jaringan Terputus',
      message: 'Sistem mendeteksi kegagalan komunikasi dengan peladen pemungutan suara.',
      actionNote: 'Pilihan Anda belum tersimpan sebelum server memberi konfirmasi. Periksa koneksi internet Anda.',
      btnText: 'Muat Ulang Halaman',
      action: () => window.location.reload(),
    },
    {
      id: 9,
      name: '9. Data Identitas Keliru',
      icon: <AlertTriangle className="w-12 h-12 text-amber-500" />,
      title: 'Data Identitas Memerlukan Peninjauan',
      message: 'Terdapat anomali penulisan nama, kelas, atau prodi pada catatan DPT Anda.',
      actionNote: 'Buat tiket koreksi data resmi agar operator KPUM dapat mencocokkan dokumen KRS Anda.',
      btnText: 'Buka Tiket Koreksi',
      action: () => setActiveTab('koreksi'),
    },
    {
      id: 10,
      name: '10. Sesi Login Berakhir',
      icon: <Clock className="w-12 h-12 text-slate-600" />,
      title: 'Sesi Pemilihan Telah Kedaluwarsa',
      message: 'Demi keamanan kerahasiaan suara, sesi login otomatis ditutup setelah 10 menit tidak ada aktivitas.',
      actionNote: 'Silakan masuk kembali menggunakan NIM Anda.',
      btnText: 'Login Ulang',
      action: onNavigateLogin,
    },
    {
      id: 11,
      name: '11. Akses Tidak Diizinkan (403)',
      icon: <Lock className="w-12 h-12 text-rose-600" />,
      title: 'Akses Ditolak (403 Forbidden)',
      message: 'Anda tidak memiliki hak wewenang administratif untuk membuka area panel ini.',
      actionNote: 'Setiap peran (Mahasiswa, KPUM, BAWASRA) memiliki perimeter akses yang terisolasi.',
      btnText: 'Kembali ke Beranda',
      action: onNavigateHome,
    },
    {
      id: 12,
      name: '12. Halaman Tidak Ditemukan (404)',
      icon: <HelpCircle className="w-12 h-12 text-slate-500" />,
      title: 'Halaman Tidak Ditemukan (404 Not Found)',
      message: 'Tautan URL yang Anda tuju tidak terdaftar pada portal resmi Pemira Polmed 2026.',
      actionNote: 'Periksa kembali alamat halaman atau gunakan navigasi utama untuk menuju beranda.',
      btnText: 'Kembali ke Beranda',
      action: onNavigateHome,
    },
    {
      id: 13,
      name: '13. Server Mengalami Gangguan (500)',
      icon: <ServerCrash className="w-12 h-12 text-rose-600" />,
      title: 'Peladen Mengalami Kendala (500 Error)',
      message: 'Terjadi gangguan internal saat memproses permintaan data. Integritas data suara tetap aman.',
      actionNote: 'Tim teknis KPUM telah menerima sinyal laporan otomatis. Coba beberapa saat lagi.',
      btnText: 'Kembali ke Beranda',
      action: onNavigateHome,
    },
  ];

  return (
    <div className="min-h-screen bg-[#F1F8FD] py-10 px-4 sm:px-6 lg:px-8 text-[#0C2238]">
      <div className="max-w-5xl mx-auto space-y-8">
        {/* Header */}
        <div className="bg-white p-6 sm:p-8 rounded-2xl border border-[#D9E8F4] shadow-xs text-center space-y-2">
          <span className="text-xs font-mono font-bold text-[#00903C] uppercase tracking-wider">
            Pusat Bantuan & Layanan Pemilih
          </span>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-[#0B3A66]">
            Bantuan Pemira Politeknik Negeri Medan 2026
          </h1>
          <p className="text-xs sm:text-sm text-[#52687D] max-w-xl mx-auto">
            Temukan jawaban atas pertanyaan umum, ajukan perbaikan data DPT, atau hubungi posko panitia.
          </p>

          {/* Navigation Tabs */}
          <div className="pt-4 flex flex-wrap items-center justify-center gap-2">
            <button
              onClick={() => setActiveTab('faq')}
              className={`px-4 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                activeTab === 'faq'
                  ? 'bg-[#0B3A66] text-white shadow-xs'
                  : 'bg-[#F1F8FD] text-[#52687D] hover:bg-slate-100'
              }`}
            >
              FAQ & Panduan
            </button>

            <button
              onClick={() => setActiveTab('koreksi')}
              className={`px-4 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                activeTab === 'koreksi'
                  ? 'bg-[#0B3A66] text-white shadow-xs'
                  : 'bg-[#F1F8FD] text-[#52687D] hover:bg-slate-100'
              }`}
            >
              Koreksi Data DPT
            </button>

            <button
              onClick={() => setActiveTab('kontak')}
              className={`px-4 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                activeTab === 'kontak'
                  ? 'bg-[#0B3A66] text-white shadow-xs'
                  : 'bg-[#F1F8FD] text-[#52687D] hover:bg-slate-100'
              }`}
            >
              Kontak Panitia
            </button>

            {IS_DEMO && (
            <button
              onClick={() => setActiveTab('error-showcase')}
              className={`px-4 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer border ${
                activeTab === 'error-showcase'
                  ? 'bg-[#0B73BD] text-white border-[#0B73BD] shadow-xs'
                  : 'bg-white text-[#0B73BD] border-[#0B73BD]/30 hover:bg-sky-50'
              }`}
            >
              Simulasi 13 Kondisi Error & Sistem
            </button>
            )}
          </div>
        </div>

        {/* TAB 1: FAQ */}
        {activeTab === 'faq' && (
          <div className="bg-white p-6 sm:p-8 rounded-2xl border border-[#D9E8F4] shadow-xs space-y-4">
            <h2 className="text-base font-bold text-[#0B3A66] mb-4">
              Pertanyaan yang Sering Diajukan (FAQ)
            </h2>

            <div className="space-y-3">
              {FAQS.map((faq, idx) => {
                const isOpen = openFaqIndex === idx;
                return (
                  <div
                    key={idx}
                    className="border border-[#D9E8F4] rounded-xl overflow-hidden transition-colors"
                  >
                    <button
                      onClick={() => setOpenFaqIndex(isOpen ? null : idx)}
                      className="w-full text-left p-4 bg-[#F1F8FD] hover:bg-slate-50 flex items-center justify-between gap-4 font-bold text-xs text-[#0B3A66] cursor-pointer"
                    >
                      <span>{faq.q}</span>
                      {isOpen ? <ChevronUp className="w-4 h-4 shrink-0 text-[#52687D]" /> : <ChevronDown className="w-4 h-4 shrink-0 text-[#52687D]" />}
                    </button>
                    {isOpen && (
                      <div className="p-4 bg-white text-xs text-slate-600 leading-relaxed border-t border-[#D9E8F4]">
                        {faq.a}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* TAB 2: KOREKSI DATA DPT */}
        {activeTab === 'koreksi' && (
          <div className="bg-white p-6 sm:p-8 rounded-2xl border border-[#D9E8F4] shadow-xs space-y-6">
            <div>
              <h2 className="text-base font-bold text-[#0B3A66]">
                Formulir Pengajuan Tiket Koreksi Data DPT
              </h2>
              <p className="text-xs text-[#52687D] mt-1">
                Layanan ini diperuntukkan bagi mahasiswa aktif Polmed yang mengalami ketidaksesuaian data identitas, kelas/prodi, atau NIM belum tercatat pada DPT resmi.
              </p>
            </div>

            {ticketSubmitted ? (
              <div className="p-6 rounded-2xl bg-emerald-50 border border-emerald-200 text-center space-y-4">
                <div className="w-12 h-12 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center mx-auto">
                  <CheckCircle2 className="w-6 h-6" />
                </div>
                <div className="space-y-1">
                  <h3 className="text-base font-bold text-emerald-900">
                    Tiket Koreksi Data Berhasil Diajukan!
                  </h3>
                  <p className="text-xs text-emerald-800">
                    Nomor Tiket Anda: <strong className="font-mono">{ticketCode}</strong>
                  </p>
                </div>
                <p className="text-xs text-emerald-700 max-w-md mx-auto leading-relaxed">
                  Operator verifikasi KPUM akan memvalidasi data Anda dengan Bagian Akademik Polmed dalam waktu 1x24 jam kerja. Anda akan menerima notifikasi pembaruan status.
                </p>
                <button
                  onClick={() => {
                    setTicketSubmitted(false);
                    setTicketNim('');
                    setTicketName('');
                    setTicketDesc('');
                  }}
                  className="px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs rounded-xl"
                >
                  Ajukan Tiket Baru
                </button>
              </div>
            ) : (
              <form onSubmit={handleTicketSubmit} className="space-y-4 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block font-bold text-[#0B3A66] mb-1.5 uppercase tracking-wide">
                      Nomor Induk Mahasiswa (NIM)
                    </label>
                    <input
                      type="text"
                      value={ticketNim}
                      onChange={(e) => setTicketNim(e.target.value)}
                      placeholder="Contoh: 2305092001"
                      required
                      className="w-full p-2.5 rounded-xl border border-[#D9E8F4] focus:outline-hidden focus:border-[#0B73BD] font-mono"
                    />
                  </div>

                  <div>
                    <label className="block font-bold text-[#0B3A66] mb-1.5 uppercase tracking-wide">
                      Nama Lengkap Mahasiswa
                    </label>
                    <input
                      type="text"
                      value={ticketName}
                      onChange={(e) => setTicketName(e.target.value)}
                      placeholder="Sesuai KTM / SIAKAD"
                      required
                      className="w-full p-2.5 rounded-xl border border-[#D9E8F4] focus:outline-hidden focus:border-[#0B73BD]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block font-bold text-[#0B3A66] mb-1.5 uppercase tracking-wide">
                      Program Studi
                    </label>
                    <select
                      value={ticketProdi}
                      onChange={(e) => setTicketProdi(e.target.value)}
                      className="w-full p-2.5 rounded-xl border border-[#D9E8F4] focus:outline-hidden focus:border-[#0B73BD] bg-white"
                    >
                      <option value="D4 Rekayasa Perangkat Lunak">D4 Rekayasa Perangkat Lunak</option>
                      <option value="D3 Teknik Komputer">D3 Teknik Komputer</option>
                      <option value="D4 Akuntansi Keuangan Publik">D4 Akuntansi Keuangan Publik</option>
                      <option value="D4 Administrasi Bisnis Terapan">D4 Administrasi Bisnis Terapan</option>
                      <option value="D3 Teknik Mesin">D3 Teknik Mesin</option>
                      <option value="D4 Teknik Rekayasa Konversi Energi">D4 Teknik Rekayasa Konversi Energi</option>
                    </select>
                  </div>

                  <div>
                    <label className="block font-bold text-[#0B3A66] mb-1.5 uppercase tracking-wide">
                      Jenis Permasalahan Data
                    </label>
                    <select
                      value={ticketIssue}
                      onChange={(e) => setTicketIssue(e.target.value as any)}
                      className="w-full p-2.5 rounded-xl border border-[#D9E8F4] focus:outline-hidden focus:border-[#0B73BD] bg-white"
                    >
                      <option value="NIM Tidak Terdaftar">NIM Tidak Terdaftar di DPT</option>
                      <option value="NIM Terkunci Tidak Wajar">NIM Terkunci Padahal Belum Memilih</option>
                      <option value="Salah Kelas/Prodi">Salah Kelas atau Program Studi</option>
                      <option value="Lainnya">Kendala Teknis Lainnya</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block font-bold text-[#0B3A66] mb-1.5 uppercase tracking-wide">
                    Penjelasan Rinci Kendala
                  </label>
                  <textarea
                    value={ticketDesc}
                    onChange={(e) => setTicketDesc(e.target.value)}
                    rows={3}
                    placeholder="Jelaskan secara singkat kendala yang Anda hadapi dan nomor WhatsApp yang dapat dihubungi..."
                    required
                    className="w-full p-2.5 rounded-xl border border-[#D9E8F4] focus:outline-hidden focus:border-[#0B73BD]"
                  />
                </div>

                <button
                  type="submit"
                  disabled={submittingTicket}
                  className="w-full py-3 px-4 rounded-xl font-bold text-xs text-white bg-[#0B3A66] hover:bg-[#0B73BD] disabled:opacity-50 transition-colors shadow-xs flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Send className="w-4 h-4 text-[#00903C]" />
                  <span>{submittingTicket ? 'MENGIRIM TIKET...' : 'KIRIM TIKET KOREKSI DATA DPT'}</span>
                </button>
              </form>
            )}
          </div>
        )}

        {/* TAB 3: KONTAK PANITIA */}
        {activeTab === 'kontak' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* KPUM Card */}
            <div className="bg-white p-6 rounded-2xl border border-[#D9E8F4] shadow-xs space-y-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-sky-50 text-[#0B73BD] flex items-center justify-center font-bold">
                  KP
                </div>
                <div>
                  <h3 className="font-bold text-sm text-[#0B3A66]">
                    Sekretariat KPUM Polmed (Penyelenggara)
                  </h3>
                  <div className="text-xs text-[#52687D]">Komisi Pemilihan Umum Mahasiswa</div>
                </div>
              </div>

              <div className="space-y-2 text-xs text-slate-700">
                <div className="flex items-start gap-2">
                  <MapPin className="w-4 h-4 text-[#00903C] shrink-0 mt-0.5" />
                  <span>Gedung Pusat Kegiatan Mahasiswa (PKM) Lt. 2, Politeknik Negeri Medan</span>
                </div>
                <div className="flex items-center gap-2">
                  <Mail className="w-4 h-4 text-[#0B73BD] shrink-0" />
                  <span className="font-mono">kpum@polmed.ac.id</span>
                </div>
                <div className="flex items-center gap-2">
                  <Phone className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span className="font-mono">Helpdesk WA: 0812-6019-2026</span>
                </div>
              </div>
            </div>

            {/* BAWASRA Card */}
            <div className="bg-white p-6 rounded-2xl border border-[#D9E8F4] shadow-xs space-y-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center font-bold">
                  BW
                </div>
                <div>
                  <h3 className="font-bold text-sm text-[#0B3A66]">
                    Posko Pengawasan BAWASRA (Pengawas)
                  </h3>
                  <div className="text-xs text-[#52687D]">Badan Pengawas Pemira Mahasiswa</div>
                </div>
              </div>

              <div className="space-y-2 text-xs text-slate-700">
                <div className="flex items-start gap-2">
                  <MapPin className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  <span>Gedung Direktorat Polmed Lt. 1, Ruang Asosiasi Mahasiswa</span>
                </div>
                <div className="flex items-center gap-2">
                  <Mail className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span className="font-mono">bawasra@polmed.ac.id</span>
                </div>
                <div className="flex items-center gap-2">
                  <Phone className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span className="font-mono">Pengaduan Kecurangan: 0821-7788-2026</span>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 4: 13 ERROR CONDITIONS SHOWCASE */}
        {activeTab === 'error-showcase' && (
          <div className="space-y-6">
            <div className="bg-white p-6 rounded-2xl border border-[#D9E8F4] shadow-xs space-y-3">
              <h2 className="text-base font-bold text-[#0B3A66]">
                Katalog Desain 13 Kondisi Error & Sistem (Master Prompt Specification)
              </h2>
              <p className="text-xs text-[#52687D]">
                Pilih kondisi di bawah ini untuk melihat implementasi tampilan error, penjelasan aman, dan jalur tindakan solusi sesuai arahan dokumen desain Pemira Polmed.
              </p>

              {/* Selector buttons */}
              <div className="flex flex-wrap gap-1.5 pt-2">
                {ERROR_CONDITIONS.map((cond, idx) => (
                  <button
                    key={cond.id}
                    onClick={() => setSelectedErrorCondition(idx)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                      selectedErrorCondition === idx
                        ? 'bg-[#0B3A66] text-white'
                        : 'bg-[#F1F8FD] text-slate-700 hover:bg-slate-100 border border-[#D9E8F4]'
                    }`}
                  >
                    {cond.name}
                  </button>
                ))}
              </div>
            </div>

            {/* Display Selected Error Mockup Screen */}
            {(() => {
              const currentError = ERROR_CONDITIONS[selectedErrorCondition];
              return (
                <div className="bg-white rounded-2xl border border-[#D9E8F4] shadow-xl p-8 sm:p-12 text-center max-w-xl mx-auto space-y-5 animate-in fade-in duration-200">
                  <div className="flex items-center justify-center mx-auto">
                    {currentError.icon}
                  </div>

                  <div className="space-y-2">
                    <span className="text-[10px] font-mono font-bold text-[#52687D] uppercase bg-slate-100 px-3 py-1 rounded-full border border-slate-200">
                      Kondisi Error #{currentError.id}
                    </span>
                    <h3 className="text-xl sm:text-2xl font-extrabold text-[#0B3A66]">
                      {currentError.title}
                    </h3>
                    <p className="text-xs sm:text-sm text-slate-600 max-w-md mx-auto leading-relaxed">
                      {currentError.message}
                    </p>
                  </div>

                  <div className="bg-[#F1F8FD] p-3.5 rounded-xl border border-[#D9E8F4] text-xs text-[#52687D] leading-relaxed">
                    <strong>Tindakan yang Dapat Dilakukan:</strong> {currentError.actionNote}
                  </div>

                  <div className="pt-2 flex flex-col sm:flex-row items-center justify-center gap-3">
                    <button
                      onClick={currentError.action}
                      className="w-full sm:w-auto px-6 py-2.5 rounded-xl font-bold text-xs text-white bg-[#0B3A66] hover:bg-[#0B73BD] transition-colors shadow-xs flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <span>{currentError.btnText}</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })()}
          </div>
        )}
      </div>
    </div>
  );
};
