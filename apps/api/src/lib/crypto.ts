import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { BASE58_ALPHABET, buildCanonicalGamePayload } from '@duozen/shared';
import { env } from '../config/env.js';

const MASTER_KEY_BUFFER = Buffer.from(
  env.MASTER_ENCRYPTION_KEY.length === 64 && /^[a-f0-9]+$/i.test(env.MASTER_ENCRYPTION_KEY)
    ? env.MASTER_ENCRYPTION_KEY
    : crypto.createHash('sha256').update(env.MASTER_ENCRYPTION_KEY).digest('hex'),
  'hex'
);

/**
 * Derives a unique 256-bit AES-GCM key per game session using HKDF-SHA256.
 */
export function deriveSessionAesKey(sessionId: string, sessionKeySalt: string): Buffer {
  const derived = crypto.hkdfSync(
    'sha256',
    MASTER_KEY_BUFFER,
    Buffer.from(sessionKeySalt, 'utf8'),
    Buffer.from(`duozen:session:${sessionId}`, 'utf8'),
    32
  );
  return Buffer.from(derived);
}

/**
 * Encrypts a game answer using per-session AES-256-GCM.
 * Format: v1:<iv_b64>:<tag_b64>:<ciphertext_b64>
 */
export function encryptSessionAnswer(
  plaintext: string,
  sessionId: string,
  sessionKeySalt: string
): string {
  const key = deriveSessionAesKey(sessionId, sessionKeySalt);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(sessionId, 'utf8'));
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('base64')}:${tag.toString('base64')}:${encrypted.toString('base64')}`;
}

export function decryptSessionAnswer(
  payload: string,
  sessionId: string,
  sessionKeySalt: string
): string {
  const parts = payload.split(':');
  if (parts.length !== 4 || parts[0] !== 'v1') {
    throw new Error('Unsupported encrypted answer format');
  }
  const [, ivB64, tagB64, ctB64] = parts;
  if (!ivB64 || !tagB64 || !ctB64) {
    throw new Error('Malformed encrypted answer payload');
  }
  const key = deriveSessionAesKey(sessionId, sessionKeySalt);
  const iv = Buffer.from(ivB64, 'base64');
  const tag = Buffer.from(tagB64, 'base64');
  const ciphertext = Buffer.from(ctB64, 'base64');

  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAAD(Buffer.from(sessionId, 'utf8'));
  decipher.setAuthTag(tag);
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return decrypted.toString('utf8');
}

export function deriveUserHmacKey(userId: string, secret: string = env.HMAC_SECRET): string {
  return crypto
    .createHmac('sha256', secret)
    .update(`duozen:hmac-key:${userId}`, 'utf8')
    .digest('hex');
}

export function computeSubmissionHmac(
  params: {
    answer: string;
    sessionId: string;
    userId: string;
    timestamp: number;
  },
  secret: string = env.HMAC_SECRET
): string {
  const userKey = deriveUserHmacKey(params.userId, secret);
  const message = buildCanonicalGamePayload(params);
  return crypto.createHmac('sha256', userKey).update(message, 'utf8').digest('hex');
}

export function verifySubmissionHmac(
  params: {
    answer: string;
    sessionId: string;
    userId: string;
    timestamp: number;
    hmac: string;
  },
  maxSkewMs: number = 5 * 60 * 1000,
  secret: string = env.HMAC_SECRET
): { valid: boolean; reason?: string } {
  const now = Date.now();
  if (Math.abs(now - params.timestamp) > maxSkewMs) {
    return { valid: false, reason: 'Submission timestamp expired' };
  }

  const expectedHex = computeSubmissionHmac(params, secret);
  const expected = Buffer.from(expectedHex, 'hex');
  const provided = Buffer.from(params.hmac.toLowerCase(), 'hex');

  if (expected.length !== provided.length) {
    return { valid: false, reason: 'Invalid HMAC signature length' };
  }
  if (!crypto.timingSafeEqual(expected, provided)) {
    return { valid: false, reason: 'HMAC signature mismatch' };
  }
  return { valid: true };
}

export function hashSensitiveValue(value: string): string {
  return crypto
    .createHmac('sha256', env.IP_HASH_SALT)
    .update(value, 'utf8')
    .digest('hex');
}

export function generateBase58Code(length: number = 8): string {
  const bytes = crypto.randomBytes(length * 2);
  let code = '';
  for (let i = 0; i < bytes.length && code.length < length; i++) {
    const byte = bytes[i]!;
    // Rejection sampling to avoid modulo bias (58 * 4 = 232)
    if (byte < 232) {
      code += BASE58_ALPHABET[byte % 58];
    }
  }
  while (code.length < length) {
    const extra = crypto.randomBytes(1)[0]!;
    if (extra < 232) code += BASE58_ALPHABET[extra % 58];
  }
  return code;
}

export interface AccessTokenClaims {
  sub: string;
  email: string;
  fp: string;
  isAdmin: boolean;
  admin2fa?: boolean;
  type: 'access';
}

export interface RefreshTokenClaims {
  sub: string;
  jti: string;
  fid: string;
  fp: string;
  type: 'refresh';
}

export function signAccessToken(claims: Omit<AccessTokenClaims, 'type'>): string {
  return jwt.sign({ ...claims, type: 'access' }, env.JWT_ACCESS_SECRET, {
    algorithm: 'HS512',
    expiresIn: '15m',
  });
}

export function verifyAccessToken(token: string): AccessTokenClaims {
  const decoded = jwt.verify(token, env.JWT_ACCESS_SECRET, {
    algorithms: ['HS512'],
  }) as AccessTokenClaims;
  if (decoded.type !== 'access') throw new Error('Invalid token type');
  return decoded;
}

export function signRefreshToken(claims: Omit<RefreshTokenClaims, 'type'>): string {
  return jwt.sign({ ...claims, type: 'refresh' }, env.JWT_REFRESH_SECRET, {
    algorithm: 'HS512',
    expiresIn: '7d',
  });
}

export function verifyRefreshToken(token: string): RefreshTokenClaims {
  const decoded = jwt.verify(token, env.JWT_REFRESH_SECRET, {
    algorithms: ['HS512'],
  }) as RefreshTokenClaims;
  if (decoded.type !== 'refresh') throw new Error('Invalid token type');
  return decoded;
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token, 'utf8').digest('hex');
}
