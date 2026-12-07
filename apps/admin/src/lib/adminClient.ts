import { initializeApp, getApps } from 'firebase/app';
import { getAuth, signInWithEmailAndPassword } from 'firebase/auth';

const API_BASE = (import.meta.env.VITE_API_URL as string | undefined) ?? '';

let adminToken: string | null = null;

export function setAdminToken(token: string | null) {
  adminToken = token;
}

export function getAdminToken(): string | null {
  return adminToken;
}

export async function adminFirebaseLogin(email: string, password: string): Promise<string> {
  const cfg = {
    apiKey: import.meta.env.VITE_FIREBASE_API_KEY as string | undefined,
    authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN as string | undefined,
    projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID as string | undefined,
  };
  if (!cfg.apiKey || !cfg.authDomain || !cfg.projectId) {
    throw new Error('Firebase Admin client env vars are missing');
  }
  const app = getApps()[0] ?? initializeApp(cfg);
  const cred = await signInWithEmailAndPassword(getAuth(app), email, password);
  const idToken = await cred.user.getIdToken(true);

  const res = await fetch(`${API_BASE}/api/auth/login`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      firebaseIdToken: idToken,
      deviceFingerprint: `admin-console-${navigator.userAgent.slice(0, 64)}`,
    }),
  });
  const data = (await res.json()) as { accessToken?: string; error?: string };
  if (!res.ok || !data.accessToken) {
    throw new Error(data.error ?? 'Admin login failed');
  }
  adminToken = data.accessToken;
  return data.accessToken;
}

export async function adminFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (adminToken) {
    headers.set('Authorization', `Bearer ${adminToken}`);
  }
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers,
    credentials: 'include',
  });
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) {
    throw new Error(data.error ?? `Admin request failed (${res.status})`);
  }
  return data as T;
}
