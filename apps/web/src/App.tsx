import { useCallback, useEffect, useState } from 'react';
import type { ChatMessageDTO, GameSessionStateDTO } from '@duozen/shared';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ToastProvider, useToast } from './context/ToastContext';
import { AuthView } from './components/AuthView';
import { LayoutShell, type NavTab } from './components/LayoutShell';
import { HomeView } from './components/HomeView';
import { PlayView } from './components/PlayView';
import { ChatView } from './components/ChatView';
import { ProfileView } from './components/ProfileView';
import { GameArena } from './components/GameArena';
import { LoadingRing } from './components/LoadingRing';
import { PwaInstallPrompt } from './components/PwaInstallPrompt';
import { apiFetch } from './lib/api';
import { getSocket } from './lib/socket';

function DuoZenAppContent() {
  const { user, duo, loading } = useAuth();
  const { pushToast } = useToast();
  const [activeTab, setActiveTab] = useState<NavTab>('home');
  const [liveSession, setLiveSession] = useState<GameSessionStateDTO | null>(null);
  const [unreadChatCount, setUnreadChatCount] = useState(0);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('session');
  });

  // Preserve /invite/CODE across login or signup
  useEffect(() => {
    const match = window.location.pathname.match(/^\/invite\/([A-Za-z0-9]{8})$/);
    if (match?.[1]) {
      window.sessionStorage.setItem('duozen_pending_invite', match[1]);
    }
  }, []);

  const refreshActiveSession = useCallback(async () => {
    if (!duo) {
      setLiveSession(null);
      return;
    }
    try {
      const res = await apiFetch<{ session: GameSessionStateDTO | null }>('/api/game/active');
      setLiveSession(res.session);
    } catch {
      // ignore
    }
  }, [duo]);

  const refreshUnreadChat = useCallback(async () => {
    if (!duo) {
      setUnreadChatCount(0);
      return;
    }
    try {
      const res = await apiFetch<{ unreadCount: number }>('/api/chat/unread-count');
      setUnreadChatCount(res.unreadCount);
    } catch {
      // ignore
    }
  }, [duo]);

  useEffect(() => {
    refreshActiveSession();
    refreshUnreadChat();
  }, [refreshActiveSession, refreshUnreadChat]);

  // Global Socket.IO synchronization so BOTH screens stay in the same single game session & chat
  useEffect(() => {
    const sock = getSocket();
    if (!sock || !user || !duo) return;

    const handleSessionStarted = async (payload: {
      sessionId: string;
      gameType: string;
      startedBy: string;
    }) => {
      await refreshActiveSession();
      if (payload.startedBy !== user.id) {
        if (activeTab === 'home' || activeTab === 'play') {
          setActiveSessionId(payload.sessionId);
          pushToast(
            'Synced to Live Game',
            `${duo.partner.displayName} started ${payload.gameType.replace(/_/g, ' ')}.`,
            'match'
          );
        } else {
          pushToast(
            `${duo.partner.displayName} started a game`,
            'Open Play to join the synced room.',
            'match'
          );
        }
      }
    };

    const handleSessionEnded = () => {
      setLiveSession(null);
      setActiveSessionId(null);
    };

    const handleChatMessage = (msg: ChatMessageDTO) => {
      if (msg.senderId !== user.id && (activeTab !== 'chat' || activeSessionId !== null)) {
        setUnreadChatCount((c) => c + 1);
      }
    };

    sock.on('game:session_started', handleSessionStarted);
    sock.on('game:session_ended', handleSessionEnded);
    sock.on('chat:message', handleChatMessage);

    return () => {
      sock.off('game:session_started', handleSessionStarted);
      sock.off('game:session_ended', handleSessionEnded);
      sock.off('chat:message', handleChatMessage);
    };
  }, [activeSessionId, activeTab, duo, pushToast, refreshActiveSession, user]);

  if (loading) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-[var(--dz-bg)]">
        <LoadingRing label="Waking up your private space..." />
      </div>
    );
  }

  if (!user) {
    return <AuthView />;
  }

  return (
    <>
      <LayoutShell
        activeTab={activeTab}
        unreadChatCount={unreadChatCount}
        onSelectTab={(tab) => {
          setActiveSessionId(null);
          setActiveTab(tab);
          if (tab === 'chat') {
            setUnreadChatCount(0);
          }
        }}
      >
        {activeSessionId ? (
          <GameArena
            sessionId={activeSessionId}
            onExit={() => {
              setActiveSessionId(null);
              refreshActiveSession();
            }}
          />
        ) : activeTab === 'home' ? (
          <HomeView
            onOpenSession={(id) => setActiveSessionId(id)}
            onNavigatePlay={() => setActiveTab('play')}
          />
        ) : activeTab === 'play' ? (
          <PlayView
            liveSession={liveSession}
            onOpenSession={(id) => setActiveSessionId(id)}
          />
        ) : activeTab === 'chat' ? (
          <ChatView onClearUnread={() => setUnreadChatCount(0)} />
        ) : (
          <ProfileView />
        )}
      </LayoutShell>
      <PwaInstallPrompt />
    </>
  );
}

export function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <DuoZenAppContent />
      </AuthProvider>
    </ToastProvider>
  );
}

export default App;
