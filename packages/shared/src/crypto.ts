export const BASE58_ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

/**
 * Canonical message signed by both client and server for game submissions:
 * answer + session_id + user_id + timestamp
 */
export function buildCanonicalGamePayload(params: {
  answer: string;
  sessionId: string;
  userId: string;
  timestamp: number;
}): string {
  return `${params.answer}|${params.sessionId}|${params.userId}|${params.timestamp}`;
}

export function isValidBase58Code(code: string): boolean {
  if (code.length !== 8) return false;
  for (const ch of code) {
    if (!BASE58_ALPHABET.includes(ch)) return false;
  }
  return true;
}
