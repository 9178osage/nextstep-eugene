import { afterEach, expect, it, vi } from 'vitest';
import { getSnapshot, setStep, subscribe } from '@/lib/planProgress';
import { KEYS } from '@/lib/storage';

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

it('rechecks progress before an edit and after a gap in subscriptions', () => {
  const listener = vi.fn();
  const stop = subscribe(listener);
  try {
    setStep('safe-sleep', true);
    expect(getSnapshot()).toBe(getSnapshot());
    // The other tab cleared progress. Its storage event has not arrived yet.
    localStorage.removeItem(KEYS.progress);
    setStep('food-today', true);
    expect(JSON.parse(localStorage.getItem(KEYS.progress)!).done).toEqual(['food-today']);
    listener.mockClear();
    window.dispatchEvent(new StorageEvent('storage', { key: KEYS.progress, storageArea: sessionStorage }));
    window.dispatchEvent(new StorageEvent('storage', { key: 'unrelated' }));
    expect(listener).not.toHaveBeenCalled();
    localStorage.clear();
    window.dispatchEvent(new StorageEvent('storage', { key: null }));
    expect(listener).toHaveBeenCalledOnce();
    expect(getSnapshot().done.size).toBe(0);
    setStep('safe-sleep', true);
  } finally {
    stop();
  }
  localStorage.clear();
  listener.mockClear();
  window.dispatchEvent(new StorageEvent('storage', { key: null }));
  expect(listener).not.toHaveBeenCalled();
  expect(getSnapshot().done.size).toBe(0);
});

it('retains progress in memory if reads and writes become blocked mid-session', () => {
  setStep('safe-sleep', true);
  vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => { throw new Error('Blocked'); });
  setStep('food-today', true);
  expect(getSnapshot()).toEqual({ saveFailed: true, done: new Set(['safe-sleep', 'food-today']) });
});
