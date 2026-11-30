import React, { useEffect, useState } from 'react';
import { Download, RefreshCw, ShieldCheck, WifiOff, X } from 'lucide-react';
import {
  useOnlineStatus,
  usePWAInstall,
  useServiceWorkerStatus,
} from '../hooks/usePWA';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => {
          void install();
        }}
        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-violet-200 bg-violet-50 px-3 py-1.5 text-xs font-semibold text-violet-800 hover:bg-violet-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
      >
        <Download className="h-3.5 w-3.5 text-violet-700" />
        <span>Install App</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-violet-200 bg-violet-50 px-3 py-1.5 text-xs font-semibold text-violet-800 hover:bg-violet-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Download className="h-3.5 w-3.5 text-violet-700" />
          <span className="hidden sm:inline">Install App</span>
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
            <div className="w-full max-w-sm rounded-2xl border border-violet-100 bg-white p-6 shadow-xl">
              <h3 className="font-display text-lg font-bold text-indigo-950">
                Install VoxFormly on iPhone / iPad
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">
                1. Tap the <strong>Share</strong> icon in Safari&apos;s toolbar.
                <br />
                2. Scroll down and tap <strong>Add to Home Screen</strong>.
              </p>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-4 min-h-[40px] w-full rounded-xl bg-violet-600 py-2 text-sm font-semibold text-white hover:bg-violet-700 cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  const { offlineReady, needRefresh, dismissOfflineReady, applyUpdate } =
    useServiceWorkerStatus();

  useEffect(() => {
    if (!offlineReady) return;
    const timer = window.setTimeout(() => {
      dismissOfflineReady();
    }, 5500);
    return () => window.clearTimeout(timer);
  }, [offlineReady, dismissOfflineReady]);

  if (!isOnline) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="fixed bottom-20 left-3 z-40 flex max-w-[calc(100vw-6rem)] items-center gap-2 rounded-xl border border-amber-300 bg-amber-500 px-3.5 py-2 text-xs font-semibold text-white shadow-lg md:bottom-5 md:left-5"
      >
        <WifiOff className="h-4 w-4 shrink-0" />
        <span>
          Offline Mode — Cached interface &amp; saved form progress stay accessible.
        </span>
      </div>
    );
  }

  if (needRefresh) {
    return (
      <div
        role="status"
        className="fixed bottom-20 left-3 z-40 flex items-center gap-2.5 rounded-xl border border-violet-200 bg-white px-3.5 py-2 text-xs font-semibold text-indigo-950 shadow-lg md:bottom-5 md:left-5"
      >
        <RefreshCw className="h-3.5 w-3.5 text-violet-600 shrink-0" />
        <span>App update ready</span>
        <button
          type="button"
          onClick={() => {
            void applyUpdate();
          }}
          className="rounded-lg bg-violet-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-violet-700 cursor-pointer"
        >
          Refresh
        </button>
      </div>
    );
  }

  if (offlineReady) {
    return (
      <div
        role="status"
        className="fixed bottom-20 left-3 z-40 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-900 shadow-md md:bottom-5 md:left-5"
      >
        <ShieldCheck className="h-4 w-4 text-emerald-700 shrink-0" />
        <span>Cached for offline form access</span>
        <button
          type="button"
          onClick={dismissOfflineReady}
          aria-label="Dismiss offline ready notice"
          className="rounded p-0.5 text-emerald-700 hover:bg-emerald-100 cursor-pointer"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    );
  }

  return null;
};
