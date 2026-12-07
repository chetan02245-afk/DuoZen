import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Clock, PlayCircle } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { LoadingRing } from './LoadingRing';

interface SessionSummary {
  id: string;
  gameType: string;
  status: string;
  currentQIndex: number;
  totalQuestions: number;
  updatedAt: string;
}

export function ActivityView({ onOpenSession }: { onOpenSession: (sessionId: string) => void }) {
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiFetch<{ sessions: SessionSummary[] }>('/api/game/history')
      .then((res) => setSessions(res.sessions))
      .catch(() => setSessions([]))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <LoadingRing label="Loading shared memories..." />;

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      className="space-y-5"
    >
      <div>
        <h1 className="font-heading text-3xl font-bold">Shared Activity</h1>
        <p className="mt-1 text-sm text-[var(--dz-muted)]">
          Resume an active game or revisit your completed conversations.
        </p>
      </div>

      {sessions.length === 0 ? (
        <div className="rounded-3xl border border-[var(--dz-border)] bg-[var(--dz-surface)] p-10 text-center">
          <Clock className="mx-auto h-8 w-8 text-[var(--dz-muted)]" />
          <p className="mt-3 font-heading text-lg font-semibold">No sessions yet</p>
          <p className="mt-1 text-xs text-[var(--dz-muted)]">
            Start a game in Play to create your first shared memory.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {sessions.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => onOpenSession(s.id)}
              className="flex w-full items-center justify-between rounded-2xl border border-[var(--dz-border)] bg-[var(--dz-surface)] p-4 text-left transition hover:border-[#c77dff]/50"
            >
              <div>
                <p className="font-heading text-base font-semibold capitalize">
                  {s.gameType.replace(/_/g, ' ')}
                </p>
                <p className="mt-0.5 text-xs text-[var(--dz-muted)]">
                  Round {Math.min(s.currentQIndex + 1, s.totalQuestions)} of {s.totalQuestions} •{' '}
                  {new Date(s.updatedAt).toLocaleDateString()}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span
                  className={`rounded-full px-3 py-1 text-[11px] font-semibold ${
                    s.status === 'completed'
                      ? 'bg-emerald-500/15 text-emerald-300'
                      : 'bg-[#9d4edd]/20 text-[#c77dff]'
                  }`}
                >
                  {s.status === 'completed' ? 'Completed' : 'Resume'}
                </span>
                <PlayCircle className="h-5 w-5 text-[#c77dff]" />
              </div>
            </button>
          ))}
        </div>
      )}
    </motion.div>
  );
}
