import { useEffect, useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

function isIosSafari(): boolean {
  if (typeof window === 'undefined') return false;
  const ua = window.navigator.userAgent;
  const isIos = /iPhone|iPad|iPod/i.test(ua);
  const isStandalone =
    window.matchMedia('(display-mode: standalone)').matches ||
    Boolean((window.navigator as { standalone?: boolean }).standalone);
  return isIos && !isStandalone;
}

export function PwaInstallPrompt() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [iosGuide, setIosGuide] = useState(false);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const visits = Number(window.localStorage.getItem('duozen_visit_count') ?? '0') + 1;
    window.localStorage.setItem('duozen_visit_count', String(visits));
    const dismissed = window.localStorage.getItem('duozen_install_dismissed') === '1';

    if (visits >= 2 && !dismissed && isIosSafari()) {
      setIosGuide(true);
      setVisible(true);
    }

    const handler = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
      if (visits >= 2 && !dismissed) {
        setVisible(true);
      }
    };

    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  const handleInstall = async () => {
    if (!deferredPrompt) return;
    await deferredPrompt.prompt();
    await deferredPrompt.userChoice;
    setVisible(false);
    setDeferredPrompt(null);
  };

  const handleDismiss = () => {
    window.localStorage.setItem('duozen_install_dismissed', '1');
    setVisible(false);
  };

  return (
    <AnimatePresence>
      {visible ? (
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 20 }}
          className="fixed bottom-[calc(4.5rem+env(safe-area-inset-bottom))] left-4 right-4 z-40 mx-auto max-w-md rounded-2xl border border-[#c77dff]/30 bg-[var(--dz-surface)]/95 p-4 shadow-2xl backdrop-blur-xl md:bottom-6 md:left-auto md:right-6"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#9d4edd] to-[#ff79c6] text-white">
                {iosGuide ? <Share className="h-5 w-5" /> : <Download className="h-5 w-5" />}
              </div>
              <div>
                <p className="text-sm font-semibold">Add DuoZen to Home Screen</p>
                <p className="text-xs text-[var(--dz-muted)]">
                  {iosGuide
                    ? 'Tap Share in Safari, then choose "Add to Home Screen" for full-screen app mode.'
                    : 'Instant full-screen access & Daily Drop reminders on Android & Desktop.'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleDismiss}
              aria-label="Dismiss install prompt"
              className="rounded-lg p-1 text-[var(--dz-muted)] hover:text-[var(--dz-text)]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          {!iosGuide ? (
            <div className="mt-3 flex justify-end gap-2">
              <button
                type="button"
                onClick={handleInstall}
                className="rounded-xl bg-gradient-to-r from-[#9d4edd] to-[#ff79c6] px-4 py-2 text-xs font-semibold text-white shadow-lg"
              >
                Install App
              </button>
            </div>
          ) : null}
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
