import { useCallback, useEffect, useRef, useState } from 'react';
import { APP_VERSION } from '../lib/appVersion';

const ONE_HOUR_MS = 60 * 60 * 1000;
const MIN_CHECK_INTERVAL_MS = 10 * 1000;

export function usePWAUpdate() {
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);

  const registrationRef = useRef<ServiceWorkerRegistration | null>(null);
  const waitingWorkerRef = useRef<ServiceWorker | null>(null);
  const lastCheckAtRef = useRef<number>(0);
  const userTriggeredUpdateRef = useRef(false);

  const markWaitingWorker = useCallback((worker: ServiceWorker | null) => {
    if (!worker) return;
    waitingWorkerRef.current = worker;
    setUpdateAvailable(true);
  }, []);

  const inspectRegistration = useCallback(
    (reg: ServiceWorkerRegistration | undefined) => {
      if (!reg) return;
      registrationRef.current = reg;

      if (reg.waiting && navigator.serviceWorker.controller) {
        markWaitingWorker(reg.waiting);
      }

      if (reg.installing) {
        const installing = reg.installing;
        const onState = () => {
          if (installing.state === 'installed' && navigator.serviceWorker.controller) {
            markWaitingWorker(reg.waiting || installing);
          }
        };
        installing.addEventListener('statechange', onState);
      }
    },
    [markWaitingWorker]
  );

  const checkForUpdate = useCallback(
    async (force = false) => {
      if (typeof window === 'undefined') return;
      const now = Date.now();
      if (!force && now - lastCheckAtRef.current < MIN_CHECK_INTERVAL_MS) {
        return;
      }
      lastCheckAtRef.current = now;

      if ('serviceWorker' in navigator) {
        try {
          const reg =
            registrationRef.current || (await navigator.serviceWorker.getRegistration('/'));
          if (reg) {
            registrationRef.current = reg;
            await reg.update();
            inspectRegistration(reg);
          }
        } catch {
          // Ignore transient offline/network update failures
        }
      }

      try {
        const res = await fetch('/api/version', { cache: 'no-store' });
        if (res.ok) {
          const data = (await res.json()) as { version?: string };
          if (data.version && data.version !== APP_VERSION) {
            setUpdateAvailable(true);
          }
        }
      } catch {
        // Ignore network errors while offline
      }
    },
    [inspectRegistration]
  );

  useEffect(() => {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
      return;
    }

    let cleanupRegistration: (() => void) | undefined;
    let active = true;

    const attachToRegistration = (reg: ServiceWorkerRegistration) => {
      if (!active) return;
      inspectRegistration(reg);

      const onUpdateFound = () => {
        const nextWorker = reg.installing;
        if (!nextWorker) return;
        nextWorker.addEventListener('statechange', () => {
          if (nextWorker.state === 'installed' && navigator.serviceWorker.controller) {
            markWaitingWorker(reg.waiting || nextWorker);
          }
        });
      };

      reg.addEventListener('updatefound', onUpdateFound);
      cleanupRegistration = () => {
        reg.removeEventListener('updatefound', onUpdateFound);
      };
    };

    navigator.serviceWorker
      .getRegistration('/')
      .then((reg) => {
        if (reg) {
          attachToRegistration(reg);
        } else {
          return navigator.serviceWorker.ready.then((readyReg) => {
            attachToRegistration(readyReg);
          });
        }
      })
      .catch(() => {});

    // Check immediately on app launch
    void checkForUpdate(true);

    // Check automatically every hour
    const intervalId = window.setInterval(() => {
      void checkForUpdate(true);
    }, ONE_HOUR_MS);

    // Check whenever the user returns to the app
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void checkForUpdate(false);
      }
    };
    const onFocus = () => {
      void checkForUpdate(false);
    };
    const onOnline = () => {
      void checkForUpdate(true);
    };

    // Reload ONLY after user explicitly clicked "Mettre à jour"
    const onControllerChange = () => {
      if (userTriggeredUpdateRef.current) {
        window.location.reload();
      }
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('focus', onFocus);
    window.addEventListener('online', onOnline);
    navigator.serviceWorker.addEventListener('controllerchange', onControllerChange);

    return () => {
      active = false;
      cleanupRegistration?.();
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('online', onOnline);
      navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange);
    };
  }, [checkForUpdate, inspectRegistration, markWaitingWorker]);

  const applyUpdate = useCallback(async (beforeReload?: () => void) => {
    if (isUpdating) return;
    setIsUpdating(true);
    userTriggeredUpdateRef.current = true;

    try {
      beforeReload?.();
    } catch {
      // Never block update if callback throws
    }

    try {
      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map((key) => caches.delete(key)));
      }
    } catch {
      // Ignore cache clear failures
    }

    const reg = registrationRef.current;
    const waiting = waitingWorkerRef.current || reg?.waiting || null;

    if (waiting && 'serviceWorker' in navigator) {
      let reloaded = false;
      const fallbackTimer = window.setTimeout(() => {
        if (!reloaded) {
          reloaded = true;
          window.location.reload();
        }
      }, 1500);

      const handleChange = () => {
        if (!reloaded) {
          reloaded = true;
          window.clearTimeout(fallbackTimer);
          window.location.reload();
        }
      };

      navigator.serviceWorker.addEventListener('controllerchange', handleChange, { once: true });
      waiting.postMessage({ type: 'SKIP_WAITING' });
      return;
    }

    if (reg) {
      try {
        await reg.update();
      } catch {
        // ignore
      }
    }

    window.location.reload();
  }, [isUpdating]);

  return {
    updateAvailable,
    isUpdating,
    applyUpdate,
  };
}
