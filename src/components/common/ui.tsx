import React, { useEffect, useRef, useState } from 'react';
import { animate, motion, useInView, useReducedMotion } from 'motion/react';

/** Logo resmi Politeknik Negeri Medan (public/images/logo-polmed.png). */
export const LogoMark: React.FC<{ size?: number; className?: string; plate?: boolean; float?: boolean }> = ({
  size = 40,
  className = '',
  plate = false,
  float = false,
}) => (
  <div
    style={{ width: size, height: size }}
    className={`shrink-0 flex items-center justify-center ${plate ? 'rounded-xl bg-white p-1 shadow-md' : ''} ${float ? 'animate-float' : ''} ${className}`}
  >
    <img
      src="/images/logo-polmed.png"
      alt="Logo Politeknik Negeri Medan"
      width={size}
      height={size}
      draggable={false}
      className="w-full h-full object-contain drop-shadow-sm select-none"
    />
  </div>
);

/** Percikan warna logo (biru, hijau, emas) satu kali saat suara berhasil dikirim. */
export const Confetti: React.FC = () => {
  const reduce = useReducedMotion();
  if (reduce) return null;
  const colors = ['#6CC0F0', '#00903C', '#F0B400', '#0B73BD', '#F0CC00'];
  const pieces = Array.from({ length: 22 }, (_, i) => {
    const angle = (i / 22) * Math.PI * 2 + (i % 3) * 0.2;
    const dist = 90 + (i % 5) * 28;
    return {
      x: Math.cos(angle) * dist,
      y: Math.sin(angle) * dist - 30,
      r: (i * 47) % 360,
      c: colors[i % colors.length],
      w: 6 + (i % 3) * 3,
      d: 0.9 + (i % 4) * 0.12,
    };
  });
  return (
    <div aria-hidden className="pointer-events-none absolute left-1/2 top-10 -translate-x-1/2 w-0 h-0">
      {pieces.map((p, i) => (
        <motion.span
          key={i}
          className="absolute rounded-[2px]"
          style={{ width: p.w, height: p.w * 1.6, background: p.c }}
          initial={{ x: 0, y: 0, opacity: 1, rotate: 0, scale: 0.4 }}
          animate={{ x: p.x, y: [0, p.y, p.y + 90], opacity: [1, 1, 0], rotate: p.r, scale: 1 }}
          transition={{ duration: p.d + 0.7, delay: 0.35, ease: 'easeOut' }}
        />
      ))}
    </div>
  );
};

/** Angka yang menghitung naik saat muncul di layar. */
export const CountUp: React.FC<{
  value: number;
  decimals?: number;
  suffix?: string;
  className?: string;
}> = ({ value, decimals = 0, suffix = '', className }) => {
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true });
  const reduce = useReducedMotion();
  const [display, setDisplay] = useState(reduce ? value : 0);
  const prev = useRef(0);

  useEffect(() => {
    if (!inView) return;
    if (reduce) {
      setDisplay(value);
      return;
    }
    const controls = animate(prev.current, value, {
      duration: 1.1,
      ease: [0.22, 1, 0.36, 1],
      onUpdate: (v) => setDisplay(v),
    });
    prev.current = value;
    return () => controls.stop();
  }, [inView, value, reduce]);

  const text = display.toLocaleString('id-ID', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  return (
    <span ref={ref} className={`tabular-nums ${className ?? ''}`}>
      {text}
      {suffix}
    </span>
  );
};
