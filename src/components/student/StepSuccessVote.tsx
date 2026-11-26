import React, { useState } from 'react';
import { motion } from 'motion/react';
import { Copy, Check, Lock, BarChart3, LogOut } from 'lucide-react';
import { Confetti } from '../common/ui';

interface StepSuccessVoteProps {
  receiptCode: string;
  timestamp: string;
  onLogout: () => void;
  onNavigatePublicDashboard: () => void;
}

export const AnimatedCheck: React.FC = () => (
  <motion.div
    initial={{ scale: 0.4, opacity: 0 }}
    animate={{ scale: 1, opacity: 1 }}
    transition={{ type: 'spring', damping: 14, stiffness: 200 }}
    className="relative w-20 h-20 mx-auto"
  >
    <motion.span
      className="absolute inset-0 rounded-full bg-emerald-400/30"
      initial={{ scale: 1, opacity: 0.7 }}
      animate={{ scale: 1.6, opacity: 0 }}
      transition={{ duration: 1.4, repeat: 1, ease: 'easeOut' }}
    />
    <div className="relative w-20 h-20 rounded-full bg-linear-to-br from-emerald-400 to-emerald-600 shadow-lg shadow-emerald-500/30 flex items-center justify-center">
      <svg viewBox="0 0 24 24" className="w-10 h-10" fill="none" stroke="white" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
        <motion.path d="M5 12.5l4.5 4.5L19 7.5" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ delay: 0.25, duration: 0.5, ease: 'easeOut' }} />
      </svg>
    </div>
  </motion.div>
);

export const StepSuccessVote: React.FC<StepSuccessVoteProps> = ({
  receiptCode,
  timestamp,
  onLogout,
  onNavigatePublicDashboard,
}) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    navigator.clipboard?.writeText(receiptCode);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="card relative overflow-hidden p-6 sm:p-9 text-center space-y-7 shadow-xl shadow-navy/5">
      <div aria-hidden className="logo-accent absolute inset-x-0 top-0 h-1" />
      <Confetti />
      <div className="space-y-4">
        <AnimatedCheck />
        <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.35 }} className="space-y-1.5">
          <h1 className="text-2xl sm:text-3xl font-extrabold text-navy">Suara berhasil dikirim</h1>
          <p className="text-sm text-muted max-w-sm mx-auto leading-relaxed">
            Terima kasih telah menggunakan hak pilih Anda di Pemira Polmed 2026.
          </p>
        </motion.div>
      </div>

      <motion.div initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.5 }} className="rounded-2xl bg-surface border border-line p-4 text-left space-y-3">
        <div className="flex items-center justify-between text-[11px] text-muted">
          <span className="font-bold uppercase tracking-wider text-navy">Tanda terima</span>
          <span className="font-mono">{timestamp}</span>
        </div>
        <div className="flex items-center justify-between gap-3 rounded-xl bg-white border border-line p-3.5">
          <div className="min-w-0">
            <div className="text-[10px] uppercase font-bold text-muted">Kode</div>
            <div className="text-lg font-mono font-bold text-navy tracking-wider truncate">{receiptCode}</div>
          </div>
          <button onClick={handleCopy} className="shrink-0 inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface hover:bg-white px-3 py-2 text-xs font-semibold text-navy transition-colors cursor-pointer">
            {copied ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4 text-muted" />}
            {copied ? 'Tersalin' : 'Salin'}
          </button>
        </div>
        <p className="flex items-start gap-2 text-[11px] text-slate-600 leading-relaxed">
          <Lock className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
          Kode ini hanya bukti proses selesai dan bukan bukti pilihan Anda, demi menjaga kerahasiaan suara.
        </p>
      </motion.div>

      <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.65 }} className="flex flex-col gap-2.5">
        <button onClick={onNavigatePublicDashboard} className="btn-primary">
          <BarChart3 className="w-4 h-4" />
          Pantau partisipasi
        </button>
        <button onClick={onLogout} className="btn-ghost">
          <LogOut className="w-4 h-4 text-muted" />
          Keluar
        </button>
      </motion.div>
    </div>
  );
};
