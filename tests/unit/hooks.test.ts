import { createRequire } from 'node:module';
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import {
  captureInstallPrompt, clearInstallPrompt, navigateToAllCategories, useInstallPrompt, useNow, useOfflineReady,
  useOnline, useStandalone, useUrlCategory,
} from '@/lib/hooks';
import { getServerSnapshot, roadmap, setStep, usePlanProgress } from '@/lib/planProgress';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  history.replaceState(null, '', '/');
});

it('shares a minute timer, pauses when hidden, updates on return and stops on unmount', () => {
  vi.useFakeTimers();
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
  const first = renderHook(useNow);
  const second = renderHook(useNow);
  const start = first.result.current;
  expect(start?.getTime()).toBe(Date.now());
  expect(second.result.current).toBe(start);
  act(() => vi.advanceTimersByTime(59_999));
  expect(first.result.current).toBe(start);
  act(() => vi.advanceTimersByTime(1));
  const later = first.result.current;
  expect(later?.getTime()).toBe(Date.now());
  expect(later).toBe(second.result.current);
  hidden.mockReturnValue(true);
  act(() => { document.dispatchEvent(new Event('visibilitychange')); });
  act(() => vi.advanceTimersByTime(120_000));
  expect(first.result.current).toBe(later);
  hidden.mockReturnValue(false);
  act(() => { document.dispatchEvent(new Event('visibilitychange')); });
  expect(first.result.current?.getTime()).toBe(Date.now());
  first.unmount();
  second.unmount();
  expect(vi.getTimerCount()).toBe(0);
});

it('shares category URL changes, preserves other parameters and responds to history navigation', () => {
  history.replaceState({ test: true }, '', '/?keep=1&category=food#help');
  const { result } = renderHook(useUrlCategory);
  const other = renderHook(useUrlCategory);
  expect(result.current[0]).toBe('food');
  act(() => result.current[1]('health'));
  expect(other.result.current[0]).toBe('health');
  expect(location.search).toBe('?keep=1&category=health');
  expect(location.hash).toBe('#help');
  expect(history.state).toEqual({ test: true });
  act(() => result.current[1]('all'));
  expect(location.search).toBe('?keep=1');
  history.replaceState(null, '', '/?category=shelter');
  act(() => { window.dispatchEvent(new Event('popstate')); });
  expect(result.current[0]).toBe('shelter');
  const length = history.length;
  act(navigateToAllCategories);
  expect(location.search).toBe('');
  expect(history.length).toBe(length + 1);
  expect(result.current[0]).toBe('all');
  expect(other.result.current[0]).toBe('all');
});

it('tracks connectivity, install prompt and standalone mode', () => {
  const media = Object.assign(new EventTarget(), { matches: false });
  vi.stubGlobal('matchMedia', () => media);
  const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
  const { result } = renderHook(() => [useOnline(), useStandalone(), useInstallPrompt()]);
  expect(result.current).toEqual([true, false, null]);
  const event = new Event('beforeinstallprompt', { cancelable: true });
  act(() => {
    online.mockReturnValue(false);
    window.dispatchEvent(new Event('offline'));
    media.matches = true;
    media.dispatchEvent(new Event('change'));
    captureInstallPrompt(event);
  });
  expect(event.defaultPrevented).toBe(true);
  expect(result.current).toEqual([false, true, event]);
  act(clearInstallPrompt);
  expect(result.current[2]).toBeNull();
});

// Exercise the real worker's message handler without needing a browser service worker.
function statusController() {
  const addEventListener = vi.fn();
  vi.stubGlobal('self', { location: { href: 'https://example.org/sw.js?v=v2' }, addEventListener });
  const load = createRequire(import.meta.url);
  const path = load.resolve('../../public/sw.js');
  delete load.cache[path];
  load(path);
  const message = addEventListener.mock.calls.find(([name]) => name === 'message')![1];
  return {
    postMessage: (data: unknown, ports: MessagePort[]) =>
      message({ data, ports, waitUntil: (pending: Promise<void>) => pending }),
  };
}

it('checks the controlling worker’s pages, referenced chunks, manifest and icons on connectivity changes', async () => {
  const worker = Object.assign(new EventTarget(), { controller: null as object | null });
  vi.stubGlobal('navigator', { serviceWorker: worker, onLine: false });
  const pages = new Set(['/', '/info']);
  const main = '/_next/static/chunks/main.js';
  const missing = new Set<string>();
  const match = vi.fn(async (route: string, options: MultiCacheQueryOptions) => {
    if (options.cacheName?.endsWith('v1')) return new Response();
    if (options.cacheName === 'nse-pages-v2' && pages.has(route)) {
      return new Response('<script src="' + main + '"></script>');
    }
    if (options.cacheName === 'nse-static-v2' && !missing.has(route)) return new Response();
  });
  vi.stubGlobal('caches', { match });
  const { result, unmount } = renderHook(useOfflineReady);
  expect(result.current).toBe(false);
  expect(match).not.toHaveBeenCalled();
  worker.controller = statusController();
  await act(async () => { worker.dispatchEvent(new Event('controllerchange')); });
  expect(match).toHaveBeenCalledWith('/plan', { cacheName: 'nse-pages-v2', ignoreVary: true });
  expect(result.current).toBe(false);
  pages.add('/plan');
  act(() => { window.dispatchEvent(new Event('offline')); });
  await waitFor(() => expect(result.current).toBe(true));
  for (const path of [main, '/manifest.json', '/icons/icon-maskable-512.png']) {
    missing.add(path);
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });
    await waitFor(() => expect(result.current).toBe(false));
    missing.clear();
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });
    await waitFor(() => expect(result.current).toBe(true));
  }
  pages.clear();
  act(() => { document.dispatchEvent(new Event('visibilitychange')); });
  await waitFor(() => expect(result.current).toBe(false));
  unmount();
  match.mockClear();
  act(() => { worker.dispatchEvent(new Event('controllerchange')); });
  act(() => { window.dispatchEvent(new Event('online')); });
  act(() => { document.dispatchEvent(new Event('visibilitychange')); });
  expect(match).not.toHaveBeenCalled();
});

it('repairs only missing pages and assets when back online and never reopens fully cleared caches', async () => {
  const worker = Object.assign(new EventTarget(), { controller: statusController() });
  const browser = { serviceWorker: worker, onLine: false };
  vi.stubGlobal('navigator', browser);
  const chunk = '/_next/static/chunks/plan.js';
  const missing = new Set(['/plan', chunk]);
  let cleared = false;
  const fetch = vi.fn(async () => new Response('<script src="' + chunk + '"></script>'));
  vi.stubGlobal('fetch', fetch);
  const put = vi.fn(async (route: string) => { missing.delete(route); });
  const addAll = vi.fn(async (requests: Request[]) => {
    requests.forEach((request) => missing.delete(new URL(request.url).pathname));
  });
  const open = vi.fn(async () => ({ put, addAll }));
  vi.stubGlobal('caches', {
    has: async () => !cleared,
    match: async (path: string) => cleared || missing.has(path) ? undefined : new Response(),
    open,
  });
  const { result } = renderHook(useOfflineReady);
  expect(result.current).toBe(false);
  expect(open).not.toHaveBeenCalled();
  browser.onLine = true;
  act(() => { window.dispatchEvent(new Event('online')); });
  await waitFor(() => expect(result.current).toBe(true));
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(fetch).toHaveBeenCalledWith('/plan', { cache: 'reload', redirect: 'error' });
  expect(put).toHaveBeenCalledTimes(1);
  expect(addAll).toHaveBeenCalledTimes(1);
  expect(addAll.mock.calls[0][0].map(({ url }) => url)).toEqual(['https://example.org' + chunk]);
  expect(missing.size).toBe(0);
  cleared = true;
  open.mockClear();
  act(() => { document.dispatchEvent(new Event('visibilitychange')); });
  await waitFor(() => expect(result.current).toBe(false));
  expect(open).not.toHaveBeenCalled();
  expect(fetch).toHaveBeenCalledTimes(1);
});

it('ignores a pending cache lookup when the worker loses control', async () => {
  let reply!: MessagePort;
  const worker = Object.assign(new EventTarget(), {
    controller: { postMessage: (_: unknown, [port]: MessagePort[]) => { reply = port; } } as object | null,
  });
  vi.stubGlobal('navigator', { serviceWorker: worker });
  const { result, unmount } = renderHook(useOfflineReady);
  worker.controller = null;
  act(() => { worker.dispatchEvent(new Event('controllerchange')); });
  await act(async () => { reply.postMessage(true); reply.close(); });
  expect(result.current).toBe(false);
  unmount();
});

it('keeps progress in memory when persistence fails and leaves the server snapshot unchanged', () => {
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('Full'); });
  const id = roadmap.phases[0].steps[0].id;
  const { result } = renderHook(usePlanProgress);
  act(() => setStep(id, true));
  expect(result.current).toEqual({ done: new Set([id]), saveFailed: true });
  expect(getServerSnapshot()).toEqual({ done: new Set(), saveFailed: false });
  expect(fetch).not.toHaveBeenCalled();
});
