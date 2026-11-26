import React, { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowLeft, Send, AlertTriangle, ShieldCheck, Loader2 } from 'lucide-react';
import { Candidate } from '../../types/pemira';

interface StepVoteConfirmationProps {
  candidate: Candidate;
  /** Mengirim suara ke server. Lempar error (dengan pesan) bila gagal. */
  onConfirmVote: () => Promise<void>;
  onBackToCandidates: () => void;
}

export const StepVoteConfirmation: React.FC<StepVoteConfirmationProps> = ({
  candidate,
  onConfirmVote,
  onBackToCandidates,
}) => {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showFinalModal, setShowFinalModal] = useState(false);

  const [submitError, setSubmitError] = useState<string | null>(null);

  const handleFinalSubmit = async () => {
    if (isSubmitting) return;
    setIsSubmitting(true);
    setSubmitError(null);
    setShowFinalModal(false);
    try {
      await onConfirmVote();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Suara belum terkirim. Coba lagi.');
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      <button onClick={onBackToCandidates} disabled={isSubmitting} className="inline-flex items-center gap-1.5 text-sm font-semibold text-muted hover:text-navy transition-colors disabled:opacity-50 cursor-pointer">
        <ArrowLeft className="w-4 h-4" />
        Ubah pilihan
      </button>

      <div className="card p-5 sm:p-7 space-y-6 shadow-xl shadow-navy/5">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-navy">Periksa pilihan Anda</h1>
          <p className="text-sm text-muted mt-1">Pastikan sudah sesuai sebelum suara dikirim.</p>
        </div>

        <motion.div
          initial={{ opacity: 0, scale: 0.97 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
          className="rounded-2xl border-2 border-leaf/40 bg-linear-to-br from-leaf/5 to-brand/5 overflow-hidden"
        >
          <div className="aspect-16/9 sm:aspect-16/8 bg-surface">
            <img src={candidate.photoUrl} alt={`Paslon ${candidate.orderNumber}`} className="w-full h-full object-cover object-top" referrerPolicy="no-referrer" />
          </div>
          <div className="p-4 space-y-1">
            <span className="inline-block rounded-full bg-navy text-white text-xs font-bold px-3 py-1">Paslon No. {candidate.orderNumber}</span>
            <h2 className="text-lg font-extrabold text-navy leading-snug pt-1">{candidate.chairpersonName}</h2>
            <p className="text-sm font-semibold text-slate-700">&amp; {candidate.viceChairpersonName}</p>
            <p className="text-xs text-brand italic font-medium pt-1">“{candidate.tagline}”</p>
          </div>
        </motion.div>

        <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-sm text-amber-900">
          <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
          <p className="leading-relaxed text-[13px]">
            Setelah menekan <strong>Kirim Suara</strong>, pilihan dienkripsi dan <strong>tidak dapat diubah</strong>.
          </p>
        </div>

        {submitError && (
          <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-sm font-medium text-rose-800">
            {submitError}
          </div>
        )}

        <div className="flex flex-col gap-2.5">
          <button onClick={() => setShowFinalModal(true)} disabled={isSubmitting} className="btn-primary">
            {isSubmitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Mengirim suara…
              </>
            ) : (
              <>
                <Send className="w-4 h-4" />
                Kirim Suara
              </>
            )}
          </button>
          <button onClick={onBackToCandidates} disabled={isSubmitting} className="btn-ghost">Kembali &amp; ubah pilihan</button>
        </div>

        <p className="flex items-center justify-center gap-1.5 text-[11px] text-muted pt-1">
          <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
          Suara tersimpan anonim, terpisah dari NIM Anda.
        </p>
      </div>

      <AnimatePresence>
        {showFinalModal && (
          <motion.div
            role="dialog"
            aria-modal="true"
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-navy/60 backdrop-blur-sm p-0 sm:p-4"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setShowFinalModal(false)}
          >
            <motion.div
              onClick={(e) => e.stopPropagation()}
              className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-3xl p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] space-y-5 shadow-2xl"
              initial={{ y: 60, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 60, opacity: 0 }}
              transition={{ type: 'spring', damping: 28, stiffness: 320 }}
            >
              <div className="w-12 h-12 rounded-2xl bg-amber-100 text-amber-700 flex items-center justify-center mx-auto">
                <AlertTriangle className="w-6 h-6" />
              </div>
              <div className="text-center space-y-2">
                <h3 className="text-lg font-extrabold text-navy">Kirim suara sekarang?</h3>
                <p className="text-sm text-muted leading-relaxed">
                  Anda memilih <strong className="text-ink">Paslon No. {candidate.orderNumber}</strong> ({candidate.chairpersonName} &amp; {candidate.viceChairpersonName}). Tindakan ini final.
                </p>
              </div>
              <div className="flex flex-col gap-2.5">
                <button onClick={handleFinalSubmit} className="btn-primary">Ya, kirim suara</button>
                <button onClick={() => setShowFinalModal(false)} className="btn-ghost">Periksa lagi</button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
