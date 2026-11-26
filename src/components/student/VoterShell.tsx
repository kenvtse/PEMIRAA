import React from 'react';
import { motion } from 'motion/react';
import { LogOut } from 'lucide-react';
import { LogoMark } from '../common/ui';

const STEPS = ['Login', 'Pilih', 'Konfirmasi'];

interface VoterShellProps {
  /** 0-based index dari STEPS; gunakan STEPS.length untuk menandai selesai */
  stepIndex: number;
  studentName?: string;
  onLogout: () => void;
  wide?: boolean;
  children: React.ReactNode;
}

/** Kerangka ramping untuk semua layar pemilih setelah login. */
export const VoterShell: React.FC<VoterShellProps> = ({ stepIndex, studentName, onLogout, wide, children }) => {
  const done = stepIndex >= STEPS.length;
  const firstName = studentName?.split(' ')[0];

  return (
    <div className="min-h-dvh flex flex-col bg-surface">
      <header className="sticky top-0 z-30 bg-white/85 backdrop-blur-md border-b border-line pt-[env(safe-area-inset-top)] relative">
        <div aria-hidden className="logo-accent absolute inset-x-0 top-0 h-[3px]" />
        <div className="mx-auto max-w-5xl px-4 h-14 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <LogoMark size={36} />
            <div className="min-w-0 leading-tight">
              <div className="font-extrabold text-sm text-navy tracking-tight truncate">PEMIRA POLMED 2026</div>
              <div className="text-[10px] text-muted truncate">Politeknik Negeri Medan</div>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {firstName && (
              <span className="hidden sm:block text-xs text-muted">
                Halo, <strong className="text-ink">{firstName}</strong>
              </span>
            )}
            <button
              onClick={onLogout}
              className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-white px-3 py-2 text-xs font-semibold text-rose-600 hover:bg-rose-50 hover:border-rose-200 transition-colors cursor-pointer"
              aria-label="Keluar"
            >
              <LogOut className="w-3.5 h-3.5" />
              Keluar
            </button>
          </div>
        </div>

        {!done && (
          <div className="mx-auto max-w-5xl px-4 pb-3">
            <div className="flex gap-1.5" role="progressbar" aria-valuemin={1} aria-valuemax={STEPS.length} aria-valuenow={stepIndex + 1}>
              {STEPS.map((label, i) => (
                <div key={label} className="h-1.5 flex-1 rounded-full bg-line overflow-hidden">
                  <motion.div
                    className="h-full rounded-full bg-linear-to-r from-brand to-leaf"
                    initial={false}
                    animate={{ width: i <= stepIndex ? '100%' : '0%' }}
                    transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
                  />
                </div>
              ))}
            </div>
            <div className="mt-2 text-[11px] font-semibold text-muted">
              Langkah {stepIndex + 1} dari {STEPS.length} ·{' '}
              <span className="text-navy">{STEPS[stepIndex]}</span>
            </div>
          </div>
        )}
      </header>

      <main className={`flex-1 w-full mx-auto px-4 py-6 sm:py-10 ${wide ? 'max-w-5xl' : 'max-w-xl'}`}>{children}</main>
    </div>
  );
};
