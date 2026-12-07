import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { Lock, Mail, Sparkles, UserCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { isFirebaseConfigured } from '../lib/firebase';

export function AuthView() {
  const { loginWithEmail, registerWithEmail, loginWithGoogle } = useAuth();
  const { pushToast } = useToast();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [busy, setBusy] = useState(false);

  const firebaseReady = isFirebaseConfigured();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      if (mode === 'register') {
        await registerWithEmail({ email, password, displayName });
      } else {
        await loginWithEmail(email, password);
      }
    } catch (err) {
      pushToast(
        'Authentication Error',
        err instanceof Error ? err.message : 'Unable to sign in',
        'error'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleGoogle = async () => {
    setBusy(true);
    try {
      await loginWithGoogle();
    } catch (err) {
      pushToast(
        'Google Sign-In Failed',
        err instanceof Error ? err.message : 'Unable to complete Google sign-in',
        'error'
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-dvh items-center justify-center bg-[var(--dz-bg)] px-4 py-10">
      <motion.div
        initial={{ opacity: 0, y: 18 }}
        animate={{ opacity: 1, y: 0 }}
        className="w-full max-w-md rounded-3xl border border-[var(--dz-border)] bg-[var(--dz-surface)]/95 p-7 shadow-[0_24px_80px_rgba(15,15,21,0.85)] backdrop-blur-xl"
      >
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-[#9d4edd] to-[#ff79c6] font-heading text-lg font-bold text-white shadow-lg">
            DZ
          </div>
          <div>
            <h1 className="font-heading text-2xl font-bold text-[var(--dz-text)]">DuoZen</h1>
            <p className="text-xs text-[var(--dz-muted)]">
              Private, real-time space for two people.
            </p>
          </div>
        </div>

        {!firebaseReady ? (
          <div className="mt-5 rounded-2xl border border-[#c77dff]/35 bg-[#9d4edd]/10 p-3.5 text-xs text-[#e0def4]">
            <span className="font-semibold text-[#c77dff]">Local Dev Mode Active:</span> Sign up or sign in with email & password. Open a second browser/incognito window to test real-time two-user play.
          </div>
        ) : null}

        <div className="mt-6 grid grid-cols-2 rounded-2xl bg-[var(--dz-surface-2)] p-1">
          <button
            type="button"
            onClick={() => setMode('login')}
            className={`rounded-xl py-2 text-xs font-semibold transition ${
              mode === 'login'
                ? 'bg-[#9d4edd] text-white shadow'
                : 'text-[var(--dz-muted)] hover:text-[var(--dz-text)]'
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => setMode('register')}
            className={`rounded-xl py-2 text-xs font-semibold transition ${
              mode === 'register'
                ? 'bg-[#9d4edd] text-white shadow'
                : 'text-[var(--dz-muted)] hover:text-[var(--dz-text)]'
            }`}
          >
            Create Account
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          {mode === 'register' ? (
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--dz-muted)]">
                Display Name (3–20 chars)
              </label>
              <div className="flex items-center gap-2 rounded-2xl border border-[var(--dz-border)] bg-[var(--dz-bg)]/60 px-3.5 py-2.5">
                <UserCheck className="h-4 w-4 text-[#c77dff]" />
                <input
                  type="text"
                  required
                  minLength={3}
                  maxLength={20}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Alex"
                  className="w-full bg-transparent text-sm outline-none placeholder:text-[var(--dz-muted)]/60"
                />
              </div>
            </div>
          ) : null}

          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--dz-muted)]">
              Email Address
            </label>
            <div className="flex items-center gap-2 rounded-2xl border border-[var(--dz-border)] bg-[var(--dz-bg)]/60 px-3.5 py-2.5">
              <Mail className="h-4 w-4 text-[#c77dff]" />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full bg-transparent text-sm outline-none placeholder:text-[var(--dz-muted)]/60"
              />
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--dz-muted)]">
              Password
            </label>
            <div className="flex items-center gap-2 rounded-2xl border border-[var(--dz-border)] bg-[var(--dz-bg)]/60 px-3.5 py-2.5">
              <Lock className="h-4 w-4 text-[#c77dff]" />
              <input
                type="password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full bg-transparent text-sm outline-none placeholder:text-[var(--dz-muted)]/60"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={busy}
            className="flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-[#9d4edd] via-[#c77dff] to-[#ff79c6] py-3 text-sm font-semibold text-white shadow-[0_8px_30px_rgba(157,78,221,0.35)] transition hover:opacity-95 disabled:opacity-50"
          >
            <Sparkles className="h-4 w-4" />
            <span>{busy ? 'Authenticating...' : mode === 'register' ? 'Join DuoZen' : 'Enter Space'}</span>
          </button>
        </form>

        {firebaseReady ? (
          <>
            <div className="my-5 flex items-center gap-3 text-xs text-[var(--dz-muted)]">
              <div className="h-px flex-1 bg-[var(--dz-border)]" />
              <span>or</span>
              <div className="h-px flex-1 bg-[var(--dz-border)]" />
            </div>

            <button
              type="button"
              disabled={busy}
              onClick={handleGoogle}
              className="flex w-full items-center justify-center gap-2 rounded-2xl border border-[var(--dz-border)] bg-[var(--dz-surface-2)] py-2.5 text-sm font-medium text-[var(--dz-text)] transition hover:border-[#c77dff]/50 disabled:opacity-50"
            >
              <span>Continue with Google</span>
            </button>
          </>
        ) : null}
      </motion.div>
    </div>
  );
}
