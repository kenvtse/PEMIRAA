import React from 'react';
import { motion } from 'motion/react';
import { BarChart3, LogOut, Lock } from 'lucide-react';
import { StudentVoter } from '../../types/pemira';
import { AnimatedCheck } from './StepSuccessVote';

interface VotedStatusViewProps {
  student: StudentVoter;
  onLogout: () => void;
  onNavigatePublicDashboard: () => void;
}

export const VotedStatusView: React.FC<VotedStatusViewProps> = ({ student, onLogout, onNavigatePublicDashboard }) => {
  // Bila NIM sudah terkunci sebelum login, server sengaja tidak mengembalikan nama (mencegah orang lain
  // mengintip identitas lewat NIM). Baris yang kosong tidak ditampilkan.
  const rows = ([
    ['Nama', student.fullName],
    ['Program studi', student.prodi],
    ['Waktu memilih', student.votedAt ?? '', true],
  ] as [string, string, boolean?][]).filter(([, v]) => v);

  return (
    <div className="card p-6 sm:p-9 text-center space-y-7 shadow-xl shadow-navy/5">
      <div className="space-y-4">
        <AnimatedCheck />
        <div className="space-y-1.5">
          <h1 className="text-2xl sm:text-3xl font-extrabold text-navy">Anda sudah memilih</h1>
          <p className="text-sm text-muted leading-relaxed">
            NIM <span className="font-mono font-semibold text-ink">{student.maskedNim}</span> telah menggunakan hak suaranya.
          </p>
        </div>
      </div>

      {rows.length > 0 && <motion.dl initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.3 }} className="rounded-2xl bg-surface border border-line p-4 text-left divide-y divide-line text-sm">
        {rows.map(([k, v, mono]) => (
          <div key={k} className="flex items-center justify-between gap-4 py-2.5 first:pt-0 last:pb-0">
            <dt className="text-muted shrink-0">{k}</dt>
            <dd className={`font-semibold text-ink text-right ${mono ? 'font-mono text-[13px]' : ''}`}>{v}</dd>
          </div>
        ))}
      </motion.dl>}

      <p className="flex items-start gap-2 text-left text-[11px] text-slate-600 leading-relaxed">
        <Lock className="w-3.5 h-3.5 text-leaf shrink-0 mt-0.5" />
        Suara hanya bisa dikirim satu kali. Demi kerahasiaan, sistem tidak menampilkan kembali kandidat yang Anda pilih.
      </p>

      <div className="flex flex-col gap-2.5">
        <button onClick={onNavigatePublicDashboard} className="btn-primary">
          <BarChart3 className="w-4 h-4" />
          Pantau partisipasi
        </button>
        <button onClick={onLogout} className="btn-ghost">
          <LogOut className="w-4 h-4 text-muted" />
          Keluar
        </button>
      </div>
    </div>
  );
};
