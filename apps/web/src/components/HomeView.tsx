import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Flame, Play, Sparkles, Sunrise } from 'lucide-react';
import type { DailyActivityDTO, GameSessionStateDTO } from '@duozen/shared';
import { apiFetch } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { InviteGate } from './InviteGate';
import { LoadingRing } from './LoadingRing';

export function HomeView({
  onOpenSession,
  onNavigatePlay,
}: {
  onOpenSession: (sessionId: string) => void;
  onNavigatePlay: () => void;
}) {
  const { user, duo } = useAuth();
  const { pushToast } = useToast();
  const [daily, setDaily] = useState<DailyActivityDTO | null>(null);
  const [loadingDaily, setLoadingDaily] = useState(true);
  const [startingDaily, setStartingDaily] = useState(false);

  useEffect(() => {
    let active = true;
    apiFetch<{ daily: DailyActivityDTO }>('/api/daily/current')
      .then((res) => {
        if (active) setDaily(res.daily);
      })
      .catch(() => {
        // handled cleanly
      })
      .finally(() => {
        if (active) setLoadingDaily(false);
      });
    return () => {
      active = false;
    };
  }, [duo?.id]);

  const handleOpenDailyDrop = async () => {
    if (!duo) return;
    if (daily?.sessionId) {
      onOpenSession(daily.sessionId);
      return;
    }
    setStartingDaily(true);
    try {
      const res = await apiFetch<{ session: GameSessionStateDTO }>('/api/game/start', {
        method: 'POST',
        body: JSON.stringify({ duoId: duo.id, gameType: 'daily_drop' }),
      });
      onOpenSession(res.session.id);
    } catch (err) {
      pushToast('Daily Drop Error', err instanceof Error ? err.message : 'Unable to start Daily Drop', 'error');
    } finally {
      setStartingDaily(false);
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      className="space-y-6"
    >
      {/* Header Greeting */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest text-[#c77dff]">
            Welcome back, {user?.displayName}
          </p>
          <h1 className="mt-1 font-heading text-3xl font-bold">
            {duo ? `You & ${duo.partner.displayName}` : 'Begin Your Private Space'}
          </h1>
        </div>
        {duo ? (
          <div className="flex items-center gap-2 rounded-2xl border border-[#ff79c6]/40 bg-[#ff79c6]/10 px-4 py-2 text-sm font-semibold text-[#ff79c6]">
            <Flame className="h-4 w-4" />
            <span>{duo.streakCount} Day Streak</span>
          </div>
        ) : null}
      </div>

      {!duo ? (
        <InviteGate />
      ) : loadingDaily ? (
        <LoadingRing label="Loading today's Daily Drop..." />
      ) : daily ? (
        <div className="relative overflow-hidden rounded-3xl border border-[#c77dff]/40 bg-gradient-to-br from-[#1a1a2e] via-[#1f1636] to-[#2a173d] p-7 shadow-2xl">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-xs font-medium text-[#ff79c6]">
              <Sunrise className="h-3.5 w-3.5" />
              Daily Drop • {daily.date}
            </span>
            <span className="text-xs text-[var(--dz-muted)]">
              {daily.revealed
                ? 'Both answered today'
                : daily.myAnswer
                ? 'Waiting for partner'
                : daily.partnerSubmitted
                ? `${duo.partner.displayName} answered!`
                : 'Fresh for today'}
            </span>
          </div>

          <h2 className="mt-4 font-heading text-2xl font-bold text-white">{daily.question.text}</h2>

          {daily.revealed ? (
            <div className="mt-5 grid gap-3 sm:grid-cols-2">
              <div className="rounded-2xl bg-white/10 p-4">
                <p className="text-xs font-semibold text-[#c77dff]">{user?.displayName}</p>
                <p className="mt-1 text-sm text-white">{daily.myAnswer}</p>
              </div>
              <div className="rounded-2xl bg-white/10 p-4">
                <p className="text-xs font-semibold text-[#ff79c6]">{duo.partner.displayName}</p>
                <p className="mt-1 text-sm text-white">{daily.partnerAnswer}</p>
              </div>
            </div>
          ) : (
            <div className="mt-6 flex flex-wrap gap-3">
              <button
                type="button"
                disabled={startingDaily}
                onClick={handleOpenDailyDrop}
                className="inline-flex items-center gap-2 rounded-2xl bg-gradient-to-r from-[#9d4edd] to-[#ff79c6] px-5 py-3 text-sm font-semibold text-white shadow-lg"
              >
                <Sparkles className="h-4 w-4" />
                <span>
                  {daily.myAnswer ? 'View Daily Drop Room' : 'Answer Today’s Drop'}
                </span>
              </button>
              <button
                type="button"
                onClick={onNavigatePlay}
                className="inline-flex items-center gap-2 rounded-2xl border border-white/15 bg-white/5 px-5 py-3 text-sm font-semibold text-white hover:bg-white/10"
              >
                <Play className="h-4 w-4" />
                <span>Play a Full Game</span>
              </button>
            </div>
          )}
        </div>
      ) : null}
    </motion.div>
  );
}
