'use client';

import { createContext, useContext, useSyncExternalStore, type ReactNode } from 'react';
import { DEFAULT_PREFS, KEYS, parsePrefs, readRaw, serializePrefs, writeRaw } from '@/lib/storage';
import type { Prefs } from '@/lib/types';

let snapshot = DEFAULT_PREFS;
let initialized = false;
const listeners = new Set<() => void>();

function apply(prefs: Prefs) {
  snapshot = prefs;
  const root = document.documentElement;
  if (prefs.largeText) root.dataset.text = 'large';
  else delete root.dataset.text;
  if (prefs.highContrast) root.dataset.contrast = 'high';
  else delete root.dataset.contrast;
  document.querySelector('meta[name="theme-color"]')?.setAttribute(
    'content', prefs.highContrast ? '#000000' : '#1D4ED8',
  );
  listeners.forEach((fn) => fn());
}

function subscribe(fn: () => void) {
  if (!initialized) {
    initialized = true;
    apply(parsePrefs(readRaw(KEYS.prefs)));
  }
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

function update(patch: Partial<Prefs>) {
  const prefs = { ...snapshot, ...patch };
  apply(prefs);
  writeRaw(KEYS.prefs, serializePrefs(prefs));
}

const Context = createContext(DEFAULT_PREFS);

export function AccessibilityProvider({ children }: { children: ReactNode }) {
  const prefs = useSyncExternalStore(subscribe, () => snapshot, () => DEFAULT_PREFS);
  return <Context.Provider value={prefs}>{children}</Context.Provider>;
}

export function useAccessibility() {
  return {
    prefs: useContext(Context),
    setLargeText: (largeText: boolean) => update({ largeText }),
    setHighContrast: (highContrast: boolean) => update({ highContrast }),
  };
}
