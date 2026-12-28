import crypto from 'node:crypto';
import { getDatabase } from '@netlify/database';

export function getDb() {
  return getDatabase();
}

export function readEnv(key) {
  if (typeof globalThis.Netlify !== 'undefined' && globalThis.Netlify?.env?.get) {
    const val = globalThis.Netlify.env.get(key);
    if (val) return val;
  }
  return process.env[key] || '';
}

export function normalizeIdentifier(value) {
  return String(value || '').trim().toLowerCase();
}

export function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(email || '').trim());
}

const COMMON_WEAK_PASSWORDS = new Set([
  'password',
  'password1',
  'password123',
  '12345678',
  '123456789',
  '1234567890',
  'qwerty123',
  'qwertyui',
  'admin123',
  'admin1234',
  'agrocare123',
  'irigasi123',
  'indonesia',
  'indonesia1',
  'bismillah1',
  'bismillah123',
  'rahasia123',
  'abc12345',
  'abcd1234',
  '11111111',
  '00000000',
]);

export function validatePasswordStrength(password, context = {}) {
  const pw = String(password || '');
  const pwLower = pw.toLowerCase();
  const pwAlphaNum = pwLower.replace(/[^a-z0-9]/g, '');

  if (pw.length < 8) {
    return { ok: false, message: 'Kata sandi minimal harus 8 karakter.' };
  }
  if (!/[a-z]/.test(pw) || !/[A-Z]/.test(pw)) {
    return {
      ok: false,
      message: 'Kata sandi wajib mengandung kombinasi huruf besar (A–Z) dan huruf kecil (a–z).',
    };
  }
  if (!/\d/.test(pw)) {
    return { ok: false, message: 'Kata sandi wajib mengandung minimal 1 angka (0–9).' };
  }
  if (COMMON_WEAK_PASSWORDS.has(pwLower) || COMMON_WEAK_PASSWORDS.has(pwAlphaNum)) {
    return {
      ok: false,
      message: 'Kata sandi terlalu umum dan mudah ditebak. Gunakan kombinasi yang lebih unik.',
    };
  }

  const cleanName = String(context.fullName || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
  if (cleanName.length >= 4 && pwAlphaNum.includes(cleanName)) {
    return { ok: false, message: 'Kata sandi tidak boleh sama atau mengandung nama lengkap Anda.' };
  }

  const cleanUser = String(context.username || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
  if (cleanUser.length >= 4 && pwAlphaNum.includes(cleanUser)) {
    return { ok: false, message: 'Kata sandi tidak boleh mengandung username Anda.' };
  }

  const emailLocal = String(context.email || '')
    .toLowerCase()
    .split('@')[0]
    .replace(/[^a-z0-9]/g, '');
  if (emailLocal.length >= 4 && pwAlphaNum.includes(emailLocal)) {
    return { ok: false, message: 'Kata sandi tidak boleh mengandung alamat email Anda.' };
  }

  return { ok: true, message: 'Kata sandi kuat.' };
}

export function generateOtpCode() {
  return String(crypto.randomInt(100000, 1000000));
}

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password, storedHash) {
  const parts = String(storedHash || '').split(':');
  if (parts.length !== 2) return false;
  const [salt, originalHex] = parts;
  const derivedBuf = crypto.scryptSync(password, salt, 64);
  const originalBuf = Buffer.from(originalHex, 'hex');
  if (derivedBuf.length !== originalBuf.length) return false;
  return crypto.timingSafeEqual(derivedBuf, originalBuf);
}

function getSessionSecret() {
  const secret = readEnv('SESSION_SECRET');
  if (!secret) {
    throw new Error('SESSION_SECRET belum dikonfigurasi.');
  }
  return secret;
}

/**
 * Create a signed HMAC-SHA256 session token valid for 7 days.
 */
export function createSessionToken(user) {
  const payload = {
    uid: Number(user.id),
    username: user.username,
    role: user.role || 'user',
    exp: Date.now() + 7 * 24 * 60 * 60 * 1000,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

/**
 * Verify session token signature and expiration. Returns payload or null.
 */
export function verifySessionToken(token) {
  try {
    const parts = String(token || '').split('.');
    if (parts.length !== 2) return null;
    const [encoded, providedSig] = parts;
    const expectedSig = crypto
      .createHmac('sha256', getSessionSecret())
      .update(encoded)
      .digest('base64url');

    const providedBuf = Buffer.from(providedSig, 'utf8');
    const expectedBuf = Buffer.from(expectedSig, 'utf8');
    if (providedBuf.length !== expectedBuf.length) return null;
    if (!crypto.timingSafeEqual(providedBuf, expectedBuf)) return null;

    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (!payload?.uid || !payload?.exp || Date.now() > payload.exp) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

export function extractBearerToken(req) {
  const header = req.headers?.get
    ? req.headers.get('authorization') || ''
    : req.headers?.authorization || '';
  const match = String(header).match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : '';
}

export function requireAuth(req) {
  const token = extractBearerToken(req);
  const payload = verifySessionToken(token);
  if (!payload) return null;
  return payload;
}

/**
 * Verifies bearer token AND checks in PostgreSQL that the user currently has role = 'admin'.
 */
export async function requireAdmin(req, db) {
  const auth = requireAuth(req);
  if (!auth) return { ok: false, status: 401, message: 'Sesi tidak valid. Silakan masuk kembali.' };

  const rows = await db.sql`
    SELECT id, full_name, email, username, role
    FROM users
    WHERE id = ${auth.uid}
    LIMIT 1
  `;
  const user = rows[0];
  if (!user) {
    return { ok: false, status: 401, message: 'Akun tidak ditemukan.' };
  }
  if (user.role !== 'admin') {
    return {
      ok: false,
      status: 403,
      message: 'Akses ditolak. Halaman ini hanya untuk akun Admin.',
    };
  }
  return { ok: true, user };
}
