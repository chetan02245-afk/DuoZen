import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Check, Copy, Link2, Sparkles, UserPlus } from 'lucide-react';
import type { ConnectionType, InvitationDTO } from '@duozen/shared';
import { apiFetch } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';

const CONNECTION_TYPES: { id: ConnectionType; label: string }[] = [
  { id: 'friends', label: 'Friends' },
  { id: 'best_friends', label: 'Best Friends' },
  { id: 'couples', label: 'Partners / Couples' },
  { id: 'siblings', label: 'Siblings' },
  { id: 'long_distance', label: 'Long Distance' },
  { id: 'other', label: 'Other Close Bond' },
];

export function InviteGate() {
  const { refreshDuo } = useAuth();
  const { pushToast } = useToast();
  const [connectionType, setConnectionType] = useState<ConnectionType>('friends');
  const [invite, setInvite] = useState<InvitationDTO | null>(null);
  const [codeInput, setCodeInput] = useState('');
  const [invitePreview, setInvitePreview] = useState<{
    valid: boolean;
    creator: { displayName: string };
    connectionType: string;
  } | null>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);

  // Auto-detect /invite/CODE in URL
  useEffect(() => {
    const match = window.location.pathname.match(/^\/invite\/([A-Za-z0-9]{8})$/);
    if (match?.[1]) {
      setCodeInput(match[1]);
    }
  }, []);

  useEffect(() => {
    if (codeInput.trim().length !== 8) {
      setInvitePreview(null);
      return;
    }
    let active = true;
    apiFetch<{
      valid: boolean;
      creator: { displayName: string };
      connectionType: string;
    }>(`/api/duo/invite/${codeInput.trim()}`)
      .then((res) => {
        if (active) setInvitePreview(res);
      })
      .catch(() => {
        if (active) setInvitePreview(null);
      });
    return () => {
      active = false;
    };
  }, [codeInput]);

  const handleGenerate = async () => {
    setBusy(true);
    try {
      const res = await apiFetch<{ invitation: InvitationDTO }>('/api/duo/generate-invite', {
        method: 'POST',
        body: JSON.stringify({ connectionType }),
      });
      setInvite(res.invitation);
      pushToast('Invite Ready', 'Code expires in 72 hours.', 'success');
    } catch (err) {
      pushToast('Invite Error', err instanceof Error ? err.message : 'Failed to generate code', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleCopy = async () => {
    if (!invite) return;
    const shareUrl = `${window.location.origin}/invite/${invite.code}`;
    await navigator.clipboard.writeText(shareUrl);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  };

  const handleAccept = async () => {
    setBusy(true);
    try {
      await apiFetch('/api/duo/accept-invite', {
        method: 'POST',
        body: JSON.stringify({ code: codeInput.trim(), connectionType }),
      });
      window.history.replaceState({}, '', '/');
      await refreshDuo();
      pushToast('Duo Connected!', 'Your private space is now live.', 'match');
    } catch (err) {
      pushToast('Could Not Connect', err instanceof Error ? err.message : 'Invalid invite code', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      className="grid gap-6 md:grid-cols-2"
    >
      {/* Create Invite Card */}
      <div className="rounded-3xl border border-[var(--dz-border)] bg-[var(--dz-surface)] p-6 shadow-xl">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[#9d4edd]/20 text-[#c77dff]">
            <Link2 className="h-5 w-5" />
          </div>
          <div>
            <h2 className="font-heading text-lg font-bold">Invite Your Person</h2>
            <p className="text-xs text-[var(--dz-muted)]">8-character private Base58 code (72h TTL)</p>
          </div>
        </div>

        <label className="mt-5 block text-xs font-medium text-[var(--dz-muted)]">
          Relationship Bond
        </label>
        <div className="mt-2 flex flex-wrap gap-2">
          {CONNECTION_TYPES.map((ct) => (
            <button
              key={ct.id}
              type="button"
              onClick={() => setConnectionType(ct.id)}
              className={`rounded-xl px-3 py-1.5 text-xs font-medium transition ${
                connectionType === ct.id
                  ? 'bg-[#9d4edd] text-white'
                  : 'bg-[var(--dz-surface-2)] text-[var(--dz-muted)] hover:text-[var(--dz-text)]'
              }`}
            >
              {ct.label}
            </button>
          ))}
        </div>

        {invite ? (
          <div className="mt-5 rounded-2xl border border-[#c77dff]/40 bg-[var(--dz-bg)]/70 p-4 text-center">
            <p className="text-xs uppercase tracking-widest text-[var(--dz-muted)]">Your Invite Code</p>
            <p
              data-testid="generated-invite-code"
              className="mt-1 font-mono text-3xl font-bold tracking-[0.2em] text-[#ff79c6]"
            >
              {invite.code}
            </p>
            <button
              type="button"
              onClick={handleCopy}
              className="mt-3 inline-flex items-center gap-1.5 rounded-xl bg-[var(--dz-surface-2)] px-3.5 py-2 text-xs font-medium text-[var(--dz-text)] hover:bg-[#9d4edd]/30"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copied ? 'Link Copied' : 'Copy Invite Link'}</span>
            </button>
          </div>
        ) : (
          <button
            type="button"
            disabled={busy}
            onClick={handleGenerate}
            className="mt-6 flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-[#9d4edd] to-[#ff79c6] py-3 text-sm font-semibold text-white shadow-lg disabled:opacity-50"
          >
            <Sparkles className="h-4 w-4" />
            <span>Generate Private Invite</span>
          </button>
        )}
      </div>

      {/* Accept Invite Card */}
      <div className="rounded-3xl border border-[var(--dz-border)] bg-[var(--dz-surface)] p-6 shadow-xl">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[#ff79c6]/20 text-[#ff79c6]">
            <UserPlus className="h-5 w-5" />
          </div>
          <div>
            <h2 className="font-heading text-lg font-bold">Have an Invite Code?</h2>
            <p className="text-xs text-[var(--dz-muted)]">Connect across any device or timezone</p>
          </div>
        </div>

        <div className="mt-5">
          <label className="block text-xs font-medium text-[var(--dz-muted)]">
            Enter 8-Character Code
          </label>
          <input
            type="text"
            maxLength={8}
            value={codeInput}
            onChange={(e) => setCodeInput(e.target.value.trim())}
            placeholder="e.g. 2A9kLmNp"
            data-testid="accept-invite-input"
            className="mt-2 w-full rounded-2xl border border-[var(--dz-border)] bg-[var(--dz-bg)]/70 px-4 py-3 text-center font-mono text-lg tracking-[0.2em] outline-none focus:border-[#c77dff]"
          />
        </div>

        {invitePreview ? (
          <div className="mt-4 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-200">
            {invitePreview.valid
              ? `Invite from ${invitePreview.creator.displayName} (${invitePreview.connectionType.replace('_', ' ')})`
              : 'This invite code is expired, already used, or unavailable.'}
          </div>
        ) : null}

        <button
          type="button"
          disabled={busy || codeInput.trim().length !== 8}
          onClick={handleAccept}
          data-testid="accept-invite-btn"
          className="mt-6 w-full rounded-2xl border border-[#c77dff]/40 bg-[var(--dz-surface-2)] py-3 text-sm font-semibold text-[var(--dz-text)] transition hover:bg-[#9d4edd] hover:text-white disabled:opacity-40"
        >
          {busy ? 'Connecting...' : 'Connect Duo'}
        </button>
      </div>
    </motion.div>
  );
}
