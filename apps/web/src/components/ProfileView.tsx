import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { AlertTriangle, Bell, Camera, Globe, LogOut, Palette, ShieldBan } from 'lucide-react';
import type { LanguagePreference, ThemePreference } from '@duozen/shared';
import { apiFetch } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';

const THEMES: { id: ThemePreference; label: string }[] = [
  { id: 'dark', label: 'Midnight' },
  { id: 'light', label: 'Soft Light' },
  { id: 'neon', label: 'Neon' },
  { id: 'ocean', label: 'Ocean' },
];

export function ProfileView() {
  const { user, duo, updatePreferences, refreshDuo, refreshMe, logout } = useAuth();
  const { pushToast } = useToast();
  const [confirmBlock, setConfirmBlock] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [blocking, setBlocking] = useState(false);

  if (!user) return null;

  const handleAvatarChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const { uploadUrl, objectKey } = await apiFetch<{
        uploadUrl: string;
        objectKey: string;
      }>('/api/auth/avatar-upload-url', {
        method: 'POST',
        body: JSON.stringify({
          contentType: file.type,
          contentLength: file.size,
        }),
      });

      const putRes = await fetch(uploadUrl, {
        method: 'PUT',
        headers: { 'Content-Type': file.type },
        body: file,
      });
      if (!putRes.ok) throw new Error('Failed to upload image to private R2 storage');

      await apiFetch('/api/auth/avatar-confirm', {
        method: 'POST',
        body: JSON.stringify({ objectKey }),
      });
      await refreshMe();
      pushToast('Avatar Updated', 'Encrypted & stored privately on Cloudflare R2.', 'success');
    } catch (err) {
      pushToast('Upload Error', err instanceof Error ? err.message : 'Unable to upload avatar', 'error');
    } finally {
      setUploading(false);
    }
  };

  const handleBlockDuo = async () => {
    if (!duo) return;
    setBlocking(true);
    try {
      await apiFetch('/api/duo/block', {
        method: 'POST',
        body: JSON.stringify({ duoId: duo.id }),
      });
      setConfirmBlock(false);
      await refreshDuo();
      pushToast('Blocked & Wiped', 'All shared sessions and answers were permanently deleted.', 'info');
    } catch (err) {
      pushToast('Block Error', err instanceof Error ? err.message : 'Unable to block connection', 'error');
    } finally {
      setBlocking(false);
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      className="space-y-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-[var(--dz-border)] bg-[var(--dz-surface)] p-6">
        <div className="flex items-center gap-4">
          <div className="relative h-16 w-16 overflow-hidden rounded-2xl bg-gradient-to-br from-[#9d4edd] to-[#ff79c6]">
            {user.profilePicUrl ? (
              <img
                src={user.profilePicUrl}
                alt={user.displayName}
                className="h-full w-full object-cover"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center font-heading text-2xl font-bold text-white">
                {user.displayName[0]?.toUpperCase()}
              </div>
            )}
          </div>
          <div>
            <h1 className="font-heading text-2xl font-bold">{user.displayName}</h1>
            <p className="text-xs text-[var(--dz-muted)]">{user.email}</p>
            <label className="mt-2 inline-flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-[#c77dff] hover:underline">
              <Camera className="h-3.5 w-3.5" />
              <span>{uploading ? 'Uploading to R2...' : 'Change Private Avatar'}</span>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={handleAvatarChange}
                className="hidden"
              />
            </label>
          </div>
        </div>

        <button
          type="button"
          onClick={logout}
          className="inline-flex items-center gap-2 rounded-2xl border border-[var(--dz-border)] bg-[var(--dz-surface-2)] px-4 py-2.5 text-xs font-semibold hover:border-rose-500/50"
        >
          <LogOut className="h-4 w-4" />
          <span>Sign Out</span>
        </button>
      </div>

      {/* Preferences */}
      <div className="space-y-5 rounded-3xl border border-[var(--dz-border)] bg-[var(--dz-surface)] p-6">
        <div>
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Palette className="h-4 w-4 text-[#c77dff]" />
            <span>Atmosphere Theme</span>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            {THEMES.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => updatePreferences({ theme: t.id })}
                className={`rounded-xl px-4 py-2 text-xs font-semibold transition ${
                  user.preferences.theme === t.id
                    ? 'bg-[#9d4edd] text-white'
                    : 'bg-[var(--dz-surface-2)] text-[var(--dz-muted)]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 border-t border-[var(--dz-border)] pt-4">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Globe className="h-4 w-4 text-[#c77dff]" />
            <span>Language</span>
          </div>
          <select
            value={user.preferences.lang}
            onChange={(e) =>
              updatePreferences({ lang: e.target.value as LanguagePreference })
            }
            className="rounded-xl border border-[var(--dz-border)] bg-[var(--dz-surface-2)] px-3 py-2 text-xs font-semibold outline-none"
          >
            <option value="en">English</option>
            <option value="hi">हिन्दी (Hindi)</option>
          </select>
        </div>

        <div className="flex items-center justify-between border-t border-[var(--dz-border)] pt-4">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Bell className="h-4 w-4 text-[#c77dff]" />
            <span>Daily Drop & Reveal Push Notifications</span>
          </div>
          <button
            type="button"
            onClick={() => updatePreferences({ notif: !user.preferences.notif })}
            className={`rounded-full px-4 py-1.5 text-xs font-semibold ${
              user.preferences.notif
                ? 'bg-emerald-500/20 text-emerald-300'
                : 'bg-[var(--dz-surface-2)] text-[var(--dz-muted)]'
            }`}
          >
            {user.preferences.notif ? 'Enabled' : 'Paused'}
          </button>
        </div>
      </div>

      {/* Safety & Block Wipe */}
      {duo ? (
        <div className="rounded-3xl border border-rose-500/30 bg-rose-950/20 p-6">
          <div className="flex items-center gap-2 text-sm font-semibold text-rose-300">
            <ShieldBan className="h-4 w-4" />
            <span>Privacy & Safety Controls</span>
          </div>
          <p className="mt-1 text-xs text-[var(--dz-muted)]">
            Blocking permanently closes this duo connection and immediately erases all shared game sessions and encrypted answers.
          </p>

          {!confirmBlock ? (
            <button
              type="button"
              onClick={() => setConfirmBlock(true)}
              data-testid="block-duo-trigger"
              className="mt-4 rounded-2xl border border-rose-500/40 bg-rose-500/15 px-4 py-2 text-xs font-semibold text-rose-200 hover:bg-rose-500/25"
            >
              Block & Wipe Shared Data
            </button>
          ) : (
            <div className="mt-4 flex flex-wrap items-center gap-3 rounded-2xl border border-rose-500/50 bg-rose-950/60 p-4">
              <AlertTriangle className="h-5 w-5 text-rose-400" />
              <span className="text-xs font-medium text-rose-100">
                This cannot be undone. Confirm permanent wipe?
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={blocking}
                  onClick={handleBlockDuo}
                  data-testid="confirm-block-btn"
                  className="rounded-xl bg-rose-600 px-3.5 py-1.5 text-xs font-semibold text-white"
                >
                  {blocking ? 'Wiping...' : 'Confirm Wipe'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmBlock(false)}
                  className="rounded-xl bg-white/10 px-3.5 py-1.5 text-xs font-semibold"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      ) : null}
    </motion.div>
  );
}
