import React, { useEffect } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { X, Award, CheckCircle2, BookOpen, Briefcase, ChevronRight, User } from 'lucide-react';
import { Candidate } from '../../types/pemira';

interface CandidateDetailModalProps {
  candidate: Candidate | null;
  onClose: () => void;
  onSelectCandidate?: (candidate: Candidate) => void;
  isVotingMode?: boolean;
}

const Section: React.FC<{ icon: React.ReactNode; title: string; children: React.ReactNode }> = ({ icon, title, children }) => (
  <section className="space-y-3">
    <h4 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-navy">
      {icon}
      {title}
    </h4>
    {children}
  </section>
);

/** Profil kandidat: bottom-sheet di ponsel, dialog di layar lebar. */
export const CandidateDetailModal: React.FC<CandidateDetailModalProps> = ({
  candidate,
  onClose,
  onSelectCandidate,
  isVotingMode = false,
}) => {
  useEffect(() => {
    if (!candidate) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [candidate, onClose]);

  return (
    <AnimatePresence>
      {candidate && (
        <motion.div
          key="overlay"
          role="dialog"
          aria-modal="true"
          aria-labelledby="candidate-modal-title"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-navy/60 backdrop-blur-sm sm:p-6"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
        >
          <motion.div
            onClick={(e) => e.stopPropagation()}
            className="relative bg-white w-full sm:max-w-3xl max-h-[92dvh] flex flex-col rounded-t-3xl sm:rounded-3xl shadow-2xl overflow-hidden"
            initial={{ y: 60, opacity: 0, scale: 0.98 }}
            animate={{ y: 0, opacity: 1, scale: 1 }}
            exit={{ y: 60, opacity: 0 }}
            transition={{ type: 'spring', damping: 30, stiffness: 320 }}
          >
            <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-line bg-white">
              <div className="flex items-center gap-3 min-w-0">
                <span className="w-10 h-10 rounded-xl bg-linear-to-br from-brand to-navy text-white flex items-center justify-center font-extrabold shrink-0">
                  {candidate.orderNumber}
                </span>
                <div className="min-w-0">
                  <h3 id="candidate-modal-title" className="text-base font-bold text-navy truncate">
                    Paslon No. Urut {candidate.orderNumber}
                  </h3>
                  <p className="text-xs text-muted truncate">Pemira BEM Polmed 2026/2027</p>
                </div>
              </div>
              <button onClick={onClose} className="p-2 rounded-lg text-muted hover:bg-surface hover:text-ink transition-colors cursor-pointer" aria-label="Tutup">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="overflow-y-auto overscroll-contain px-5 py-6 space-y-7">
              <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-start">
                <div className="md:col-span-5 rounded-2xl overflow-hidden aspect-4/3 bg-surface border border-line">
                  <img src={candidate.photoUrl} alt={`Paslon ${candidate.orderNumber}`} className="w-full h-full object-cover object-top" referrerPolicy="no-referrer" />
                </div>
                <div className="md:col-span-7 space-y-4">
                  <p className="text-base font-semibold text-navy italic leading-snug">“{candidate.tagline}”</p>
                  {[
                    { icon: 'text-brand', label: 'Calon Ketua', name: candidate.chairpersonName, prodi: candidate.chairpersonProdi, sem: candidate.chairpersonSemester, bio: candidate.chairpersonBio },
                    { icon: 'text-leaf', label: 'Calon Wakil Ketua', name: candidate.viceChairpersonName, prodi: candidate.viceChairpersonProdi, sem: candidate.viceChairpersonSemester, bio: candidate.viceChairpersonBio },
                  ].map((p) => (
                    <div key={p.label} className="border-t border-line pt-3 space-y-0.5">
                      <div className="text-[11px] font-bold uppercase tracking-wide text-muted flex items-center gap-1">
                        <User className={`w-3.5 h-3.5 ${p.icon}`} /> {p.label}
                      </div>
                      <div className="text-sm font-bold text-navy">{p.name}</div>
                      <div className="text-xs text-muted">{p.prodi} · Semester {p.sem}</div>
                      <p className="text-xs text-slate-600 leading-relaxed pt-1">{p.bio}</p>
                    </div>
                  ))}
                </div>
              </div>

              <div className="rounded-2xl bg-surface border border-line p-5 space-y-2">
                <h4 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-navy">
                  <Award className="w-4 h-4 text-brand" /> Visi
                </h4>
                <p className="text-sm text-ink leading-relaxed font-medium">“{candidate.fullVision}”</p>
              </div>

              <Section icon={<CheckCircle2 className="w-4 h-4 text-leaf" />} title="Misi">
                <ul className="space-y-2">
                  {candidate.fullMissions.map((m, i) => (
                    <li key={i} className="flex items-start gap-3 rounded-xl border border-line bg-white p-3">
                      <span className="w-6 h-6 rounded-full bg-leaf/10 text-leaf font-bold text-xs flex items-center justify-center shrink-0">{i + 1}</span>
                      <span className="text-sm leading-relaxed">{m}</span>
                    </li>
                  ))}
                </ul>
              </Section>

              <Section icon={<Briefcase className="w-4 h-4 text-brand" />} title="Program unggulan">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {candidate.priorityPrograms.map((p, i) => (
                    <div key={i} className="rounded-xl border border-line p-3.5 hover:border-brand/40 transition-colors">
                      <div className="font-bold text-xs text-navy mb-1">{p.title}</div>
                      <p className="text-xs text-muted leading-relaxed">{p.description}</p>
                    </div>
                  ))}
                </div>
              </Section>

              <Section icon={<BookOpen className="w-4 h-4 text-muted" />} title="Rekam jejak">
                <div className="flex flex-wrap gap-2">
                  {candidate.organizationHistory.map((h, i) => (
                    <div key={i} className="text-xs bg-surface border border-line px-3 py-1.5 rounded-lg">
                      <span className="font-semibold text-navy">{h.role}</span>
                      <span className="text-muted"> · {h.org} ({h.year})</span>
                    </div>
                  ))}
                </div>
              </Section>
            </div>

            <div className="flex items-center gap-3 px-5 py-4 border-t border-line bg-white pb-[max(1rem,env(safe-area-inset-bottom))]">
              <button onClick={onClose} className="btn-ghost sm:w-auto sm:px-6">Tutup</button>
              {isVotingMode && onSelectCandidate && (
                <button
                  onClick={() => {
                    onSelectCandidate(candidate);
                    onClose();
                  }}
                  className="btn-primary"
                >
                  Pilih Paslon {candidate.orderNumber}
                  <ChevronRight className="w-4 h-4" />
                </button>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
