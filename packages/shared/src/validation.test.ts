import test from 'node:test';
import assert from 'node:assert/strict';
import {
  acceptInviteSchema,
  buildCanonicalGamePayload,
  isValidBase58Code,
  submitGameAnswerSchema,
} from './index.js';

test('Base58 invite validation rejects ambiguous characters and accepts valid 8-char codes', () => {
  assert.equal(isValidBase58Code('2A9kLmNp'), true);
  assert.equal(isValidBase58Code('0OIl1234'), false); // 0, O, I, l are invalid Base58
  assert.equal(isValidBase58Code('short'), false);
  const parsed = acceptInviteSchema.safeParse({ code: '2A9kLmNp' });
  assert.equal(parsed.success, true);
});

test('Canonical HMAC payload builds deterministic format', () => {
  const payload = buildCanonicalGamePayload({
    answer: 'Mountains',
    sessionId: '11111111-1111-4111-8111-111111111111',
    userId: '22222222-2222-4222-8222-222222222222',
    timestamp: 1700000000000,
  });
  assert.equal(
    payload,
    'Mountains|11111111-1111-4111-8111-111111111111|22222222-2222-4222-8222-222222222222|1700000000000'
  );
});

test('Submit game answer schema enforces 64-char hex HMAC', () => {
  const bad = submitGameAnswerSchema.safeParse({
    sessionId: '11111111-1111-4111-8111-111111111111',
    questionId: 'tt_001',
    answer: 'Coffee',
    timestamp: Date.now(),
    hmac: 'not-a-hex-digest',
  });
  assert.equal(bad.success, false);
});
