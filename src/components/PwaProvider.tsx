'use client';

import { useEffect } from 'react';
import { APP_VERSION } from '@/lib/config';
import { captureInstallPrompt, clearInstallPrompt } from '@/lib/hooks';
import { startQueueSync } from '@/lib/offlineQueue';

async function setupWorker() {
  const sw = navigator.serviceWorker;
  if (!sw) return;
  if (process.env.NODE_ENV !== 'production') {
    const registrations = await sw.getRegistrations();
    await Promise.all(registrations.map((item) => item.unregister()));
    return;
  }
  await sw.register('/sw.js?v=' + encodeURIComponent(APP_VERSION));
  const registration = await sw.ready;
  const urls = performance.getEntriesByType('resource')
    .map(({ name }) => name)
    .filter((name) => name.startsWith(location.origin + '/_next/static/'));
  registration.active?.postMessage({ type: 'CACHE_URLS', urls });
}

export function PwaProvider() {
  useEffect(() => {
    const stop = startQueueSync();
    window.addEventListener('beforeinstallprompt', captureInstallPrompt);
    window.addEventListener('appinstalled', clearInstallPrompt);
    const load = () => { void setupWorker().catch(() => console.warn('Offline setup failed.')); };
    if (document.readyState === 'complete' || process.env.NODE_ENV !== 'production') load();
    else window.addEventListener('load', load, { once: true });
    return () => {
      stop();
      window.removeEventListener('load', load);
      window.removeEventListener('beforeinstallprompt', captureInstallPrompt);
      window.removeEventListener('appinstalled', clearInstallPrompt);
    };
  }, []);
  return null;
}
