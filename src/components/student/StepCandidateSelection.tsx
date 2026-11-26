import React, { useState } from 'react';
import { motion } from 'motion/react';
import { Eye, CheckCircle2, ChevronRight, ArrowLeft } from 'lucide-react';
import { Candidate } from '../../types/pemira';
import { CandidateDetailModal } from './CandidateDetailModal';

interface StepCandidateSelectionProps {
  candidates: Candidate[];
  selectedCandidate: Candidate | null;
  onSelectCandidate: (candidate: Candidate) => void;
  onBack: () => void;
}

const container = { hidden: {}, show: { transition: { staggerChildren: 0.09 } } };
const item = {
  hidden: { opacity: 0, y: 24 },
  show: { opacity: 1, y: 0, transition: { duration: 0.5, ease: [0.22, 1, 0.36, 1] as const } },
};

export const StepCandidateSelection: React.FC<StepCandidateSelectionProps> = ({
  candidates,
  selectedCandidate,
  onSelectCandidate,
  onBack,
}) => {
  const [modalCandidate, setModalCandidate] = useState<Candidate | null>(null);

  return (
    <div className="space-y-6">
      <button onClick={onBack} className="inline-flex items-center gap-1.5 text-sm font-semibold text-muted hover:text-navy transition-colors cursor-pointer">
        <ArrowLeft className="w-4 h-4" />
        Kembali
      </button>

      <div>
        <h1 className="text-2xl sm:text-3xl font-extrabold text-navy">Pilih pasangan calon</h1>
        <p className="text-sm text-muted mt-1.5 max-w-xl">
          Ketua &amp; Wakil Ketua BEM. Baca profil bila perlu. Suara baru dikirim setelah Anda mengonfirmasi.
        </p>
      </div>

      <motion.div variants={container} initial="hidden" animate="show" className="grid grid-cols-1 md:grid-cols-3 gap-5">
        {candidates.map((cand) => {
          const selected = selectedCandidate?.id === cand.id;
          return (
            <motion.article
              key={cand.id}
              variants={item}
              whileHover={{ y: -4 }}
              className={`card overflow-hidden flex flex-col transition-shadow ${
                selected ? 'border-leaf ring-4 ring-leaf/20 shadow-lg' : 'hover:shadow-lg'
              }`}
            >
              <div className="relative aspect-16/10 md:aspect-4/3 bg-surface overflow-hidden">
                <img
                  src={cand.photoUrl}
                  alt={`Paslon ${cand.orderNumber}`}
                  loading="lazy"
                  className="w-full h-full object-cover object-top transition-transform duration-500 hover:scale-105"
                  referrerPolicy="no-referrer"
                />
                <div className="absolute top-3 left-3 rounded-xl bg-navy/90 backdrop-blur px-3 py-1.5 text-white shadow-md flex items-baseline gap-1.5">
                  <span className="text-[10px] font-bold tracking-wider opacity-80">NO. URUT</span>
                  <span className="text-lg font-extrabold leading-none text-gold">{cand.orderNumber}</span>
                </div>
                {selected && (
                  <motion.div initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="absolute top-3 right-3 rounded-full bg-leaf text-white text-xs font-bold px-3 py-1.5 shadow-md flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5" /> Dipilih sementara
                  </motion.div>
                )}
              </div>

              <div className="p-5 flex-1 flex flex-col gap-4">
                <div>
                  <h2 className="font-extrabold text-navy leading-snug">{cand.chairpersonName}</h2>
                  <p className="text-sm font-medium text-muted">&amp; {cand.viceChairpersonName}</p>
                </div>
                <p className="text-[13px] italic text-brand font-medium leading-snug">“{cand.tagline}”</p>
                <p className="text-sm text-slate-600 leading-relaxed line-clamp-3">{cand.visionSummary}</p>

                <div className="mt-auto pt-2 space-y-2">
                  <button onClick={() => setModalCandidate(cand)} className="btn-ghost">
                    <Eye className="w-4 h-4 text-brand" />
                    Profil &amp; visi misi
                  </button>
                  <button onClick={() => onSelectCandidate(cand)} className="btn-primary">
                    {selected ? 'Lanjutkan pilihan ini' : `Pilih Paslon ${cand.orderNumber}`}
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </motion.article>
          );
        })}
      </motion.div>

      <CandidateDetailModal
        candidate={modalCandidate}
        onClose={() => setModalCandidate(null)}
        onSelectCandidate={onSelectCandidate}
        isVotingMode
      />
    </div>
  );
};
