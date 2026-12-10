import { useState } from 'react';
import { motion } from 'framer-motion';
import { Brain, Flame, Layers, MessageCircleHeart, Play, Scale, Sparkles } from 'lucide-react';
import type { GameSessionStateDTO, GameType } from '@duozen/shared';
import { apiFetch } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { InviteGate } from './InviteGate';

const GAME_CARDS: {
  type: GameType;
  title: string;
  subtitle: string;
  badge: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  {
    type: 'this_or_that',
    title: 'This or That',
    subtitle: '10 rapid swipeable picks. Reveal matches & export your memory card.',
    badge: '10 Questions • Confetti Match',
    icon: Layers,
  },
  {
    type: 'know_me_better',
    title: 'Know Me Better',
    subtitle: 'Predict each other’s answers with TF.js semantic scoring. Roles flip at Q6.',
    badge: 'Turn-Based • 100 pts/round',
    icon: Brain,
  },
  {
    type: 'whos_more_likely',
    title: "Who's More Likely",
    subtitle: 'Point honestly to yourself or your partner. Spot agreements & playful debates.',
    badge: '10 Prompts • Live Debate',
    icon: Scale,
  },
  {
    type: 'beyond_small_talk',
    title: 'Beyond Small Talk',
    subtitle: 'Deep, unhurried prompts with guilt-free skips and heartfelt reactions.',
    badge: 'Open-Ended • Encrypted',
    icon: MessageCircleHeart,
  },
  {
    type: 'daily_drop',
    title: 'Daily Drop',
    subtitle: 'One shared question every day at 00:00 UTC. Keep your duo flame alive.',
    badge: 'Daily Ritual • Streak',
    icon: Flame,
  },
];

const CATEGORIES = ['all', 'fun', 'deep', 'travel', 'lifestyle', 'chaos', 'memory'];

export function PlayView({
  liveSession,
  onOpenSession,
}: {
  liveSession: GameSessionStateDTO | null;
  onOpenSession: (sessionId: string) => void;
}) {
  const { duo } = useAuth();
  const { pushToast } = useToast();
  const [category, setCategory] = useState('all');
  const [startingType, setStartingType] = useState<GameType | null>(null);

  if (!duo) {
    return (
      <div className="space-y-4">
        <h1 className="font-heading text-2xl font-bold">Connect First to Play</h1>
        <InviteGate />
      </div>
    );
  }

  const handleStart = async (gameType: GameType) => {
    if (liveSession && liveSession.gameType === gameType && liveSession.status === 'active') {
      onOpenSession(liveSession.id);
      return;
    }

    setStartingType(gameType);
    try {
      const res = await apiFetch<{ session: GameSessionStateDTO }>('/api/game/start', {
        method: 'POST',
        body: JSON.stringify({
          duoId: duo.id,
          gameType,
          category,
          maxSensitivity: 2,
        }),
      });
      onOpenSession(res.session.id);
    } catch (err) {
      pushToast('Could Not Start Game', err instanceof Error ? err.message : 'Start error', 'error');
    } finally {
      setStartingType(null);
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      className="space-y-6"
    >
      <div>
        <h1 className="font-heading text-3xl font-bold">Play Together</h1>
        <p className="mt-1 text-sm text-[var(--dz-muted)]">
          One shared room for both screens. Every answer stays hidden until both lock in.
        </p>
      </div>

      {liveSession && liveSession.status === 'active' ? (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-[#ff79c6]/45 bg-gradient-to-r from-[#9d4edd]/20 to-[#ff79c6]/15 p-5 shadow-xl">
          <div>
            <p className="text-xs font-semibold uppercase tracking-widest text-[#ff79c6]">
              Live Shared Room Active
            </p>
            <p className="mt-1 font-heading text-lg font-bold capitalize">
              {liveSession.gameType.replace(/_/g, ' ')} • Round {liveSession.currentQIndex + 1}/
              {liveSession.totalQuestions}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onOpenSession(liveSession.id)}
            className="inline-flex items-center gap-2 rounded-2xl bg-gradient-to-r from-[#9d4edd] to-[#ff79c6] px-5 py-2.5 text-sm font-semibold text-white shadow-lg"
          >
            <Play className="h-4 w-4" />
            <span>Join Synced Room</span>
          </button>
        </div>
      ) : null}

      {/* Category Filter */}
      <div className="flex flex-wrap gap-2">
        {CATEGORIES.map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => setCategory(cat)}
            className={`rounded-xl px-3.5 py-1.5 text-xs font-semibold capitalize transition ${
              category === cat
                ? 'bg-[#9d4edd] text-white'
                : 'bg-[var(--dz-surface)] text-[var(--dz-muted)] border border-[var(--dz-border)] hover:text-[var(--dz-text)]'
            }`}
          >
            {cat}
          </button>
        ))}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        {GAME_CARDS.map((card) => {
          const Icon = card.icon;
          const busy = startingType === card.type;
          const isSyncedLive =
            liveSession?.status === 'active' && liveSession.gameType === card.type;

          return (
            <button
              key={card.type}
              type="button"
              disabled={startingType !== null}
              onClick={() => handleStart(card.type)}
              data-testid={`start-game-${card.type}`}
              className={`group flex flex-col justify-between rounded-3xl border p-6 text-left transition hover:bg-[var(--dz-surface-2)] disabled:opacity-60 ${
                isSyncedLive
                  ? 'border-[#ff79c6]/60 bg-[#9d4edd]/10'
                  : 'border-[var(--dz-border)] bg-[var(--dz-surface)] hover:border-[#c77dff]/60'
              }`}
            >
              <div>
                <div className="flex items-center justify-between">
                  <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-[#9d4edd]/30 to-[#ff79c6]/25 text-[#c77dff]">
                    <Icon className="h-5 w-5" />
                  </div>
                  <span className="rounded-full bg-[var(--dz-bg)] px-3 py-1 text-[11px] font-medium text-[var(--dz-muted)]">
                    {isSyncedLive ? 'Live Now • Tap to Sync' : card.badge}
                  </span>
                </div>
                <h2 className="mt-4 font-heading text-xl font-bold">{card.title}</h2>
                <p className="mt-1.5 text-xs leading-relaxed text-[var(--dz-muted)]">
                  {card.subtitle}
                </p>
              </div>
              <div className="mt-5 inline-flex items-center gap-1.5 text-xs font-semibold text-[#ff79c6]">
                <Sparkles className="h-3.5 w-3.5" />
                <span>
                  {busy
                    ? 'Syncing room...'
                    : isSyncedLive
                    ? 'Enter Synced Session'
                    : 'Start Real-Time Session'}
                </span>
              </div>
            </button>
          );
        })}
      </div>
    </motion.div>
  );
}
