import * as tf from '@tensorflow/tfjs-core';
import '@tensorflow/tfjs-backend-cpu';

const VECTOR_DIM = 256;

function hashTrigram(trigram: string): number {
  let hash = 2166136261;
  for (let i = 0; i < trigram.length; i++) {
    hash ^= trigram.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash) % VECTOR_DIM;
}

function textToFeatureArray(text: string): Float32Array {
  const clean = ` ${text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()} `;
  const vec = new Float32Array(VECTOR_DIM);
  if (clean.trim().length === 0) return vec;

  for (let i = 0; i <= clean.length - 3; i++) {
    const tri = clean.slice(i, i + 3);
    const idx = hashTrigram(tri);
    vec[idx] = (vec[idx] ?? 0) + 1;
  }
  for (const word of clean.trim().split(' ')) {
    if (word.length > 1) {
      const idx = hashTrigram(`w:${word}`);
      vec[idx] = (vec[idx] ?? 0) + 2;
    }
  }
  return vec;
}

/**
 * Computes a 0-100 fuzzy semantic similarity score using TensorFlow.js cosine similarity.
 */
export function computeTfSimilarityScore(expected: string, predicted: string): number {
  const aNorm = expected.trim().toLowerCase();
  const bNorm = predicted.trim().toLowerCase();
  if (!aNorm || !bNorm) return 0;
  if (aNorm === bNorm) return 100;

  return tf.tidy(() => {
    const tA = tf.tensor1d(textToFeatureArray(aNorm));
    const tB = tf.tensor1d(textToFeatureArray(bNorm));
    const normA = tf.norm(tA);
    const normB = tf.norm(tB);
    const denom = tf.mul(normA, normB);
    const denomVal = denom.dataSync()[0] ?? 0;
    if (denomVal === 0) return 0;

    const cosine = tf.div(tf.dot(tA, tB), denom).dataSync()[0] ?? 0;
    return Math.round(Math.max(0, Math.min(100, cosine * 100)));
  });
}
