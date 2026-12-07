import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeServerTextSimilarity,
  getKnowMeBetterRole,
} from '../services/gameEngine.js';

test('Know Me Better switches subject and predictor roles after question 5', () => {
  const u1 = 'user-1';
  const u2 = 'user-2';
  for (let i = 0; i < 5; i++) {
    assert.deepEqual(getKnowMeBetterRole(i, u1, u2), {
      subjectUserId: u1,
      predictorUserId: u2,
    });
  }
  for (let i = 5; i < 10; i++) {
    assert.deepEqual(getKnowMeBetterRole(i, u1, u2), {
      subjectUserId: u2,
      predictorUserId: u1,
    });
  }
});

test('Server similarity scores exact, close, and unrelated answers accurately', () => {
  assert.equal(computeServerTextSimilarity('Mountain cabin', 'Mountain cabin'), 100);
  const close = computeServerTextSimilarity('quiet mountain cabin', 'mountain cabin retreat');
  const far = computeServerTextSimilarity('iced matcha latte', 'skydiving in dubai');
  assert.ok(close >= 45, `Expected close similarity >= 45, got ${close}`);
  assert.ok(far < 25, `Expected unrelated similarity < 25, got ${far}`);
});
