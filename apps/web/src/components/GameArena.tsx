import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion, type PanInfo } from 'framer-motion';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Download,
  Flame,
  Heart,
  Lock,
  SkipForward,
  Sparkles,
} from 'lucide-react';
import type { GameSessionStateDTO } from '@duozen/shared';
import { apiFetch, getHmacKeyHex } from '../lib/api';
import { signGameSubmission } from '../lib/crypto';
import { getSocket } from '../lib/socket';
import { computeTfSimilarityScore } from '../lib/tfSimilarity';
import { generateShareableResultImage } from '../lib/shareCanvas';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { ParticleBurst } from './ParticleBurst';
import { LoadingRing } from './LoadingRing';

const SKIPPED_SENTINEL = '__DUOZEN_SKIPPED__';
const REACTION_EMOJIS = ['❤️', '😮', '🔥', '🥹', '😈'];

export function GameArena({
  sessionId,
  onExit,
}: {
  sessionId: string;
  onExit: () => void;
}) {
  const { user, duo, refreshDuo } = useAuth();
  const { pushToast } = useToast();

  const [session, setSession] = useState<GameSessionStateDTO | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [draftText, setDraftText] = useState(''); // Strictly in-memory, cleared on submit!
  const [lastAutoSavedAt, setLastAutoSavedAt] = useState<string | null>(null);
  const [partnerTyping, setPartnerTyping] = useState(false);
  const [burstActive, setBurstActive] = useState(false);
  const [shareImageUrl, setShareImageUrl] = useState<string | null>(null);

  const typingTimeoutRef = useRef<number | null>(null);

  const fetchState = useCallback(
    async (recovered = false) => {
      try {
        const res = await apiFetch<{ session: GameSessionStateDTO }>(
          `/api/game/state/${sessionId}${recovered ? '?recovered=1' : ''}`
        );
        setSession(res.session);
      } catch (err) {
        pushToast('Session Error', err instanceof Error ? err.message : 'Unable to load session', 'error');
      } finally {
        setLoading(false);
      }
    },
    [pushToast, sessionId]
  );

  // Sync URL query ?session=... for seamless refresh recovery
  useEffect(() => {
    const url = new URL(window.location.href);
    url.searchParams.set('session', sessionId);
    window.history.replaceState({}, '', url.toString());
    fetchState(true);

    return () => {
      const cleanup = new URL(window.location.href);
      cleanup.searchParams.delete('session');
      window.history.replaceState({}, '', cleanup.toString());
    };
  }, [fetchState, sessionId]);

  // Socket.IO room join & live event handlers
  useEffect(() => {
    const sock = getSocket();
    if (!sock) return;

    sock.emit('session:join', sessionId);

    const handlePartnerLocked = (payload: { sessionId: string; userId: string }) => {
      if (payload.sessionId !== sessionId) return;
      fetchState(false);
    };

    const handleReveal = (payload: { sessionId: string }) => {
      if (payload.sessionId !== sessionId) return;
      setBurstActive(true);
      window.setTimeout(() => setBurstActive(false), 2400);
      fetchState(false);
      refreshDuo();
    };

    const handleRoundAdvanced = (payload: { sessionId: string }) => {
      if (payload.sessionId !== sessionId) return;
      setDraftText('');
      setLastAutoSavedAt(null);
      fetchState(false);
    };

    const handleTyping = (payload: { sessionId: string; userId: string; isTyping: boolean }) => {
      if (payload.sessionId === sessionId && payload.userId !== user?.id) {
        setPartnerTyping(payload.isTyping);
      }
    };

    const handleSessionEnded = (payload: { sessionId: string }) => {
      if (payload.sessionId !== sessionId) return;
      pushToast('Session Ended', 'The shared game room was closed.', 'info');
      onExit();
    };

    sock.on('game:partner_locked', handlePartnerLocked);
    sock.on('game:reveal', handleReveal);
    sock.on('game:round_advanced', handleRoundAdvanced);
    sock.on('typing:status', handleTyping);
    sock.on('game:session_ended', handleSessionEnded);

    return () => {
      sock.emit('session:leave', sessionId);
      sock.off('game:partner_locked', handlePartnerLocked);
      sock.off('game:reveal', handleReveal);
      sock.off('game:round_advanced', handleRoundAdvanced);
      sock.off('typing:status', handleTyping);
      sock.off('game:session_ended', handleSessionEnded);
    };
  }, [fetchState, onExit, pushToast, refreshDuo, sessionId, user?.id]);

  // Auto-save timestamp heartbeat every 30s in memory for Beyond Small Talk (never localStorage)
  useEffect(() => {
    if (session?.gameType !== 'beyond_small_talk' || !draftText.trim()) return;
    const id = window.setInterval(() => {
      setLastAutoSavedAt(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
    }, 30000);
    return () => window.clearInterval(id);
  }, [draftText, session?.gameType]);

  const currentQ = useMemo(() => {
    if (!session) return null;
    return session.questions[session.currentQIndex] ?? null;
  }, [session]);

  const submitAnswer = async (answerValue: string, skipped = false) => {
    if (!session || !currentQ || !user || submitting) return;
    const hmacKeyHex = getHmacKeyHex();
    if (!hmacKeyHex) {
      pushToast('Security Key Missing', 'Please re-authenticate to continue.', 'error');
      return;
    }

    setSubmitting(true);
    try {
      const timestamp = Date.now();
      const normalizedAnswer = skipped ? SKIPPED_SENTINEL : answerValue;

      // For Know Me Better predictor turn, compute TF.js semantic score if subject answer already visible or fallback
      let similarityScore: number | undefined;
      if (
        session.gameType === 'know_me_better' &&
        session.knowMeBetterRole?.predictorUserId === user.id
      ) {
        const existingRound = session.revealedAnswers[currentQ.id] ?? [];
        const subjectAns = existingRound.find(
          (a) => a.userId === session.knowMeBetterRole?.subjectUserId
        );
        if (subjectAns) {
          similarityScore = computeTfSimilarityScore(subjectAns.answer, normalizedAnswer);
        }
      }

      const hmac = await signGameSubmission({
        answer: normalizedAnswer,
        sessionId: session.id,
        userId: user.id,
        timestamp,
        hmacKeyHex,
      });

      const res = await apiFetch<{
        revealedNow: boolean;
        bothCompletedSession: boolean;
        session: GameSessionStateDTO;
      }>('/api/game/submit', {
        method: 'POST',
        body: JSON.stringify({
          sessionId: session.id,
          questionId: currentQ.id,
          answer: normalizedAnswer,
          timestamp,
          hmac,
          skipped,
          similarityScore,
        }),
      });

      // Clear draft immediately from memory (no persistence!)
      setDraftText('');
      setLastAutoSavedAt(null);
      setSession(res.session);

      if (res.revealedNow) {
        setBurstActive(true);
        window.setTimeout(() => setBurstActive(false), 2400);
        await refreshDuo();
      }
    } catch (err) {
      pushToast('Submission Failed', err instanceof Error ? err.message : 'Unable to submit', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleNextRound = async () => {
    if (!session) return;
    try {
      const res = await apiFetch<{ session: GameSessionStateDTO }>('/api/game/next', {
        method: 'POST',
        body: JSON.stringify({ sessionId: session.id }),
      });
      setSession(res.session);
      setDraftText('');
    } catch (err) {
      pushToast('Cannot Advance', err instanceof Error ? err.message : 'Error advancing round', 'error');
    }
  };

  const handleReaction = async (emoji: string) => {
    if (!session || !currentQ) return;
    try {
      await apiFetch('/api/reaction/send', {
        method: 'POST',
        body: JSON.stringify({
          sessionId: session.id,
          emoji,
          questionId: currentQ.id,
        }),
      });
      setBurstActive(true);
      window.setTimeout(() => setBurstActive(false), 1600);
      pushToast(`Sent ${emoji}`, undefined, 'match');
    } catch {
      // ignore transient reaction failure
    }
  };

  const handleSwipeDragEnd = (
    _event: MouseEvent | TouchEvent | PointerEvent,
    info: PanInfo,
    options: string[]
  ) => {
    if (info.offset.x < -90 && options[0]) {
      submitAnswer(options[0]);
    } else if (info.offset.x > 90 && options[1]) {
      submitAnswer(options[1]);
    }
  };

  const handleDraftChange = (val: string) => {
    setDraftText(val);
    const sock = getSocket();
    if (!sock) return;
    sock.emit('typing:status', { sessionId, isTyping: val.length > 0 });
    if (typingTimeoutRef.current) window.clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = window.setTimeout(() => {
      sock.emit('typing:status', { sessionId, isTyping: false });
    }, 1500);
  };

  const handleEndSession = async () => {
    if (!session) return;
    try {
      await apiFetch('/api/game/end', {
        method: 'POST',
        body: JSON.stringify({ sessionId: session.id }),
      });
    } catch {
      // ignore if already ended
    }
    onExit();
  };

  if (loading || !session || !currentQ || !user) {
    return <LoadingRing label="Encrypting & syncing game room..." />;
  }

  const iSubmittedCurrent = session.mySubmittedQuestionIds.includes(currentQ.id);
  const partnerSubmittedCurrent = session.partnerSubmittedQuestionIds.includes(currentQ.id);
  const currentRevealedList = session.revealedAnswers[currentQ.id] ?? [];
  const bothRevealedCurrent = currentRevealedList.length >= 2;
  const isSessionCompleted = session.status === 'completed';

  // Completed Summary Screen
  if (isSessionCompleted && bothRevealedCurrent && session.currentQIndex >= session.totalQuestions - 1) {
    const matchPct =
      session.totalQuestions > 0
        ? Math.round((session.matchCount / session.totalQuestions) * 100)
        : 0;

    return (
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        className="space-y-6"
      >
        <ParticleBurst active={burstActive} />
        <div className="rounded-3xl border border-[#c77dff]/40 bg-[var(--dz-surface)] p-7 text-center shadow-2xl">
          <p className="text-xs font-semibold uppercase tracking-widest text-[#c77dff]">
            Session Complete
          </p>
          <h2 className="mt-2 font-heading text-4xl font-bold">
            {session.gameType === 'know_me_better'
              ? `${session.scoreTotal ?? 0} pts`
              : session.gameType === 'daily_drop'
              ? `🔥 ${duo?.streakCount ?? 1} Day Streak`
              : `${matchPct}% Match`}
          </h2>
          <p className="mt-2 text-sm text-[var(--dz-muted)]">
            Shared privately between you and {duo?.partner.displayName ?? 'your partner'}.
          </p>

          {session.gameType === 'this_or_that' ? (
            <div className="mt-5 flex flex-wrap justify-center gap-3">
              <button
                type="button"
                onClick={() => {
                  const url = generateShareableResultImage({
                    session,
                    myName: user.displayName,
                    partnerName: duo?.partner.displayName ?? 'Partner',
                  });
                  setShareImageUrl(url);
                }}
                className="inline-flex items-center gap-2 rounded-2xl bg-gradient-to-r from-[#9d4edd] to-[#ff79c6] px-5 py-2.5 text-sm font-semibold text-white shadow-lg"
              >
                <Sparkles className="h-4 w-4" />
                <span>Create Shareable Card</span>
              </button>
              {shareImageUrl ? (
                <a
                  href={shareImageUrl}
                  download={`duozen-${session.id.slice(0, 6)}.png`}
                  className="inline-flex items-center gap-2 rounded-2xl border border-[var(--dz-border)] bg-[var(--dz-surface-2)] px-5 py-2.5 text-sm font-semibold"
                >
                  <Download className="h-4 w-4" />
                  <span>Download PNG</span>
                </a>
              ) : null}
            </div>
          ) : null}

          {shareImageUrl ? (
            <img
              src={shareImageUrl}
              alt="Shareable DuoZen summary card"
              className="mx-auto mt-5 max-h-96 rounded-2xl border border-[var(--dz-border)] shadow-xl"
            />
          ) : null}
        </div>

        {/* Side-by-side breakdown */}
        <div className="space-y-3">
          {session.questions.map((q, idx) => {
            const pair = session.revealedAnswers[q.id] ?? [];
            return (
              <div
                key={q.id}
                className="rounded-2xl border border-[var(--dz-border)] bg-[var(--dz-surface)] p-4"
              >
                <p className="text-xs text-[var(--dz-muted)]">
                  Q{idx + 1} • {q.category}
                </p>
                <p className="mt-1 font-medium">{q.text}</p>
                <div className="mt-3 grid gap-2 sm:grid-cols-2">
                  {pair.map((ans) => (
                    <div
                      key={ans.userId}
                      className="rounded-xl bg-[var(--dz-surface-2)] px-3 py-2 text-xs"
                    >
                      <span className="font-semibold text-[#c77dff]">{ans.displayName}: </span>
                      <span>
                        {ans.answer === SKIPPED_SENTINEL ? 'Skipped gracefully' : ans.answer}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>

        <button
          type="button"
          onClick={onExit}
          className="flex w-full items-center justify-center gap-2 rounded-2xl border border-[var(--dz-border)] bg-[var(--dz-surface-2)] py-3 text-sm font-semibold"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Back to Play Hub</span>
        </button>
      </motion.div>
    );
  }

  // Active Question View
  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      className="space-y-5"
    >
      <ParticleBurst active={burstActive} />

      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onExit}
            className="inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium text-[var(--dz-muted)] hover:bg-[var(--dz-surface)] hover:text-[var(--dz-text)]"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Back</span>
          </button>
          <button
            type="button"
            onClick={handleEndSession}
            className="rounded-xl border border-rose-500/30 px-3 py-1.5 text-xs font-medium text-rose-300 hover:bg-rose-500/15"
          >
            End Game
          </button>
        </div>

        <div className="flex items-center gap-2 text-xs font-medium text-[var(--dz-muted)]">
          <Lock className="h-3.5 w-3.5 text-[#c77dff]" />
          <span>
            Round {session.currentQIndex + 1} / {session.totalQuestions}
          </span>
        </div>
      </div>

      {/* Progress Bar */}
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--dz-surface-2)]">
        <div
          className="h-full rounded-full bg-gradient-to-r from-[#9d4edd] to-[#ff79c6] transition-all duration-500"
          style={{
            width: `${((session.currentQIndex + (bothRevealedCurrent ? 1 : 0.4)) / session.totalQuestions) * 100}%`,
          }}
        />
      </div>

      {/* Main Prompt Card */}
      <div className="rounded-3xl border border-[var(--dz-border)] bg-[var(--dz-surface)] p-6 shadow-2xl">
        <div className="flex items-center justify-between text-xs text-[var(--dz-muted)]">
          <span className="rounded-full bg-[#9d4edd]/20 px-3 py-1 font-medium text-[#c77dff]">
            {session.gameType.replace(/_/g, ' ')}
          </span>
          {session.gameType === 'daily_drop' ? (
            <span className="inline-flex items-center gap-1 text-[#ff79c6] font-semibold">
              <Flame className="h-4 w-4" /> {duo?.streakCount ?? 0} Day Streak
            </span>
          ) : (
            <span>{partnerTyping ? `${duo?.partner.displayName ?? 'Partner'} is typing...` : currentQ.category}</span>
          )}
        </div>

        <h2 className="mt-5 font-heading text-2xl font-bold leading-snug">{currentQ.text}</h2>

        {session.gameType === 'know_me_better' && session.knowMeBetterRole ? (
          <p className="mt-2 text-xs font-medium text-[#ff79c6]">
            {session.knowMeBetterRole.subjectUserId === user.id
              ? 'Your turn to share honestly — your partner is predicting your answer.'
              : `Predict what ${duo?.partner.displayName ?? 'your partner'} will say!`}
          </p>
        ) : null}

        {/* REVEALED STATE */}
        {bothRevealedCurrent ? (
          <div className="mt-6 space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              {currentRevealedList.map((ans) => (
                <motion.div
                  key={ans.userId}
                  initial={{ opacity: 0, scale: 0.95 }}
                  animate={{ opacity: 1, scale: 1 }}
                  className="rounded-2xl border border-[#c77dff]/35 bg-[var(--dz-surface-2)] p-4"
                >
                  <p className="text-xs font-semibold text-[#c77dff]">{ans.displayName}</p>
                  <p className="mt-1.5 text-base font-medium">
                    {ans.answer === SKIPPED_SENTINEL ? (
                      <span className="italic text-[var(--dz-muted)]">Skipped gracefully</span>
                    ) : (
                      ans.answer
                    )}
                  </p>
                  {ans.score != null ? (
                    <p className="mt-2 text-xs font-semibold text-emerald-400">
                      Semantic Match Score: {ans.score}/100 pts
                    </p>
                  ) : null}
                </motion.div>
              ))}
            </div>

            {/* Mode-specific reveal insight */}
            {session.gameType === 'this_or_that' &&
            currentRevealedList[0]?.answer === currentRevealedList[1]?.answer ? (
              <div className="rounded-2xl bg-gradient-to-r from-[#9d4edd]/25 to-[#ff79c6]/25 p-4 text-center text-sm font-semibold text-[#ff79c6]">
                You both picked {currentRevealedList[0]?.answer}! ✨
              </div>
            ) : null}

            {session.gameType === 'whos_more_likely' && currentRevealedList.length === 2 ? (
              <div className="rounded-2xl bg-[var(--dz-surface-2)] p-4 text-center text-sm">
                {(() => {
                  const a = currentRevealedList[0]!;
                  const b = currentRevealedList[1]!;
                  const resolveTarget = (item: typeof a) =>
                    item.answer === 'self'
                      ? item.displayName
                      : item.userId === user.id
                      ? duo?.partner.displayName ?? 'Partner'
                      : user.displayName;
                  const targetA = resolveTarget(a);
                  const targetB = resolveTarget(b);
                  return targetA === targetB
                    ? `You agree: ${targetA} is the one! 😈`
                    : 'You see things differently... Tap a reaction & discuss!';
                })()}
              </div>
            ) : null}

            {/* Live Reactions Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <div className="flex items-center gap-2">
                {REACTION_EMOJIS.map((em) => (
                  <button
                    key={em}
                    type="button"
                    onClick={() => handleReaction(em)}
                    className="rounded-xl border border-[var(--dz-border)] bg-[var(--dz-bg)]/60 px-3 py-1.5 text-base transition hover:scale-110"
                  >
                    {em}
                  </button>
                ))}
              </div>

              {session.currentQIndex < session.totalQuestions - 1 ? (
                <button
                  type="button"
                  onClick={handleNextRound}
                  data-testid="next-round-btn"
                  className="inline-flex items-center gap-2 rounded-2xl bg-gradient-to-r from-[#9d4edd] to-[#ff79c6] px-5 py-2.5 text-sm font-semibold text-white shadow-lg"
                >
                  <span>Next Question</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              ) : null}
            </div>
          </div>
        ) : iSubmittedCurrent ? (
          /* LOCKED IN / WAITING STATE */
          <div className="mt-6 rounded-2xl border border-[#c77dff]/30 bg-[var(--dz-surface-2)]/80 p-6 text-center">
            <CheckCircle2 className="mx-auto h-8 w-8 text-[#c77dff]" />
            <p className="mt-2 font-heading text-lg font-semibold">
              Locked in privately
            </p>
            <p className="mt-1 text-xs text-[var(--dz-muted)]">
              {partnerSubmittedCurrent
                ? 'Syncing reveal...'
                : `Waiting for ${duo?.partner.displayName ?? 'your partner'} to submit...`}
            </p>
          </div>
        ) : (
          /* INPUT STATE PER GAME MODE */
          <div className="mt-6">
            {session.gameType === 'this_or_that' && currentQ.options ? (
              <motion.div
                drag="x"
                dragConstraints={{ left: 0, right: 0 }}
                onDragEnd={(e, info) => handleSwipeDragEnd(e, info, currentQ.options!)}
                className="grid gap-3 sm:grid-cols-2"
              >
                {currentQ.options.map((option, idx) => (
                  <button
                    key={option}
                    type="button"
                    disabled={submitting}
                    onClick={() => submitAnswer(option)}
                    data-testid={`choice-option-${idx}`}
                    className="group relative overflow-hidden rounded-2xl border border-[var(--dz-border)] bg-[var(--dz-surface-2)] p-6 text-left transition hover:border-[#c77dff] hover:bg-[#9d4edd]/20 active:scale-[0.98]"
                  >
                    <span className="text-[11px] uppercase tracking-widest text-[var(--dz-muted)]">
                      {idx === 0 ? 'Swipe Left / Tap' : 'Swipe Right / Tap'}
                    </span>
                    <p className="mt-2 font-heading text-lg font-bold text-[var(--dz-text)]">
                      {option}
                    </p>
                  </button>
                ))}
              </motion.div>
            ) : session.gameType === 'whos_more_likely' ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => submitAnswer('self')}
                  className="rounded-2xl border border-[var(--dz-border)] bg-[var(--dz-surface-2)] p-5 text-left hover:border-[#c77dff]"
                >
                  <span className="text-xs text-[var(--dz-muted)]">Definitely Me</span>
                  <p className="mt-1 font-heading text-lg font-bold">{user.displayName}</p>
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => submitAnswer('partner')}
                  className="rounded-2xl border border-[var(--dz-border)] bg-[var(--dz-surface-2)] p-5 text-left hover:border-[#ff79c6]"
                >
                  <span className="text-xs text-[var(--dz-muted)]">Definitely Them</span>
                  <p className="mt-1 font-heading text-lg font-bold">
                    {duo?.partner.displayName ?? 'Partner'}
                  </p>
                </button>
              </div>
            ) : (
              /* Know Me Better / Beyond Small Talk / Daily Drop open text */
              <div className="space-y-3">
                <textarea
                  rows={4}
                  value={draftText}
                  onChange={(e) => handleDraftChange(e.target.value)}
                  placeholder="Write honestly from the heart — encrypted before storage..."
                  className="w-full rounded-2xl border border-[var(--dz-border)] bg-[var(--dz-bg)]/70 p-4 text-sm outline-none focus:border-[#c77dff]"
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs text-[var(--dz-muted)]">
                    {lastAutoSavedAt
                      ? `Draft held in memory (${lastAutoSavedAt})`
                      : 'Cleared from device on submit'}
                  </span>
                  <div className="flex items-center gap-2">
                    {session.gameType === 'beyond_small_talk' ? (
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => submitAnswer('', true)}
                        className="inline-flex items-center gap-1.5 rounded-2xl border border-[var(--dz-border)] px-4 py-2.5 text-xs font-medium text-[var(--dz-muted)] hover:text-[var(--dz-text)]"
                      >
                        <SkipForward className="h-3.5 w-3.5" />
                        <span>Skip (No Penalty)</span>
                      </button>
                    ) : null}
                    <button
                      type="button"
                      disabled={submitting || !draftText.trim()}
                      onClick={() => submitAnswer(draftText)}
                      className="inline-flex items-center gap-2 rounded-2xl bg-gradient-to-r from-[#9d4edd] to-[#ff79c6] px-5 py-2.5 text-sm font-semibold text-white shadow-lg disabled:opacity-40"
                    >
                      <Heart className="h-4 w-4" />
                      <span>{submitting ? 'Encrypting...' : 'Lock In Answer'}</span>
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </motion.div>
  );
}
