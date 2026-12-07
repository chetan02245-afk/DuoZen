import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { DuoConnectionDTO, UserPreferences, UserProfile } from '@duozen/shared';
import {
  apiFetch,
  clearSessionCredentials,
  setSessionCredentials,
} from '../lib/api';
import { getDeviceFingerprint } from '../lib/crypto';
import {
  firebaseLoginEmail,
  firebaseLoginGoogle,
  firebaseLogout,
  firebaseRegisterEmail,
  isFirebaseConfigured,
  requestFcmToken,
} from '../lib/firebase';
import { connectSocket, disconnectSocket } from '../lib/socket';
import { useToast } from './ToastContext';

interface AuthContextValue {
  user: UserProfile | null;
  duo: DuoConnectionDTO | null;
  loading: boolean;
  refreshDuo: () => Promise<void>;
  refreshMe: () => Promise<void>;
  registerWithEmail: (params: {
    email: string;
    password: string;
    displayName: string;
  }) => Promise<void>;
  loginWithEmail: (email: string, password: string) => Promise<void>;
  loginWithGoogle: () => Promise<void>;
  logout: () => Promise<void>;
  updatePreferences: (prefs: Partial<UserPreferences>) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [duo, setDuo] = useState<DuoConnectionDTO | null>(null);
  const [loading, setLoading] = useState(true);
  const { pushToast } = useToast();

  const applyTheme = useCallback((theme?: string) => {
    if (theme) {
      document.documentElement.setAttribute('data-theme', theme);
    }
  }, []);

  const refreshDuo = useCallback(async () => {
    const res = await apiFetch<{ duo: DuoConnectionDTO | null }>('/api/duo/current');
    setDuo(res.duo);
  }, []);

  const refreshMe = useCallback(async () => {
    const me = await apiFetch<{ user: UserProfile; hmacKey: string }>('/api/auth/me');
    setUser(me.user);
    applyTheme(me.user.preferences.theme);
  }, [applyTheme]);

  const attachSocketListeners = useCallback(() => {
    const sock = connectSocket();
    if (!sock) return;

    sock.off('presence:update');
    sock.off('duo:connected');
    sock.off('duo:blocked');
    sock.off('reaction:burst');

    sock.on('presence:update', (payload: { userId: string; status: 'online' | 'offline' }) => {
      setDuo((prev) => {
        if (!prev || prev.partner.id !== payload.userId) return prev;
        return {
          ...prev,
          partner: { ...prev.partner, status: payload.status },
        };
      });
    });

    sock.on('duo:connected', async (payload: { partnerName: string }) => {
      pushToast('Duo Connected', `${payload.partnerName} joined your private space.`, 'match');
      await refreshDuo();
    });

    sock.on('duo:blocked', () => {
      setDuo(null);
      pushToast('Connection Closed', 'Shared history has been permanently wiped.', 'info');
    });

    sock.on('reaction:burst', (payload: { emoji: string; fromUserId: string }) => {
      setUser((current) => {
        if (current && payload.fromUserId !== current.id) {
          pushToast(`Partner reacted ${payload.emoji}`, undefined, 'match');
        }
        return current;
      });
    });
  }, [pushToast, refreshDuo]);

  // Initial silent session restore using HttpOnly refresh cookie
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const fp = await getDeviceFingerprint();
        const refreshed = await fetch('/api/auth/refresh', {
          method: 'POST',
          credentials: 'include',
          headers: { 'x-device-fingerprint': fp },
        });
        if (refreshed.ok) {
          const tokens = (await refreshed.json()) as { accessToken: string; hmacKey: string };
          setSessionCredentials(tokens.accessToken, tokens.hmacKey);
          const [me, duoRes] = await Promise.all([
            apiFetch<{ user: UserProfile }>('/api/auth/me'),
            apiFetch<{ duo: DuoConnectionDTO | null }>('/api/duo/current'),
          ]);
          if (active) {
            setUser(me.user);
            setDuo(duoRes.duo);
            applyTheme(me.user.preferences.theme);
            attachSocketListeners();
          }
        }
      } catch {
        // No active session yet
      } finally {
        if (active) setLoading(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [applyTheme, attachSocketListeners]);

  const completeLoginWithFirebaseToken = useCallback(
    async (firebaseIdToken: string) => {
      const fp = await getDeviceFingerprint();
      const fcmToken = await requestFcmToken();
      const res = await apiFetch<{ accessToken: string; hmacKey: string; user: UserProfile }>(
        '/api/auth/login',
        {
          method: 'POST',
          skipAuthRefresh: true,
          body: JSON.stringify({
            firebaseIdToken,
            deviceFingerprint: fp,
            fcmToken,
          }),
        }
      );
      setSessionCredentials(res.accessToken, res.hmacKey);
      setUser(res.user);
      applyTheme(res.user.preferences.theme);
      await refreshDuo();
      attachSocketListeners();
    },
    [applyTheme, attachSocketListeners, refreshDuo]
  );

  const registerWithEmail = useCallback(
    async (params: { email: string; password: string; displayName: string }) => {
      const fp = await getDeviceFingerprint();
      if (!isFirebaseConfigured()) {
        const res = await apiFetch<{ accessToken: string; hmacKey: string; user: UserProfile }>(
          '/api/auth/local-register',
          {
            method: 'POST',
            skipAuthRefresh: true,
            body: JSON.stringify({
              email: params.email,
              password: params.password,
              displayName: params.displayName,
              deviceFingerprint: fp,
              lang: 'en',
            }),
          }
        );
        setSessionCredentials(res.accessToken, res.hmacKey);
        setUser(res.user);
        applyTheme(res.user.preferences.theme);
        await refreshDuo();
        attachSocketListeners();
        pushToast('Welcome to DuoZen', 'Account created! Invite your person to connect.', 'success');
        return;
      }

      const firebaseIdToken = await firebaseRegisterEmail(params.email, params.password);
      const res = await apiFetch<{ accessToken: string; hmacKey: string; user: UserProfile }>(
        '/api/auth/register',
        {
          method: 'POST',
          skipAuthRefresh: true,
          body: JSON.stringify({
            firebaseIdToken,
            displayName: params.displayName,
            deviceFingerprint: fp,
            lang: 'en',
          }),
        }
      );
      setSessionCredentials(res.accessToken, res.hmacKey);
      setUser(res.user);
      applyTheme(res.user.preferences.theme);
      await refreshDuo();
      attachSocketListeners();
      pushToast('Welcome to DuoZen', 'Verification email sent. Invite your person!', 'success');
    },
    [applyTheme, attachSocketListeners, pushToast, refreshDuo]
  );

  const loginWithEmail = useCallback(
    async (email: string, password: string) => {
      if (!isFirebaseConfigured()) {
        const fp = await getDeviceFingerprint();
        const res = await apiFetch<{ accessToken: string; hmacKey: string; user: UserProfile }>(
          '/api/auth/local-login',
          {
            method: 'POST',
            skipAuthRefresh: true,
            body: JSON.stringify({
              email,
              password,
              deviceFingerprint: fp,
            }),
          }
        );
        setSessionCredentials(res.accessToken, res.hmacKey);
        setUser(res.user);
        applyTheme(res.user.preferences.theme);
        await refreshDuo();
        attachSocketListeners();
        return;
      }

      const token = await firebaseLoginEmail(email, password);
      await completeLoginWithFirebaseToken(token);
    },
    [applyTheme, attachSocketListeners, completeLoginWithFirebaseToken, refreshDuo]
  );

  const loginWithGoogle = useCallback(async () => {
    const token = await firebaseLoginGoogle();
    await completeLoginWithFirebaseToken(token);
  }, [completeLoginWithFirebaseToken]);

  const logout = useCallback(async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    await firebaseLogout();
    disconnectSocket();
    clearSessionCredentials();
    setUser(null);
    setDuo(null);
  }, []);

  const updatePreferences = useCallback(
    async (prefs: Partial<UserPreferences>) => {
      const res = await apiFetch<{ preferences: UserPreferences }>('/api/auth/preferences', {
        method: 'PATCH',
        body: JSON.stringify(prefs),
      });
      setUser((prev) => (prev ? { ...prev, preferences: res.preferences } : prev));
      applyTheme(res.preferences.theme);
    },
    [applyTheme]
  );

  return (
    <AuthContext.Provider
      value={{
        user,
        duo,
        loading,
        refreshDuo,
        refreshMe,
        registerWithEmail,
        loginWithEmail,
        loginWithGoogle,
        logout,
        updatePreferences,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
