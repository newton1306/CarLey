import { useCallback, useEffect, useRef, useState } from 'react';

export function useSwUpdate() {
  const [swUpdateReady, setSwUpdateReady] = useState(false);
  const waitingWorkerRef = useRef<ServiceWorker | null>(null);
  const userRequestedReloadRef = useRef(false);

  useEffect(() => {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
    let mounted = true;
    let refreshing = false;

    const markWaiting = (worker: ServiceWorker | null) => {
      if (!mounted || !worker) return;
      waitingWorkerRef.current = worker;
      setSwUpdateReady(true);
    };

    const handleControllerChange = () => {
      if (!userRequestedReloadRef.current || refreshing) return;
      refreshing = true;
      window.location.reload();
    };

    navigator.serviceWorker.addEventListener('controllerchange', handleControllerChange);

    let cleanupVisibility: (() => void) | null = null;
    void navigator.serviceWorker.getRegistration().then((reg) => {
      if (!mounted || !reg) return;
      if (reg.waiting) {
        markWaiting(reg.waiting);
      }
      reg.addEventListener('updatefound', () => {
        const installing = reg.installing;
        if (!installing) return;
        installing.addEventListener('statechange', () => {
          if (installing.state === 'installed' && navigator.serviceWorker.controller) {
            markWaiting(installing);
          }
        });
      });

      const checkUpdate = () => {
        if (document.visibilityState === 'hidden') return;
        void reg.update().catch(() => {});
      };
      void reg.update().catch(() => {});
      document.addEventListener('visibilitychange', checkUpdate);
      window.addEventListener('online', checkUpdate);
      cleanupVisibility = () => {
        document.removeEventListener('visibilitychange', checkUpdate);
        window.removeEventListener('online', checkUpdate);
      };
    });

    return () => {
      mounted = false;
      cleanupVisibility?.();
      navigator.serviceWorker.removeEventListener('controllerchange', handleControllerChange);
    };
  }, []);

  const applySwUpdate = useCallback(() => {
    const waiting = waitingWorkerRef.current;
    if (!waiting) return;
    userRequestedReloadRef.current = true;
    waiting.postMessage({ type: 'SKIP_WAITING' });
  }, []);

  return { swUpdateReady, applySwUpdate };
}
