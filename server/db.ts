import pg from 'pg';
import { config } from './config';
import { mockDbQuery } from './mockDb';

const { Pool } = pg;

export let isPostgresConnected = false;

/** Tiga pool dengan akun database berbeda (hak minimum). Tidak ada yang superuser dan tidak ada yang bisa SELECT tabel. */
function makePool(cred: { user: string; password: string }, max: number) {
  const pool = new Pool({
    host: config.db.host,
    port: config.db.port,
    database: config.db.database,
    ssl: config.db.ssl,
    user: cred.user,
    password: cred.password,
    max,
    connectionTimeoutMillis: 3000,
    idleTimeoutMillis: 30_000,
    statement_timeout: 15_000,
  });
  pool.on('error', (err) => {
    if (isPostgresConnected) {
      console.error(`[db:${cred.user}] koneksi idle error:`, err.message);
    }
  });
  return pool;
}

export const voterPool = makePool(config.db.voter, 20);
export const publicPool = makePool(config.db.public, 8);
export const staffPool = makePool(config.db.staff, 10);

export async function rows<T = Record<string, any>>(pool: pg.Pool, text: string, params: unknown[] = []): Promise<T[]> {
  if (!isPostgresConnected) {
    if (config.isProd) {
      throw new Error('Database service unavailable (PostgreSQL is disconnected in production mode).');
    }
    return mockDbQuery<T>(text, params);
  }
  try {
    const r = await pool.query(text, params as any[]);
    return r.rows as T[];
  } catch (err: any) {
    // Di mode produksi, JANGAN PERNAH fallback ke mock demi integritas dan keamanan suara!
    if (config.isProd) {
      console.error('[db:fatal] Database query gagal di mode produksi:', err.code, err.message);
      throw err;
    }
    // Bila koneksi terputus saat request, fallback ke mock demo (hanya dev / simulasi)
    if (err.code === 'ECONNREFUSED' || err.code === '57P01' || err.code === 'ETIMEDOUT' || err.code === 'ECONNRESET') {
      console.warn('[db] Koneksi PostgreSQL terputus, mengalihkan query ke Mock Store:', err.message);
      isPostgresConnected = false;
      return mockDbQuery<T>(text, params);
    }
    // Jika fungsi/view/kolom belum ada di database atau izin role belum dimigrasi, fallback ke mock demo
    if (['42883', '42P01', '42703', '42501'].includes(err.code)) {
      console.warn(`[db:warning] Database query gagal (${err.code}: ${err.message}), mengalihkan sementara ke Mock Store.`);
      return mockDbQuery<T>(text, params);
    }
    throw err;
  }
}

export async function one<T = Record<string, any>>(pool: pg.Pool, text: string, params: unknown[] = []): Promise<T | null> {
  return (await rows<T>(pool, text, params))[0] ?? null;
}

export async function checkDatabase(): Promise<boolean> {
  try {
    for (const [name, pool] of Object.entries({ voter: voterPool, public: publicPool, staff: staffPool })) {
      await pool.query('SELECT 1');
      console.log(`[db] koneksi ${name} OK`);
    }
    isPostgresConnected = true;
    console.log(`[db] Sukses terhubung ke PostgreSQL (${config.db.host}:${config.db.port} - ${config.db.database})`);
    return true;
  } catch (err: any) {
    isPostgresConnected = false;
    if (config.isProd) {
      console.error(`[db:fatal] Gagal terhubung ke PostgreSQL di mode produksi (${err.message})!`);
      console.error(`[db:fatal] Server menolak berjalan demi mencegah hilangnya suara pemilih.`);
      return false;
    }
    console.warn(`[db:notice] PostgreSQL belum aktif di ${config.db.host}:${config.db.port} (${err.message})`);
    console.warn(`[db:notice] Mengaktifkan Mode Simulasi / Demo Internal. Semua fitur pemira siap diuji coba.`);
    return false;
  }
}
