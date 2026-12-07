import { buildCanonicalGamePayload } from '@duozen/shared';

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

let cachedFingerprint: string | null = null;

/**
 * Generates a deterministic per-device SHA-256 fingerprint using WebCrypto.
 * Persists only the non-sensitive device identifier seed, never game answers.
 */
export async function getDeviceFingerprint(): Promise<string> {
  if (cachedFingerprint) return cachedFingerprint;

  let seed = window.localStorage.getItem('duozen_device_seed');
  if (!seed) {
    const randomBytes = new Uint8Array(16);
    crypto.getRandomValues(randomBytes);
    seed = bytesToHex(randomBytes);
    window.localStorage.setItem('duozen_device_seed', seed);
  }

  const raw = [
    seed,
    navigator.userAgent,
    navigator.language,
    Intl.DateTimeFormat().resolvedOptions().timeZone,
    `${screen.width}x${screen.height}`,
  ].join('|');

  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw));
  cachedFingerprint = bytesToHex(new Uint8Array(digest));
  return cachedFingerprint;
}

export async function signGameSubmission(params: {
  answer: string;
  sessionId: string;
  userId: string;
  timestamp: number;
  hmacKeyHex: string;
}): Promise<string> {
  const encoder = new TextEncoder();
  const keyData = encoder.encode(params.hmacKeyHex);
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    keyData,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );

  const canonical = buildCanonicalGamePayload({
    answer: params.answer,
    sessionId: params.sessionId,
    userId: params.userId,
    timestamp: params.timestamp,
  });

  const signature = await crypto.subtle.sign('HMAC', cryptoKey, encoder.encode(canonical));
  return bytesToHex(new Uint8Array(signature));
}
