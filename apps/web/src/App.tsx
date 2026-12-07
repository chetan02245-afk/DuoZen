import { useEffect, useState } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ToastProvider } from './context/ToastContext';
import { AuthView } from './components/AuthView';
import { LayoutShell, type NavTab } from './components/LayoutShell';
import { HomeView } from './components/HomeView';
import { PlayView } from './components/PlayView';
import { ActivityView } from './components/ActivityView';
import { ProfileView } from './components/ProfileView';
import { GameArena } from './components/GameArena';
import { LoadingRing } from './components/LoadingRing';
import { PwaInstallPrompt } from './components/PwaInstallPrompt';

function DuoZenAppContent() {
  const { user, loading } = useAuth();
  const [activeTab, setActiveTab] = useState<NavTab>('home');
  const [activeSessionId, setActiveSessionId] = useState<string | null>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('session');
  });

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const s = params.get('session');
    if (s) setActiveSessionId(s);
  }, []);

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
        onSelectTab={(tab) => {
          setActiveSessionId(null);
          setActiveTab(tab);
        }}
      >
        {activeSessionId ? (
          <GameArena
            sessionId={activeSessionId}
            onExit={() => setActiveSessionId(null)}
          />
        ) : activeTab === 'home' ? (
          <HomeView
            onOpenSession={(id) => setActiveSessionId(id)}
            onNavigatePlay={() => setActiveTab('play')}
          />
        ) : activeTab === 'play' ? (
          <PlayView onOpenSession={(id) => setActiveSessionId(id)} />
        ) : activeTab === 'activity' ? (
          <ActivityView onOpenSession={(id) => setActiveSessionId(id)} />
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
