import test from 'node:test';
import assert from 'node:assert/strict';
import { isValidBase58Code } from '@duozen/shared';
import {
  computeSubmissionHmac,
  decryptSessionAnswer,
  encryptSessionAnswer,
  generateBase58Code,
  signAccessToken,
  verifyAccessToken,
  verifySubmissionHmac,
} from './crypto.js';

test('AES-256-GCM per-session encryption isolates sessions and detects tampering', () => {
  const sessionA = '11111111-1111-4111-8111-111111111111';
  const sessionB = '22222222-2222-4222-8222-222222222222';
  const salt = 'a1b2c3d4e5f6';
  const plaintext = 'Late night walk by the ocean';

  const cipher = encryptSessionAnswer(plaintext, sessionA, salt);
  assert.notEqual(cipher.includes(plaintext), true);
  assert.equal(decryptSessionAnswer(cipher, sessionA, salt), plaintext);

  // Decrypting under a different session ID must fail AAD + key derivation
  assert.throws(() => decryptSessionAnswer(cipher, sessionB, salt));

  // Tampering with ciphertext must fail GCM auth tag check
  const parts = cipher.split(':');
  parts[3] = Buffer.from('tampered').toString('base64');
  assert.throws(() => decryptSessionAnswer(parts.join(':'), sessionA, salt));
});

test('HMAC submission signing accepts valid payload and rejects tampered answer or timestamp', () => {
  const sessionId = '11111111-1111-4111-8111-111111111111';
  const userId = '33333333-3333-4333-8333-333333333333';
  const timestamp = Date.now();
  const answer = 'Mountains';

  const hmac = computeSubmissionHmac({ answer, sessionId, userId, timestamp });
  assert.equal(
    verifySubmissionHmac({ answer, sessionId, userId, timestamp, hmac }).valid,
    true
  );

  // Tamper with answer
  const tampered = verifySubmissionHmac({
    answer: 'Ocean Coast',
    sessionId,
    userId,
    timestamp,
    hmac,
  });
  assert.equal(tampered.valid, false);

  // Expired timestamp (10 minutes ago)
  const expired = verifySubmissionHmac({
    answer,
    sessionId,
    userId,
    timestamp: timestamp - 10 * 60 * 1000,
    hmac,
  });
  assert.equal(expired.valid, false);
});

test('HS512 JWT access token roundtrip preserves claims', () => {
  const token = signAccessToken({
    sub: 'user-123',
    email: 'alex@duozen.com',
    fp: 'fp-hash',
    isAdmin: false,
  });
  const decoded = verifyAccessToken(token);
  assert.equal(decoded.sub, 'user-123');
  assert.equal(decoded.email, 'alex@duozen.com');
  assert.equal(decoded.type, 'access');
});

test('Base58 generator produces valid 8-character codes', () => {
  for (let i = 0; i < 20; i++) {
    const code = generateBase58Code(8);
    assert.equal(isValidBase58Code(code), true);
  }
});
