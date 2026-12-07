import React, { useEffect, useState } from 'react';
import {
  Link,
  Outlet,
  RouterProvider,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router';
import { KeyRound, LayoutDashboard, ListChecks, ShieldAlert, Trash2 } from 'lucide-react';
import type { GameType, QuestionDTO } from '@duozen/shared';
import { Badge, Button, Card, Input } from './components/ui';
import {
  adminFetch,
  adminFirebaseLogin,
  setAdminToken,
} from './lib/adminClient';

interface AdminOverviewMetrics {
  totalUsers: number;
  activeDuos: number;
  totalSessions: number;
  completedSessions: number;
  completionRate: number;
  totalQuestions: number;
}

interface AuditLogRow {
  id: string;
  action: string;
  ipHash: string;
  timestamp: string;
  user: { email: string; displayName: string };
}

function OverviewPage() {
  const [metrics, setMetrics] = useState<AdminOverviewMetrics | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    adminFetch<{ metrics: AdminOverviewMetrics }>('/api/admin/overview')
      .then((res) => setMetrics(res.metrics))
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load metrics'));
  }, []);

  if (error) return <Card className="border-rose-500/40 text-rose-200">{error}</Card>;
  if (!metrics) return <Card>Loading platform metrics...</Card>;

  const cards = [
    { label: 'Total Users', value: metrics.totalUsers },
    { label: 'Active Duos', value: metrics.activeDuos },
    { label: 'Game Sessions', value: metrics.totalSessions },
    { label: 'Completion Rate', value: `${metrics.completionRate}%` },
    { label: 'Question Bank', value: metrics.totalQuestions },
  ];

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {cards.map((c) => (
          <Card key={c.label}>
            <p className="text-xs text-[#9893b8]">{c.label}</p>
            <p className="mt-2 text-3xl font-bold text-white">{c.value}</p>
          </Card>
        ))}
      </div>
      <Card>
        <p className="text-sm font-semibold text-[#c77dff]">Zero-Knowledge Privacy Guarantee</p>
        <p className="mt-1 text-xs text-[#9893b8]">
          Private user answers are encrypted per-session with AES-256-GCM and are never exposed in the Admin Console.
        </p>
      </Card>
    </div>
  );
}

function QuestionsPage() {
  const [questions, setQuestions] = useState<QuestionDTO[]>([]);
  const [id, setId] = useState('');
  const [gameType, setGameType] = useState<GameType>('this_or_that');
  const [text, setText] = useState('');
  const [optionsRaw, setOptionsRaw] = useState('');
  const [category, setCategory] = useState('fun');
  const [error, setError] = useState<string | null>(null);

  const load = () => {
    adminFetch<{ questions: QuestionDTO[] }>('/api/admin/questions')
      .then((res) => setQuestions(res.questions))
      .catch((err) => setError(err instanceof Error ? err.message : 'Load error'));
  };

  useEffect(load, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const options = optionsRaw.trim()
        ? optionsRaw.split('|').map((s) => s.trim()).filter(Boolean)
        : null;
      await adminFetch('/api/admin/questions', {
        method: 'POST',
        body: JSON.stringify({
          id,
          gameType,
          text,
          options,
          category,
          sensitivity: 0,
          lang: 'en',
        }),
      });
      setId('');
      setText('');
      setOptionsRaw('');
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Create failed');
    }
  };

  const handleDelete = async (qId: string) => {
    await adminFetch(`/api/admin/questions/${qId}`, { method: 'DELETE' });
    load();
  };

  return (
    <div className="space-y-6">
      <Card>
        <h2 className="text-base font-bold">Add Question</h2>
        {error ? <p className="mt-2 text-xs text-rose-300">{error}</p> : null}
        <form onSubmit={handleCreate} className="mt-4 grid gap-3 sm:grid-cols-2">
          <Input placeholder="ID (e.g. tt_099)" value={id} onChange={(e) => setId(e.target.value)} required />
          <select
            value={gameType}
            onChange={(e) => setGameType(e.target.value as GameType)}
            className="rounded-xl border border-white/15 bg-[#0f0f15] px-3 py-2 text-sm"
          >
            <option value="this_or_that">this_or_that</option>
            <option value="know_me_better">know_me_better</option>
            <option value="whos_more_likely">whos_more_likely</option>
            <option value="beyond_small_talk">beyond_small_talk</option>
            <option value="daily_drop">daily_drop</option>
          </select>
          <Input
            className="sm:col-span-2"
            placeholder="Question prompt"
            value={text}
            onChange={(e) => setText(e.target.value)}
            required
          />
          <Input
            placeholder="Options separated by | (optional)"
            value={optionsRaw}
            onChange={(e) => setOptionsRaw(e.target.value)}
          />
          <Input placeholder="Category (fun, deep, travel)" value={category} onChange={(e) => setCategory(e.target.value)} required />
          <div className="sm:col-span-2">
            <Button type="submit">Publish Question</Button>
          </div>
        </form>
      </Card>

      <div className="space-y-2">
        {questions.map((q) => (
          <Card key={q.id} className="flex items-center justify-between gap-4 py-3.5">
            <div>
              <div className="flex items-center gap-2">
                <span className="font-mono text-xs text-[#ff79c6]">{q.id}</span>
                <Badge>{q.gameType}</Badge>
                <Badge>{q.category}</Badge>
              </div>
              <p className="mt-1 text-sm">{q.text}</p>
            </div>
            <Button variant="destructive" onClick={() => handleDelete(q.id)}>
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          </Card>
        ))}
      </div>
    </div>
  );
}

function AuditPage() {
  const [logs, setLogs] = useState<AuditLogRow[]>([]);

  useEffect(() => {
    adminFetch<{ logs: AuditLogRow[] }>('/api/admin/audit-logs')
      .then((res) => setLogs(res.logs))
      .catch(() => setLogs([]));
  }, []);

  return (
    <Card className="overflow-x-auto">
      <h2 className="mb-4 text-base font-bold">Security Audit Trail</h2>
      <table className="w-full text-left text-xs">
        <thead className="border-b border-white/10 text-[#9893b8]">
          <tr>
            <th className="py-2 pr-4">Timestamp</th>
            <th className="py-2 pr-4">Actor</th>
            <th className="py-2 pr-4">Action</th>
            <th className="py-2">IP Hash</th>
          </tr>
        </thead>
        <tbody>
          {logs.map((row) => (
            <tr key={row.id} className="border-b border-white/5">
              <td className="py-2.5 pr-4">{new Date(row.timestamp).toLocaleString()}</td>
              <td className="py-2.5 pr-4">{row.user.displayName}</td>
              <td className="py-2.5 pr-4">
                <Badge>{row.action}</Badge>
              </td>
              <td className="py-2.5 font-mono text-[11px] text-[#9893b8]">
                {row.ipHash.slice(0, 14)}...
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}

function AdminShell() {
  const [verified2fa, setVerified2fa] = useState(false);
  const [loggedIn, setLoggedIn] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [totp, setTotp] = useState('');
  const [setupInfo, setSetupInfo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await adminFirebaseLogin(email, password);
      setLoggedIn(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed');
    }
  };

  const handleVerify2FA = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const res = await adminFetch<{ adminToken: string }>('/api/admin/2fa/verify', {
        method: 'POST',
        body: JSON.stringify({ token: totp.trim() }),
      });
      setAdminToken(res.adminToken);
      setVerified2fa(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : '2FA verification failed');
    }
  };

  const handleSetup2FA = async () => {
    setError(null);
    try {
      const res = await adminFetch<{ secret: string }>('/api/admin/2fa/setup', {
        method: 'POST',
      });
      setSetupInfo(`Authenticator secret: ${res.secret}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : '2FA setup failed');
    }
  };

  if (!loggedIn || !verified2fa) {
    return (
      <div className="flex min-h-dvh items-center justify-center p-4">
        <Card className="w-full max-w-md space-y-5 p-6">
          <div className="flex items-center gap-3">
            <KeyRound className="h-6 w-6 text-[#c77dff]" />
            <div>
              <h1 className="text-lg font-bold">DuoZen Admin • 2FA Gate</h1>
              <p className="text-xs text-[#9893b8]">All admin sessions require TOTP 2FA.</p>
            </div>
          </div>

          {error ? <p className="rounded-xl bg-rose-500/15 p-3 text-xs text-rose-200">{error}</p> : null}
          {setupInfo ? <p className="rounded-xl bg-emerald-500/15 p-3 font-mono text-xs text-emerald-200">{setupInfo}</p> : null}

          {!loggedIn ? (
            <form onSubmit={handleLogin} className="space-y-3">
              <Input type="email" placeholder="Admin email" value={email} onChange={(e) => setEmail(e.target.value)} required />
              <Input type="password" placeholder="Password" value={password} onChange={(e) => setPassword(e.target.value)} required />
              <Button type="submit" className="w-full">
                Authenticate Admin Account
              </Button>
            </form>
          ) : (
            <form onSubmit={handleVerify2FA} className="space-y-3">
              <Input
                type="text"
                maxLength={6}
                placeholder="6-digit TOTP authenticator code"
                value={totp}
                onChange={(e) => setTotp(e.target.value)}
                required
              />
              <div className="flex gap-2">
                <Button type="submit" className="flex-1">
                  Verify 2FA
                </Button>
                <Button type="button" variant="outline" onClick={handleSetup2FA}>
                  Setup 2FA
                </Button>
              </div>
            </form>
          )}
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl p-6 space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-4">
        <div>
          <h1 className="text-xl font-bold">DuoZen Admin Console</h1>
          <p className="text-xs text-[#9893b8]">2FA Verified • Audit Logging Active</p>
        </div>
        <nav className="flex gap-2">
          <Link to="/" className="inline-flex items-center gap-1.5 rounded-xl bg-[#1a1a2e] px-3.5 py-2 text-xs font-semibold hover:bg-[#9d4edd]/25">
            <LayoutDashboard className="h-3.5 w-3.5" /> Overview
          </Link>
          <Link to="/questions" className="inline-flex items-center gap-1.5 rounded-xl bg-[#1a1a2e] px-3.5 py-2 text-xs font-semibold hover:bg-[#9d4edd]/25">
            <ListChecks className="h-3.5 w-3.5" /> Questions
          </Link>
          <Link to="/audit" className="inline-flex items-center gap-1.5 rounded-xl bg-[#1a1a2e] px-3.5 py-2 text-xs font-semibold hover:bg-[#9d4edd]/25">
            <ShieldAlert className="h-3.5 w-3.5" /> Audit Logs
          </Link>
        </nav>
      </header>
      <Outlet />
    </div>
  );
}

const rootRoute = createRootRoute({ component: AdminShell });
const indexRoute = createRoute({ getParentRoute: () => rootRoute, path: '/', component: OverviewPage });
const questionsRoute = createRoute({ getParentRoute: () => rootRoute, path: '/questions', component: QuestionsPage });
const auditRoute = createRoute({ getParentRoute: () => rootRoute, path: '/audit', component: AuditPage });

const routeTree = rootRoute.addChildren([indexRoute, questionsRoute, auditRoute]);
const router = createRouter({ routeTree });

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}

export function App() {
  return <RouterProvider router={router} />;
}
