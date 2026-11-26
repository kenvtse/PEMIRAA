import 'dotenv/config';

function need(name: string): string {
  const v = process.env[name];
  if (!v || !v.trim()) {
    console.error(`[config] Variabel ${name} belum diisi di .env`);
    process.exit(1);
  }
  return v.trim();
}

const isProd = process.env.NODE_ENV === 'production';

// Parsing & validasi origin frontend
function parseAllowedOrigins(): string[] {
  const raw = process.env.APP_ORIGIN ?? 'http://localhost:3000,http://127.0.0.1:3000';
  const list = raw
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter(Boolean);

  if (!isProd) {
    // Pada lingkungan lokal/dev, pastikan variasi localhost dan 127.0.0.1 untuk port 3000 & 4000 selalu tersedia
    const devDefaults = [
      'http://localhost:3000',
      'http://127.0.0.1:3000',
      'http://localhost:4000',
      'http://127.0.0.1:4000',
      'http://localhost:5173',
      'http://127.0.0.1:5173',
    ];
    for (const d of devDefaults) {
      if (!list.includes(d)) list.push(d);
    }
  }

  // Validasi format origin (protokol http/https, tanpa path, tanpa wildcard berbahaya)
  for (const origin of list) {
    try {
      const u = new URL(origin);
      if (!['http:', 'https:'].includes(u.protocol)) {
        throw new Error(`Protokol tidak valid: ${u.protocol}`);
      }
      if (origin.includes('*')) {
        throw new Error('Wildcard (*) tidak diizinkan pada allowed origins demi keamanan.');
      }
    } catch (e: any) {
      console.error(`[config] Format APP_ORIGIN tidak valid ("${origin}"):`, e.message);
      process.exit(1);
    }
  }

  return list;
}

function parseTrustProxy(): boolean | number | string {
  const v = process.env.TRUST_PROXY;
  if (!v || v === 'false') return false;
  if (v === 'true') return 1; // Default 1 hop di belakang reverse proxy (Nginx) agar aman dari pemalsuan X-Forwarded-For
  const n = Number(v);
  return !isNaN(n) ? n : v;
}

const allowedOrigins = parseAllowedOrigins();

export const config = {
  isProd,
  port: Number(process.env.API_PORT ?? 4000),
  // Origin frontend yang boleh mengirim request yang mengubah data (cek CSRF tambahan di atas SameSite=Strict)
  allowedOrigins,
  trustProxy: parseTrustProxy(),
  cookieSecure: process.env.COOKIE_SECURE ? process.env.COOKIE_SECURE === 'true' : isProd,
  // Rahasia untuk HMAC (hash perangkat/IP dan tanda tangan sesi petugas). Minimal 32 karakter.
  appSecret: need('APP_SECRET'),
  staffSessionHours: Number(process.env.STAFF_SESSION_HOURS ?? 4),
  electionId: process.env.ELECTION_ID?.trim() || null,
  serveDist: process.env.SERVE_DIST === 'true' || isProd,
  db: {
    host: process.env.DB_HOST ?? '127.0.0.1',
    port: Number(process.env.DB_PORT ?? (isProd ? 5432 : 5434)),
    database: process.env.DB_NAME ?? 'pemira',
    ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: process.env.DB_SSL_REJECT_UNAUTHORIZED !== 'false' } : undefined,
    voter: { user: process.env.DB_VOTER_USER ?? 'pemira_app_voter', password: need('DB_VOTER_PASSWORD') },
    public: { user: process.env.DB_PUBLIC_USER ?? 'pemira_app_public', password: need('DB_PUBLIC_PASSWORD') },
    staff: { user: process.env.DB_STAFF_USER ?? 'pemira_app_staff', password: need('DB_STAFF_PASSWORD') },
  },
};

if (config.appSecret.length < 32) {
  console.error('[config] APP_SECRET harus minimal 32 karakter. Buat dengan: node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'hex\'))"');
  process.exit(1);
}

if (config.isProd && (config.appSecret.includes('dev-secret') || config.appSecret.includes('change-me'))) {
  console.error('[fatal] DILARANG menggunakan APP_SECRET default/contoh di mode produksi! Buat kunci acak yang kuat.');
  process.exit(1);
}
