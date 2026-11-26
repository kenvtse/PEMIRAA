import React, { useState } from 'react';
import { motion } from 'motion/react';
import { AlertCircle, ArrowLeft, Eye, EyeOff, Loader2, ShieldCheck } from 'lucide-react';
import { StaffUser } from '../../types/pemira';
import { LogoMark } from '../common/ui';
import { DEMO_STAFF, IS_DEMO } from '../../lib/demo';
import { api, errMsg } from '../../lib/api';

interface StaffLoginProps {
  onLoginSuccess: (user: StaffUser) => void;
  onBack: () => void;
}

/** Login khusus petugas. Peran (BAWASRA / KPUM) ditentukan otomatis oleh akun. */
export const StaffLogin: React.FC<StaffLoginProps> = ({ onLoginSuccess, onBack }) => {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempts, setAttempts] = useState(0);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isLoading) return;
    setError(null);

    if (!username.trim() || !password) {
      setError('Username dan kata sandi wajib diisi.');
      return;
    }

    // Verifikasi kata sandi, penguncian setelah 5 kali gagal, dan penentuan peran dilakukan di server/database.
    setIsLoading(true);
    try {
      const res = await api.staffLogin(username.trim(), password);
      onLoginSuccess(res.user);
    } catch (err) {
      setAttempts((n) => n + 1);
      setError(errMsg(err));
      setPassword('');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="relative min-h-dvh flex flex-col items-center justify-center px-5 py-10 pb-[max(2.5rem,env(safe-area-inset-bottom))] bg-surface overflow-hidden">
      <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -top-24 -right-20 h-72 w-72 rounded-full bg-sky/30 blur-3xl animate-drift" />
        <div className="absolute -bottom-24 -left-20 h-64 w-64 rounded-full bg-leaf/10 blur-3xl animate-drift-slow" />
      </div>

      <div className="relative w-full max-w-[400px]">
        <motion.button
          initial={{ opacity: 0, x: -8 }}
          animate={{ opacity: 1, x: 0 }}
          onClick={onBack}
          className="mb-5 inline-flex items-center gap-1.5 text-sm font-semibold text-muted hover:text-navy transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          Login mahasiswa
        </motion.button>

        <motion.div
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
          className="card relative overflow-hidden p-6 sm:p-7 shadow-xl shadow-navy/5"
        >
          <div aria-hidden className="logo-accent absolute inset-x-0 top-0 h-1" />
          <div className="flex items-center gap-3 mb-5">
            <LogoMark size={52} float />
            <div>
              <h1 className="text-lg font-extrabold text-navy leading-tight">Login Petugas</h1>
              <p className="text-sm text-muted">BAWASRA &amp; KPUM Polmed</p>
            </div>
          </div>

          <form onSubmit={handleSubmit} noValidate className="space-y-5">
            {error && (
              <div key={`${attempts}-${error}`} role="alert" className="animate-shake flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-sm font-medium text-rose-800">
                <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-rose-600" />
                <span>{error}</span>
              </div>
            )}

            <div className="space-y-1.5">
              <label htmlFor="username" className="block text-sm font-semibold text-ink">Username</label>
              <input
                id="username"
                className="field"
                type="text"
                autoComplete="username"
                autoCapitalize="none"
                autoCorrect="off"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="password" className="block text-sm font-semibold text-ink">Kata sandi</label>
              <div className="relative">
                <input
                  id="password"
                  className="field pr-12"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 p-2.5 text-muted hover:text-navy cursor-pointer"
                  aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <button type="submit" disabled={isLoading} className="btn-primary">
              {isLoading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Memeriksa akun…
                </>
              ) : (
                <>
                  <ShieldCheck className="w-4 h-4" />
                  Masuk
                </>
              )}
            </button>
          </form>

          <p className="mt-5 text-center text-xs text-muted">
            Akun disediakan oleh panitia. Setiap akun hanya membuka dashboard sesuai tugasnya.
          </p>
        </motion.div>

        {IS_DEMO && (
          <div className="mt-5 rounded-xl border border-dashed border-amber-300 bg-amber-50 p-3 text-[11px] text-amber-900 space-y-1.5">
            <div className="font-bold uppercase tracking-wide">Mode demo · akun uji</div>
            {DEMO_STAFF.map((a) => (
              <button
                key={a.username}
                type="button"
                onClick={() => {
                  setUsername(a.username);
                  setPassword(a.password);
                  setError(null);
                }}
                className="w-full text-left rounded-lg bg-white/70 hover:bg-white px-2.5 py-1.5 border border-amber-200 cursor-pointer"
              >
                {a.label} · <span className="font-mono">{a.username}</span> / <span className="font-mono">{a.password}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
