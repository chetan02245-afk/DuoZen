import { getDeviceFingerprint } from './crypto';

const API_BASE = (import.meta.env.VITE_API_URL as string | undefined) ?? '';

// Kept strictly in memory (not localStorage) to prevent XSS token scraping
let accessToken: string | null = null;
let hmacKeyHex: string | null = null;

export function setSessionCredentials(token: string, hmacKey: string): void {
  accessToken = token;
  hmacKeyHex = hmacKey;
}

export function clearSessionCredentials(): void {
  accessToken = null;
  hmacKeyHex = null;
}

export function getAccessToken(): string | null {
  return accessToken;
}

export function getHmacKeyHex(): string | null {
  return hmacKeyHex;
}

export class ApiError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function tryRefreshSession(): Promise<boolean> {
  try {
    const fp = await getDeviceFingerprint();
    const res = await fetch(`${API_BASE}/api/auth/refresh`, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'x-device-fingerprint': fp,
      },
    });
    if (!res.ok) return false;
    const data = (await res.json()) as { accessToken: string; hmacKey: string };
    setSessionCredentials(data.accessToken, data.hmacKey);
    return true;
  } catch {
    return false;
  }
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit & { skipAuthRefresh?: boolean } = {}
): Promise<T> {
  const fp = await getDeviceFingerprint();
  const headers = new Headers(options.headers);
  headers.set('x-device-fingerprint', fp);
  if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (accessToken) {
    headers.set('Authorization', `Bearer ${accessToken}`);
  }

  let res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
    credentials: 'include',
  });

  if (res.status === 401 && !options.skipAuthRefresh && path !== '/api/auth/refresh') {
    const refreshed = await tryRefreshSession();
    if (refreshed && accessToken) {
      headers.set('Authorization', `Bearer ${accessToken}`);
      res = await fetch(`${API_BASE}${path}`, {
        ...options,
        headers,
        credentials: 'include',
      });
    }
  }

  const data = (await res.json().catch(() => ({}))) as { error?: string; code?: string };
  if (!res.ok) {
    throw new ApiError(data.error ?? `Request failed (${res.status})`, res.status, data.code);
  }
  return data as T;
}
