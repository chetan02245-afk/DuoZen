import React, { useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Gamepad2,
  Home,
  MessageCircleHeart,
  User,
  WifiOff,
} from 'lucide-react';
import { TRANSLATIONS } from '@duozen/shared';
import { useAuth } from '../context/AuthContext';

export type NavTab = 'home' | 'play' | 'chat' | 'profile';

export function LayoutShell({
  activeTab,
  onSelectTab,
  unreadChatCount = 0,
  children,
}: {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  unreadChatCount?: number;
  children: React.ReactNode;
}) {
  const { user, duo } = useAuth();
  const [collapsed, setCollapsed] = useState(false);
  const [online, setOnline] = useState(typeof navigator !== 'undefined' ? navigator.onLine : true);

  useEffect(() => {
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const lang = user?.preferences.lang ?? 'en';
  const t = TRANSLATIONS[lang];

  const navItems: {
    id: NavTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
  }[] = [
    { id: 'home', label: t.navHome, icon: Home },
    { id: 'play', label: t.navPlay, icon: Gamepad2 },
    { id: 'chat', label: t.navChat, icon: MessageCircleHeart, badge: unreadChatCount },
    { id: 'profile', label: t.navProfile, icon: User },
  ];

  return (
    <div className="flex min-h-dvh bg-[var(--dz-bg)] text-[var(--dz-text)]">
      {/* Desktop Collapsible Left Sidebar (280px expanded) */}
      <aside
        className={`hidden md:flex flex-col justify-between border-r border-[var(--dz-border)] bg-[var(--dz-surface)]/80 backdrop-blur-xl transition-all duration-300 ${
          collapsed ? 'w-[84px]' : 'w-[280px]'
        }`}
      >
        <div className="p-5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3 overflow-hidden">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-[#9d4edd] to-[#ff79c6] font-heading text-lg font-bold text-white shadow-[0_0_24px_rgba(157,78,221,0.45)]">
                DZ
              </div>
              {!collapsed ? (
                <div>
                  <span className="font-heading text-lg font-bold tracking-tight">DuoZen</span>
                  <p className="text-[11px] text-[var(--dz-muted)]">Private space for two</p>
                </div>
              ) : null}
            </div>
            <button
              type="button"
              onClick={() => setCollapsed((c) => !c)}
              aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              className="rounded-xl p-1.5 text-[var(--dz-muted)] hover:bg-[var(--dz-surface-2)] hover:text-[var(--dz-text)]"
            >
              {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
            </button>
          </div>

          <nav className="mt-8 flex flex-col gap-2">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectTab(item.id)}
                  className={`flex items-center justify-between rounded-2xl px-3.5 py-3 text-sm font-medium transition ${
                    active
                      ? 'bg-gradient-to-r from-[#9d4edd]/25 to-[#ff79c6]/15 text-[var(--dz-text)] border border-[#c77dff]/40'
                      : 'text-[var(--dz-muted)] hover:bg-[var(--dz-surface-2)] hover:text-[var(--dz-text)]'
                  }`}
                >
                  <span className="flex items-center gap-3">
                    <Icon className={`h-5 w-5 shrink-0 ${active ? 'text-[#c77dff]' : ''}`} />
                    {!collapsed ? <span>{item.label}</span> : null}
                  </span>
                  {item.badge && item.badge > 0 ? (
                    <span className="rounded-full bg-[#ff79c6] px-2 py-0.5 text-[10px] font-bold text-white">
                      {item.badge > 99 ? '99+' : item.badge}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </nav>
        </div>

        {!collapsed && duo ? (
          <div className="m-4 rounded-2xl border border-[var(--dz-border)] bg-[var(--dz-surface-2)]/70 p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs uppercase tracking-wider text-[var(--dz-muted)]">
                Connected Duo
              </span>
              <span
                className={`inline-flex items-center gap-1.5 text-xs font-medium ${
                  duo.partner.status === 'online' ? 'text-emerald-400' : 'text-[var(--dz-muted)]'
                }`}
              >
                <span
                  className={`h-2 w-2 rounded-full ${
                    duo.partner.status === 'online' ? 'bg-emerald-400 animate-pulse' : 'bg-zinc-500'
                  }`}
                />
                {duo.partner.status === 'online' ? 'Online' : 'Away'}
              </span>
            </div>
            <p className="mt-1.5 truncate font-heading text-base font-semibold">
              {duo.partner.displayName}
            </p>
            <p className="mt-0.5 text-xs text-[#ff79c6]">
              🔥 {duo.streakCount} {t.streakLabel}
            </p>
          </div>
        ) : null}
      </aside>

      {/* Main Content */}
      <main className="flex-1 pb-24 md:pb-10">
        {!online ? (
          <div className="flex items-center justify-center gap-2 bg-amber-500/20 px-4 py-2 text-xs font-medium text-amber-200 border-b border-amber-500/30">
            <WifiOff className="h-4 w-4" />
            <span>You appear offline. Actions will resume automatically once reconnected.</span>
          </div>
        ) : null}

        <div className="mx-auto w-full max-w-4xl px-4 py-6 md:px-8 md:py-8">{children}</div>
      </main>

      {/* Mobile Bottom Nav */}
      <nav className="fixed bottom-0 left-0 right-0 z-30 flex items-center justify-around border-t border-[var(--dz-border)] bg-[var(--dz-surface)]/95 px-2 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] backdrop-blur-xl md:hidden">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              className={`relative flex flex-1 flex-col items-center gap-1 rounded-xl py-1.5 text-[11px] font-medium transition ${
                active ? 'text-[#c77dff]' : 'text-[var(--dz-muted)]'
              }`}
            >
              <Icon className="h-5 w-5" />
              {item.badge && item.badge > 0 ? (
                <span className="absolute top-1 right-6 h-2 w-2 rounded-full bg-[#ff79c6]" />
              ) : null}
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
