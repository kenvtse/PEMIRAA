import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { config } from './config';
import { checkDatabase, isPostgresConnected, publicPool, rows, staffPool } from './db';
import { csrfGuard, rateLimit, securityHeaders } from './security';
import { publicRouter } from './routes/public';
import { staffRouter } from './routes/staff';
import { voterRouter } from './routes/voter';
import { demoRouter } from './routes/demo';

const app = express();
app.disable('x-powered-by');
if (config.trustProxy) app.set('trust proxy', config.trustProxy);

app.use(securityHeaders);
app.use(express.json({ limit: '6mb' })); // impor DPT dapat besar; rute lain kecil
app.use('/api', csrfGuard);

// Rate limiter endpoint publik untuk mengantisipasi lonjakan saat rilis hasil
const publicRateLimiter = rateLimit({
  windowMs: 60_000,
  max: 300,
  message: 'Terlalu banyak permintaan ke layanan publik. Silakan tunggu sebentar.',
});

app.get('/api/health', async (_req, res) => {
  let dbActive = false;
  if (isPostgresConnected) {
    try {
      const client = await Promise.race([
        publicPool.connect(),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error('DB_TIMEOUT')), 2000)),
      ]);
      try {
        await client.query('SELECT 1');
        dbActive = true;
      } finally {
        client.release();
      }
    } catch {
      dbActive = false;
    }
  }

  if (config.isProd && (!isPostgresConnected || !dbActive)) {
    return res.status(503).json({
      status: 'SERVICE_UNAVAILABLE',
      time: new Date().toISOString(),
      dbMode: 'DISCONNECTED',
      message: 'Layanan basis data PostgreSQL tidak tersedia.',
    });
  }
  return res.json({
    status: 'OK',
    time: new Date().toISOString(),
    dbMode: isPostgresConnected ? (dbActive ? 'POSTGRESQL' : 'POSTGRESQL_DEGRADED') : 'MOCK_DEMO',
  });
});

app.use('/api/public', publicRateLimiter, publicRouter);

// Rute demo HANYA dipasang di luar mode produksi demi keamanan
if (!config.isProd) {
  app.use('/api/demo', demoRouter);
} else {
  app.use('/api/demo', (_req, res) => res.status(404).json({
    status: 'NOT_FOUND',
    message: 'Endpoint demo dinonaktifkan di lingkungan produksi.',
  }));
}

app.use('/api', voterRouter);
app.use('/api', staffRouter);
app.use('/api', (_req, res) => res.status(404).json({ status: 'NOT_FOUND', message: 'Endpoint tidak ditemukan.' }));

// Produksi: layani hasil build React dari folder dist/
if (config.serveDist) {
  const dist = path.resolve(process.cwd(), 'dist');
  if (fs.existsSync(dist)) {
    app.use(express.static(dist, { index: false, maxAge: '1h' }));
    app.get('*', (_req, res) => res.sendFile(path.join(dist, 'index.html')));
  }
}

// Penanganan error terpusat: tidak membocorkan detail internal
app.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  if (err?.type === 'entity.parse.failed') return res.status(400).json({ status: 'INVALID', message: 'Format JSON tidak valid.' });
  if (err?.type === 'entity.too.large') return res.status(413).json({ status: 'TOO_LARGE', message: 'Data terlalu besar.' });
  console.error('[error]', err?.code ?? '', err?.message ?? err);
  res.status(500).json({ status: 'ERROR', message: 'Terjadi kesalahan pada server. Coba lagi sebentar.' });
});

async function main() {
  const dbOk = await checkDatabase();
  if (config.isProd && !dbOk) {
    console.error('[fatal] Server menolak berjalan di mode produksi tanpa koneksi PostgreSQL.');
    process.exit(1);
  }

  // api.tick(): tutup sesi kedaluwarsa + buka/tutup Pemira sesuai jadwal. Dijalankan tiap menit.
  const tick = () => rows(staffPool, 'SELECT api.tick()').catch((e) => console.error('[tick] gagal:', e.message));
  await tick();
  setInterval(tick, 60_000).unref();

  app.listen(config.port, () => {
    console.log(`[api] PEMIRA API berjalan di http://localhost:${config.port}`);
    console.log(`[api] Mode Database: ${isPostgresConnected ? 'PostgreSQL (Aktif)' : 'Simulasi Mock Demo (Aktif)'}`);
  });
}

export { app, main };
export default app;

const isMainModule = process.argv[1] && (process.argv[1].endsWith('server/index.ts') || process.argv[1].endsWith('server\\index.ts'));

if (isMainModule) {
  main().catch((e) => {
    console.error('[fatal] Tidak dapat memulai server:', e.message);
    process.exit(1);
  });
}
