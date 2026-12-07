import test from 'node:test';
import assert from 'node:assert/strict';
import { computeTfSimilarityScore } from './tfSimilarity.js';

test('TF.js cosine similarity scores exact, semantic-close, and unrelated strings', () => {
  assert.equal(computeTfSimilarityScore('Mountain cabin', 'Mountain cabin'), 100);
  const close = computeTfSimilarityScore('quiet mountain cabin', 'mountain cabin');
  const unrelated = computeTfSimilarityScore('mountain cabin', 'sushi dinner downtown');
  assert.ok(close >= 70, `Expected close TF.js score >= 70, got ${close}`);
  assert.ok(unrelated < 35, `Expected unrelated TF.js score < 35, got ${unrelated}`);
});
