import { useCallback, useEffect, useState } from 'react';
import { registerSW } from 'virtual:pwa-register';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

let swRegistered = false;
let updateSWFn: ((reloadPage?: boolean) => Promise<void>) | null = null;
const swListeners = new Set<
  (state: { offlineReady: boolean; needRefresh: boolean }) => void
>();
let swSnapshot = { offlineReady: false, needRefresh: false };

function emitSwSnapshot(next: { offlineReady: boolean; needRefresh: boolean }) {
  swSnapshot = next;
  swListeners.forEach((listener) => listener(swSnapshot));
}

export function initVoxFormlyServiceWorker() {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator) || swRegistered) {
    return;
  }
  swRegistered = true;
  updateSWFn = registerSW({
    immediate: true,
    onOfflineReady() {
      emitSwSnapshot({ ...swSnapshot, offlineReady: true });
    },
    onNeedRefresh() {
      emitSwSnapshot({ ...swSnapshot, needRefresh: true });
    },
    onRegisterError(err) {
      console.warn('VoxFormly Service Worker registration skipped/failed:', err);
    },
  });
}

export function useServiceWorkerStatus() {
  const [status, setStatus] = useState(swSnapshot);

  useEffect(() => {
    initVoxFormlyServiceWorker();
    swListeners.add(setStatus);
    setStatus(swSnapshot);
    return () => {
      swListeners.delete(setStatus);
    };
  }, []);

  const dismissOfflineReady = useCallback(() => {
    emitSwSnapshot({ ...swSnapshot, offlineReady: false });
  }, []);

  const applyUpdate = useCallback(async () => {
    if (updateSWFn) {
      await updateSWFn(true);
    } else {
      window.location.reload();
    }
  }, []);

  return {
    offlineReady: status.offlineReady,
    needRefresh: status.needRefresh,
    dismissOfflineReady,
    applyUpdate,
  };
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIOS, setIsIOS] = useState(false);

  useEffect(() => {
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    setIsInstalled(isStandalone);

    const userAgent = window.navigator.userAgent.toLowerCase();
    setIsIOS(/iphone|ipad|ipod/.test(userAgent));

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  const install = async () => {
    if (!deferredPrompt) return false;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setIsInstalled(true);
      setDeferredPrompt(null);
      return true;
    }
    return false;
  };

  return {
    isInstallable: !!deferredPrompt,
    isInstalled,
    isIOS,
    install,
  };
}

export function useOnlineStatus() {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  return isOnline;
}
