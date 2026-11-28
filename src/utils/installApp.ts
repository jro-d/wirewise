/**
 * Adding the web app to a phone's home screen. Chrome announces when it can be installed; the event can fire
 * before React mounts, so main.tsx imports this module first. iPhones have no event: the user adds it by hand.
 */
import { useEffect, useState } from 'react';

interface InstallPrompt extends Event {
  prompt: () => Promise<void>;
}

let deferred: InstallPrompt | null = null;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e as InstallPrompt;
    notify();
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    notify();
  });
}

export interface InstallState {
  /** The browser offers its install dialog */
  install: (() => void) | null;
  /** Already running from the home screen */
  installed: boolean;
  /** iPhone or iPad: installing is done from the Share menu */
  manualIos: boolean;
  /** The app is cached and opens without a connection */
  offlineReady: boolean;
}

export function useInstallApp(): InstallState {
  const [, setTick] = useState(0);
  const [offlineReady, setOfflineReady] = useState(false);

  useEffect(() => {
    const listener = () => setTick((t) => t + 1);
    listeners.add(listener);
    let live = true;
    // Resolves once a service worker has installed, which includes caching the app
    navigator.serviceWorker?.ready.then(() => live && setOfflineReady(true)).catch(() => {});
    return () => {
      live = false;
      listeners.delete(listener);
    };
  }, []);

  const installed = window.matchMedia?.('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
  return {
    install: deferred
      ? () => {
          const event = deferred;
          deferred = null;
          event?.prompt().finally(notify);
        }
      : null,
    installed,
    manualIos: ios && !installed && /^https?:$/.test(window.location.protocol),
    offlineReady,
  };
}
