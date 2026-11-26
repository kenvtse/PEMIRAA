import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { config } from './config';

// ---- HMAC / hash --------------------------------------------------------
export const hmac = (value: string) => crypto.createHmac('sha256', config.appSecret).update(value).digest('hex');
export const randomHex = (bytes = 16) => crypto.randomBytes(bytes).toString('hex');

// ---- Cookie (tanpa dependensi tambahan) -----------------------------------
export function readCookies(req: Request): Record<string, string> {
  const out: Record<string, string> = {};
  const header = req.headers.cookie;
  if (!header) return out;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    const k = part.slice(0, i).trim();
    const v = part.slice(i + 1).trim();
    if (k) {
      try { out[k] = decodeURIComponent(v); } catch { /* abaikan cookie rusak */ }
    }
  }
  return out;
}

export function setCookie(res: Response, name: string, value: string, maxAgeSec: number) {
  const parts = [`${name}=${encodeURIComponent(value)}`, 'Path=/', 'HttpOnly', 'SameSite=Strict', `Max-Age=${Math.max(0, Math.floor(maxAgeSec))}`];
  if (config.cookieSecure) parts.push('Secure');
  res.append('Set-Cookie', parts.join('; '));
}

export const clearCookie = (res: Response, name: string) => setCookie(res, name, '', 0);

// ---- Identitas perangkat & IP (hanya hash yang dikirim ke database) --------
const DID_COOKIE = 'pemira_did';
export function deviceAndIpHash(req: Request, res: Response): { deviceHash: string; ipHash: string } {
  let did = readCookies(req)[DID_COOKIE];
  if (!did || !/^[a-f0-9]{32}$/.test(did)) {
    did = randomHex(16);
    setCookie(res, DID_COOKIE, did, 60 * 60 * 24 * 365);
  }
  return { deviceHash: hmac(`did:${did}`), ipHash: hmac(`ip:${req.ip ?? 'unknown'}`) };
}

// ---- Sesi petugas: cookie bertanda tangan (stateless) -----------------------
export interface StaffSession {
  uid: string;
  username: string;
  fullName: string;
  title: string | null;
  role: 'bawasra' | 'kpum' | 'admin';
  sessionId?: string;
  exp: number; // epoch detik
}
const STAFF_COOKIE = 'pemira_staff';

const b64 = (s: string) => Buffer.from(s).toString('base64url');
const sign = (payload: string) => crypto.createHmac('sha256', config.appSecret).update(`staff.${payload}`).digest('base64url');

// Blacklist memori untuk sesi yang dicabut (logout / revoke)
const revokedStaffSessions = new Map<string, number>();

// Bersihkan blacklist sesi yang kedaluwarsa berkala
setInterval(() => {
  const now = Date.now();
  for (const [sid, expMs] of revokedStaffSessions) {
    if (expMs < now) revokedStaffSessions.delete(sid);
  }
}, 60_000).unref();

export function revokeStaffSession(sessionId: string, expEpochSec?: number) {
  if (!sessionId) return;
  const expMs = expEpochSec ? expEpochSec * 1000 : Date.now() + config.staffSessionHours * 3600 * 1000;
  revokedStaffSessions.set(sessionId, expMs);
}

export function isStaffSessionRevoked(sessionId: string): boolean {
  if (!sessionId) return false;
  const expMs = revokedStaffSessions.get(sessionId);
  if (!expMs) return false;
  if (expMs < Date.now()) {
    revokedStaffSessions.delete(sessionId);
    return false;
  }
  return true;
}

export function issueStaffCookie(res: Response, s: Omit<StaffSession, 'exp' | 'sessionId'> & { sessionId?: string }) {
  const exp = Math.floor(Date.now() / 1000) + config.staffSessionHours * 3600;
  const sessionId = s.sessionId || crypto.randomUUID();
  const payload = b64(JSON.stringify({ ...s, sessionId, exp }));
  setCookie(res, STAFF_COOKIE, `${payload}.${sign(payload)}`, config.staffSessionHours * 3600);
}

export function readStaff(req: Request): StaffSession | null {
  const raw = readCookies(req)[STAFF_COOKIE];
  if (!raw) return null;
  const [payload, sig] = raw.split('.');
  if (!payload || !sig) return null;
  const expected = sign(payload);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const s = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as StaffSession;
    if (!s.uid || s.exp < Date.now() / 1000) return null;
    if (s.sessionId && isStaffSessionRevoked(s.sessionId)) return null;
    return s;
  } catch {
    return null;
  }
}

export function clearStaffCookie(res: Response, req?: Request) {
  if (req) {
    const s = readStaff(req);
    if (s?.sessionId) {
      revokeStaffSession(s.sessionId, s.exp);
    }
  }
  clearCookie(res, STAFF_COOKIE);
}

export function requireStaff(req: Request, res: Response, next: NextFunction) {
  const s = readStaff(req);
  if (!s) return res.status(401).json({ status: 'UNAUTHENTICATED', message: 'Sesi petugas berakhir. Silakan login kembali.' });
  (req as any).staff = s;
  next();
}
export const staffOf = (req: Request) => (req as any).staff as StaffSession;

// ---- Pembatas laju sederhana (per proses; cukup untuk satu instance) -------
export function rateLimit(opts: { windowMs: number; max: number; message: string }) {
  const hits = new Map<string, { n: number; reset: number }>();
  setInterval(() => {
    const now = Date.now();
    for (const [k, v] of hits) if (v.reset < now) hits.delete(k);
  }, 60_000).unref();
  return (req: Request, res: Response, next: NextFunction) => {
    const key = req.ip ?? 'unknown';
    const now = Date.now();
    const cur = hits.get(key);
    if (!cur || cur.reset < now) {
      hits.set(key, { n: 1, reset: now + opts.windowMs });
      return next();
    }
    if (++cur.n > opts.max) {
      res.setHeader('Retry-After', Math.ceil((cur.reset - now) / 1000));
      return res.status(429).json({ status: 'RATE_LIMITED', message: opts.message });
    }
    next();
  };
}

// ---- Header keamanan + perlindungan CORS & CSRF ---------------------------
export function isAllowedOrigin(req: Request): { allowed: boolean; origin: string | null } {
  const rawOrigin = req.headers.origin;
  if (!rawOrigin) return { allowed: true, origin: null };
  const origin = rawOrigin.trim().replace(/\/+$/, '');
  const host = req.headers.host;
  const isMatchHost = host ? (origin === `http://${host}` || origin === `https://${host}`) : false;
  const isConfigured = config.allowedOrigins.includes(origin);
  return { allowed: isConfigured || isMatchHost, origin };
}

export function securityHeaders(req: Request, res: Response, next: NextFunction) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  if (req.path.startsWith('/api/')) res.setHeader('Cache-Control', 'no-store');

  const { allowed, origin } = isAllowedOrigin(req);
  if (allowed && origin) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With');
    res.setHeader('Vary', 'Origin');
  }

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  next();
}

export function csrfGuard(req: Request, res: Response, next: NextFunction) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const { allowed, origin } = isAllowedOrigin(req);
  if (origin && !allowed) {
    return res.status(403).json({ status: 'FORBIDDEN_ORIGIN', message: 'Permintaan ditolak (origin tidak diizinkan).' });
  }
  const hasBody = req.headers['content-length'] && Number(req.headers['content-length']) > 0;
  if (hasBody && !req.is('application/json')) {
    return res.status(415).json({ status: 'UNSUPPORTED', message: 'Content-Type harus application/json.' });
  }
  next();
}

// ---- Validasi input -----------------------------------------------------------
export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID_RE.test(v);
export function str(v: unknown, max: number): string | null {
  if (typeof v !== 'string') return null;
  const t = v.trim();
  return t.length === 0 || t.length > max ? null : t;
}

// ---- Token Jurusan: Generator & Cookie Sesi Singkat -----------------------
const CHARSET_DEPT_TOKEN = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

/** Buat token acak 12-karakter tanpa karakter ambigu (0/O, 1/I/l) */
export function generateDeptToken(): string {
  const bytes = crypto.randomBytes(12);
  let res = '';
  for (let i = 0; i < 12; i++) {
    res += CHARSET_DEPT_TOKEN[bytes[i] % CHARSET_DEPT_TOKEN.length];
  }
  return res;
}

const DEPT_COOKIE = 'pemira_dept_sess';

export interface DeptSession {
  deptCode: string;
  deptId?: string;
  exp: number; // epoch detik
}

export function issueDeptSessionCookie(res: Response, deptCode: string, deptId?: string, ttlSec = 1800) {
  const exp = Math.floor(Date.now() / 1000) + ttlSec;
  const payload = b64(JSON.stringify({ deptCode: deptCode.toUpperCase(), deptId, exp }));
  const sig = crypto.createHmac('sha256', config.appSecret).update(`dept.${payload}`).digest('base64url');
  setCookie(res, DEPT_COOKIE, `${payload}.${sig}`, ttlSec);
}

export function readDeptSession(req: Request): DeptSession | null {
  const raw = readCookies(req)[DEPT_COOKIE];
  if (!raw) return null;
  const [payload, sig] = raw.split('.');
  if (!payload || !sig) return null;
  const expected = crypto.createHmac('sha256', config.appSecret).update(`dept.${payload}`).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const s = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as DeptSession;
    if (!s.deptCode || s.exp < Date.now() / 1000) return null;
    return s;
  } catch {
    return null;
  }
}

export const clearDeptSessionCookie = (res: Response) => clearCookie(res, DEPT_COOKIE);

// ---- Lockout Percobaan Token Jurusan di Server (5x gagal -> 5 menit) ------
interface LockoutEntry {
  failures: number;
  lockedUntil: number; // timestamp ms
}

const deptAttempts = new Map<string, LockoutEntry>();

// Bersihkan berkala
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of deptAttempts) {
    if (v.lockedUntil < now && v.failures === 0) deptAttempts.delete(k);
    else if (v.lockedUntil < now && now - v.lockedUntil > 600_000) deptAttempts.delete(k);
  }
}, 60_000).unref();

export function checkDeptLockout(ip: string, deptCode: string): { locked: boolean; retryAfterSec?: number } {
  const key = `${ip}:${deptCode.toUpperCase()}`;
  const now = Date.now();
  const entry = deptAttempts.get(key);
  if (entry) {
    if (entry.lockedUntil > now) {
      return { locked: true, retryAfterSec: Math.ceil((entry.lockedUntil - now) / 1000) };
    } else if (entry.lockedUntil > 0 && entry.lockedUntil <= now) {
      deptAttempts.delete(key);
    }
  }
  return { locked: false };
}

export function recordDeptFailure(ip: string, deptCode: string): { locked: boolean; attempts: number; retryAfterSec?: number } {
  const key = `${ip}:${deptCode.toUpperCase()}`;
  const now = Date.now();
  let entry = deptAttempts.get(key);
  if (!entry || (entry.lockedUntil > 0 && entry.lockedUntil <= now)) {
    entry = { failures: 0, lockedUntil: 0 };
  }
  entry.failures += 1;
  if (entry.failures >= 5) {
    entry.lockedUntil = now + 5 * 60_000; // 5 menit
    deptAttempts.set(key, entry);
    return { locked: true, attempts: entry.failures, retryAfterSec: 300 };
  }
  deptAttempts.set(key, entry);
  return { locked: false, attempts: entry.failures };
}

export function resetDeptFailure(ip: string, deptCode: string): void {
  const key = `${ip}:${deptCode.toUpperCase()}`;
  deptAttempts.delete(key);
}

/** Reset semua lockout IP untuk suatu kode jurusan tertentu (dipakai saat KPUM membuka kunci) */
export function resetDeptLockoutForDepartment(deptCode: string): void {
  const suffix = `:${deptCode.toUpperCase()}`;
  for (const k of deptAttempts.keys()) {
    if (k.endsWith(suffix)) {
      deptAttempts.delete(k);
    }
  }
}


