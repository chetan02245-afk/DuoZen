import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Check, Copy, Link2, RefreshCw, Sparkles, UserPlus } from 'lucide-react';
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

function extractInviteCode(raw: string): string {
  const trimmed = raw.trim();
  const urlMatch = trimmed.match(/\/invite\/([1-9A-HJ-NP-Za-km-z]{8})(?:[/?#]|$)/);
  if (urlMatch?.[1]) return urlMatch[1];
  const tokenMatch = trimmed.match(/([1-9A-HJ-NP-Za-km-z]{8})$/);
  return tokenMatch?.[1] ?? trimmed;
}

export function InviteGate() {
  const { refreshDuo } = useAuth();
  const { pushToast } = useToast();
  const [connectionType, setConnectionType] = useState<ConnectionType>('friends');
  const [invite, setInvite] = useState<InvitationDTO | null>(null);
  const [codeInput, setCodeInput] = useState('');
  const [invitePreview, setInvitePreview] = useState<{
    valid: boolean;
    reason?: string | null;
    creator: { displayName: string };
    connectionType: string;
  } | null>(null);
  const [copied, setCopied] = useState<'code' | 'link' | null>(null);
  const [busy, setBusy] = useState(false);

  // Restore any existing active invite created by this user + extract URL/pending invite
  useEffect(() => {
    apiFetch<{ invitation: InvitationDTO | null }>('/api/duo/my-invite')
      .then((res) => {
        if (res.invitation) setInvite(res.invitation);
      })
      .catch(() => {});

    const pathMatch = window.location.pathname.match(/^\/invite\/([A-Za-z0-9]{8})$/);
    const pending = window.sessionStorage.getItem('duozen_pending_invite');
    const found = pathMatch?.[1] ?? pending;
    if (found) {
      setCodeInput(found);
      window.sessionStorage.removeItem('duozen_pending_invite');
    }
  }, []);

  const normalizedCode = extractInviteCode(codeInput);

  useEffect(() => {
    if (normalizedCode.length !== 8) {
      setInvitePreview(null);
      return;
    }
    let active = true;
    apiFetch<{
      valid: boolean;
      reason?: string | null;
      creator: { displayName: string };
      connectionType: string;
    }>(`/api/duo/invite/${normalizedCode}`)
      .then((res) => {
        if (active) setInvitePreview(res);
      })
      .catch(() => {
        if (active) {
          setInvitePreview({
            valid: false,
            reason: 'No invitation found with that 8-character code.',
            creator: { displayName: '' },
            connectionType: 'friends',
          });
        }
      });
    return () => {
      active = false;
    };
  }, [normalizedCode]);

  const handleGenerate = async (forceNew = false) => {
    setBusy(true);
    try {
      const res = await apiFetch<{ invitation: InvitationDTO }>('/api/duo/generate-invite', {
        method: 'POST',
        body: JSON.stringify({ connectionType, forceNew }),
      });
      setInvite(res.invitation);
      pushToast('Invite Ready', 'Share the code or link with your person.', 'success');
    } catch (err) {
      pushToast('Invite Error', err instanceof Error ? err.message : 'Failed to generate code', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleCopy = async (mode: 'code' | 'link') => {
    if (!invite) return;
    const text =
      mode === 'code' ? invite.code : `${window.location.origin}/invite/${invite.code}`;
    await navigator.clipboard.writeText(text);
    setCopied(mode);
    window.setTimeout(() => setCopied(null), 2000);
  };

  const handleAccept = async () => {
    if (normalizedCode.length !== 8) return;
    setBusy(true);
    try {
      await apiFetch('/api/duo/accept-invite', {
        method: 'POST',
        body: JSON.stringify({ code: normalizedCode, connectionType }),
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
            <p className="text-xs text-[var(--dz-muted)]">8-character private code (72h TTL)</p>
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
            <div className="mt-3 flex flex-wrap justify-center gap-2">
              <button
                type="button"
                onClick={() => handleCopy('code')}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--dz-surface-2)] px-3 py-2 text-xs font-medium text-[var(--dz-text)] hover:bg-[#9d4edd]/30"
              >
                {copied === 'code' ? (
                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                <span>{copied === 'code' ? 'Code Copied' : 'Copy Code'}</span>
              </button>
              <button
                type="button"
                onClick={() => handleCopy('link')}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--dz-surface-2)] px-3 py-2 text-xs font-medium text-[var(--dz-text)] hover:bg-[#9d4edd]/30"
              >
                {copied === 'link' ? (
                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                ) : (
                  <Link2 className="h-3.5 w-3.5" />
                )}
                <span>{copied === 'link' ? 'Link Copied' : 'Copy Link'}</span>
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => handleGenerate(true)}
                title="Generate a fresh code"
                className="inline-flex items-center gap-1 rounded-xl border border-[var(--dz-border)] px-3 py-2 text-xs font-medium text-[var(--dz-muted)] hover:text-[var(--dz-text)]"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>New</span>
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            disabled={busy}
            onClick={() => handleGenerate(false)}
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
            <p className="text-xs text-[var(--dz-muted)]">Paste the 8-char code or full invite link</p>
          </div>
        </div>

        <div className="mt-5">
          <label className="block text-xs font-medium text-[var(--dz-muted)]">
            Invite Code or Link
          </label>
          <input
            type="text"
            value={codeInput}
            onChange={(e) => setCodeInput(e.target.value)}
            placeholder="e.g. 2A9kLmNp or invite URL"
            data-testid="accept-invite-input"
            className="mt-2 w-full rounded-2xl border border-[var(--dz-border)] bg-[var(--dz-bg)]/70 px-4 py-3 text-center font-mono text-base tracking-[0.12em] outline-none focus:border-[#c77dff]"
          />
        </div>

        {invitePreview ? (
          <div
            className={`mt-4 rounded-2xl border px-4 py-3 text-xs ${
              invitePreview.valid
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                : 'border-amber-500/30 bg-amber-500/10 text-amber-200'
            }`}
          >
            {invitePreview.valid
              ? `Ready to connect with ${invitePreview.creator.displayName} (${invitePreview.connectionType.replace('_', ' ')})`
              : invitePreview.reason ?? 'This invite code is unavailable.'}
          </div>
        ) : null}

        <button
          type="button"
          disabled={busy || normalizedCode.length !== 8 || (invitePreview !== null && !invitePreview.valid)}
          onClick={handleAccept}
          data-testid="accept-invite-btn"
          className="mt-6 w-full rounded-2xl bg-gradient-to-r from-[#9d4edd] to-[#ff79c6] py-3 text-sm font-semibold text-white shadow-lg transition hover:opacity-95 disabled:opacity-40"
        >
          {busy ? 'Connecting...' : 'Connect Duo'}
        </button>
      </div>
    </motion.div>
  );
}
