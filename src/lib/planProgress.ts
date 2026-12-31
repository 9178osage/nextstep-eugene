import { useSyncExternalStore } from 'react';
import data from '@/data/roadmap.json';
import { KEYS, readLocalValue, subscribeLocalChanges, writeLocalValue } from './storage';
import type { Roadmap } from './types';
import { validateRoadmap } from './validation';

const checked = validateRoadmap(data);
if (!checked.ok) throw new Error('Invalid bundled roadmap.');
export const roadmap: Roadmap = checked.value;
const validStepIds = new Set(roadmap.phases.flatMap(({ steps }) => steps.map(({ id }) => id)));

export function parseProgress(raw: string | null, validIds: ReadonlySet<string>): Set<string> {
  if (!raw) return new Set();
  try {
    const data = JSON.parse(raw);
    if (data?.version !== 1 || !Array.isArray(data.done)) return new Set();
    const done = new Set<string>();
    for (const id of data.done) {
      if (typeof id !== 'string') return new Set();
      if (validIds.has(id)) done.add(id);
    }
    return done;
  } catch {
    return new Set();
  }
}

export function serializeProgress(done: ReadonlySet<string>): string {
  return JSON.stringify({ version: 1, done: [...done].sort() });
}

export function toggleStep(done: ReadonlySet<string>, id: string): Set<string> {
  const next = new Set(done);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
}

export function phaseCounts(roadmap: Roadmap, done: ReadonlySet<string>) {
  return roadmap.phases.map(({ id, steps }) => ({
    phaseId: id,
    done: steps.filter((step) => done.has(step.id)).length,
    total: steps.length,
  }));
}

export function defaultExpandedPhaseId(roadmap: Roadmap, done: ReadonlySet<string>): string | null {
  return roadmap.phases.find(({ steps }) => steps.some(({ id }) => !done.has(id)))?.id ?? null;
}

interface Progress {
  done: ReadonlySet<string>;
  saveFailed: boolean;
}

const listeners = new Set<() => void>();
const empty: Progress = { done: new Set(), saveFailed: false };
let current = empty;
let previous: string | null = null;
let stop: (() => void) | undefined;

export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  stop ??= subscribeLocalChanges((key) => {
    if (key === null || key === KEYS.progress) listeners.forEach((fn) => fn());
  });
  return () => {
    listeners.delete(listener);
    if (!listeners.size) {
      stop?.();
      stop = undefined;
    }
  };
}

export function getServerSnapshot(): Progress {
  return empty;
}

export function getSnapshot(): Progress {
  const raw = readLocalValue(KEYS.progress);
  if (raw !== previous) {
    previous = raw;
    current = { done: parseProgress(raw, validStepIds), saveFailed: false };
  }
  return current;
}

function save(done: Set<string>): void {
  previous = serializeProgress(done);
  const saved = writeLocalValue(KEYS.progress, previous);
  current = { done, saveFailed: !saved };
  listeners.forEach((listener) => listener());
}

export function setStep(id: string, checked: boolean): void {
  const { done } = getSnapshot();
  if (validStepIds.has(id) && done.has(id) !== checked) save(toggleStep(done, id));
}

export function reset(): void {
  save(new Set());
}

export function usePlanProgress(): Progress {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
