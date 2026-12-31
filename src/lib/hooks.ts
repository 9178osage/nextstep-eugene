import { useSyncExternalStore } from 'react';
import { STATUS_TICK_MS } from './config';
import { queue } from './offlineQueue';
import { parseCategoryParam } from './resourceList';
import type { CategoryId } from './types';

type Listener = () => void;

function subscribeOnline(listener: Listener): () => void {
  window.addEventListener('online', listener);
  window.addEventListener('offline', listener);
  return () => {
    window.removeEventListener('online', listener);
    window.removeEventListener('offline', listener);
  };
}

export function useOnline(): boolean {
  return useSyncExternalStore(subscribeOnline, () => navigator.onLine, () => true);
}

// All cards share one clock. Stop it while hidden and publish a fresh time on return.
const clockListeners = new Set<Listener>();
let now: Date | null = null;
let timer: number | undefined;

function tick(): void {
  now = new Date();
  clockListeners.forEach((listener) => listener());
}

function updateClock(): void {
  window.clearInterval(timer);
  if (!document.hidden) {
    tick();
    timer = window.setInterval(tick, STATUS_TICK_MS);
  }
}

function subscribeClock(listener: Listener): () => void {
  clockListeners.add(listener);
  if (clockListeners.size === 1) {
    document.addEventListener('visibilitychange', updateClock);
    updateClock();
  }
  return () => {
    clockListeners.delete(listener);
    if (!clockListeners.size) {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', updateClock);
      now = null;
    }
  };
}

export function useNow(): Date | null {
  return useSyncExternalStore(subscribeClock, () => now, () => null);
}

type Category = CategoryId | 'all';
const categoryListeners = new Set<Listener>();

function subscribeCategory(listener: Listener): () => void {
  categoryListeners.add(listener);
  window.addEventListener('popstate', listener);
  return () => {
    categoryListeners.delete(listener);
    window.removeEventListener('popstate', listener);
  };
}

function setCategory(category: Category): void {
  const url = new URL(location.href);
  if (category === 'all') url.searchParams.delete('category');
  else url.searchParams.set('category', category);
  history.replaceState(history.state, '', url);
  categoryListeners.forEach((listener) => listener());
}

// A same-page navigation should keep the filtered view in Back history.
// Neither pushState nor replaceState fires popstate, so notify the store directly.
export function navigateToAllCategories(): void {
  history.pushState(null, '', '/');
  categoryListeners.forEach((listener) => listener());
}

export function useUrlCategory(): [Category, typeof setCategory] {
  const category = useSyncExternalStore<Category>(
    subscribeCategory, () => parseCategoryParam(location.search), () => 'all',
  );
  return [category, setCategory];
}

export function usePendingCount(): number {
  return useSyncExternalStore(queue.subscribe, queue.pendingCount, () => 0);
}

const standaloneQuery = '(display-mode: standalone)';

function subscribeStandalone(listener: Listener): () => void {
  const media = window.matchMedia?.(standaloneQuery);
  media?.addEventListener('change', listener);
  return () => media?.removeEventListener('change', listener);
}

function isStandalone(): boolean {
  const ios = navigator as Navigator & { standalone?: boolean };
  return ios.standalone === true || window.matchMedia?.(standaloneQuery).matches === true;
}

export function useStandalone(): boolean {
  return useSyncExternalStore(subscribeStandalone, isStandalone, () => false);
}

export interface InstallPrompt extends Event {
  prompt(): Promise<unknown>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const installListeners = new Set<Listener>();
let promptEvent: InstallPrompt | null = null;

export function captureInstallPrompt(event: Event): void {
  event.preventDefault();
  promptEvent = event as InstallPrompt;
  installListeners.forEach((listener) => listener());
}

export function clearInstallPrompt(): void {
  promptEvent = null;
  installListeners.forEach((listener) => listener());
}

function subscribeInstallPrompt(listener: Listener): () => void {
  installListeners.add(listener);
  return () => installListeners.delete(listener);
}

export function useInstallPrompt(): InstallPrompt | null {
  return useSyncExternalStore(subscribeInstallPrompt, () => promptEvent, () => null);
}

const offlineListeners = new Set<Listener>();
let offlineReady = false;
let statusPort: MessagePort | undefined;
let observedWorker: ServiceWorkerContainer | undefined;

function setOfflineReady(ready: boolean): void {
  if (ready === offlineReady) return;
  offlineReady = ready;
  offlineListeners.forEach((listener) => listener());
}

function checkOfflineReady(event?: Event): void {
  statusPort?.close();
  statusPort = undefined;
  const controller = observedWorker?.controller;
  if (!controller || event?.type === 'controllerchange') setOfflineReady(false);
  if (!controller) return;
  try {
    // Only the controlling worker knows which assets its cached pages require.
    const { port1, port2 } = new MessageChannel();
    statusPort = port1;
    port1.onmessage = ({ data }) => {
      if (port1 === statusPort) setOfflineReady(data === true);
    };
    controller.postMessage({ type: 'CHECK_OFFLINE', online: navigator.onLine }, [port2]);
  } catch {
    statusPort?.close();
    setOfflineReady(false);
  }
}

function subscribeOfflineReady(listener: Listener): () => void {
  offlineListeners.add(listener);
  if (offlineListeners.size === 1) {
    observedWorker = navigator.serviceWorker;
    observedWorker?.addEventListener('controllerchange', checkOfflineReady);
    window.addEventListener('online', checkOfflineReady);
    window.addEventListener('offline', checkOfflineReady);
    document.addEventListener('visibilitychange', checkOfflineReady);
    checkOfflineReady();
  }
  return () => {
    offlineListeners.delete(listener);
    if (!offlineListeners.size) {
      observedWorker?.removeEventListener('controllerchange', checkOfflineReady);
      window.removeEventListener('online', checkOfflineReady);
      window.removeEventListener('offline', checkOfflineReady);
      observedWorker = undefined;
      document.removeEventListener('visibilitychange', checkOfflineReady);
      statusPort?.close();
      statusPort = undefined;
      offlineReady = false;
    }
  };
}

export function useOfflineReady(): boolean {
  return useSyncExternalStore(subscribeOfflineReady, () => offlineReady, () => false);
}
