import { useCallback, useEffect, useRef, useState } from 'react';
import { registerSW } from 'virtual:pwa-register';

const CHECK_INTERVAL_MS = 30 * 60 * 1000; // 30 minutes
const FOCUS_THROTTLE_MS = 2 * 60 * 1000; // 2 minutes between focus checks

export interface PWAUpdateState {
  needRefresh: boolean;
  offlineReady: boolean;
  checking: boolean;
  applyUpdate: () => Promise<void>;
  dismissUpdate: () => void;
  checkForUpdates: () => Promise<'found' | 'up-to-date' | 'unsupported'>;
}

export function usePWAUpdate(): PWAUpdateState {
  const [needRefresh, setNeedRefresh] = useState(false);
  const [offlineReady, setOfflineReady] = useState(false);
  const [checking, setChecking] = useState(false);

  const updateSwRef = useRef<((reloadPage?: boolean) => Promise<void>) | null>(null);
  const registrationRef = useRef<ServiceWorkerRegistration | null>(null);
  const lastCheckAtRef = useRef<number>(0);

  useEffect(() => {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;

    let intervalId: number | null = null;

    const triggerSilentCheck = async () => {
      const reg = registrationRef.current;
      if (!reg || !navigator.onLine) return;
      const now = Date.now();
      if (now - lastCheckAtRef.current < FOCUS_THROTTLE_MS) return;
      lastCheckAtRef.current = now;
      try {
        await reg.update();
      } catch {
        // Ignore transient network errors during background check
      }
    };

    const updateSW = registerSW({
      immediate: true,
      onNeedRefresh() {
        setNeedRefresh(true);
      },
      onOfflineReady() {
        setOfflineReady(true);
      },
      onRegisteredSW(_swUrl, registration) {
        if (!registration) return;
        registrationRef.current = registration;
        lastCheckAtRef.current = Date.now();
        // Periodically check for new builds while the standalone desktop app stays open
        intervalId = window.setInterval(() => {
          if (navigator.onLine) {
            registration.update().catch(() => {});
          }
        }, CHECK_INTERVAL_MS);
      },
    });

    updateSwRef.current = updateSW;

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void triggerSilentCheck();
      }
    };

    const handleOnline = () => {
      void triggerSilentCheck();
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('online', handleOnline);

    return () => {
      if (intervalId !== null) window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('online', handleOnline);
    };
  }, []);

  const applyUpdate = useCallback(async () => {
    if (updateSwRef.current) {
      await updateSwRef.current(true);
    } else {
      window.location.reload();
    }
  }, []);

  const dismissUpdate = useCallback(() => {
    setNeedRefresh(false);
  }, []);

  const checkForUpdates = useCallback(async (): Promise<'found' | 'up-to-date' | 'unsupported'> => {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
      return 'unsupported';
    }
    setChecking(true);
    try {
      const reg =
        registrationRef.current ?? (await navigator.serviceWorker.getRegistration()) ?? null;
      if (!reg) return 'unsupported';
      registrationRef.current = reg;
      lastCheckAtRef.current = Date.now();
      await reg.update();
      if (reg.waiting || reg.installing) {
        setNeedRefresh(true);
        return 'found';
      }
      return 'up-to-date';
    } catch {
      return 'up-to-date';
    } finally {
      setChecking(false);
    }
  }, []);

  return {
    needRefresh,
    offlineReady,
    checking,
    applyUpdate,
    dismissUpdate,
    checkForUpdates,
  };
}
