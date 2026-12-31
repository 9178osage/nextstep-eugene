import { useSyncExternalStore } from 'react';
import bundle from '@/data/resources.json';
import { APP_MODE, NETWORK_TIMEOUT_MS, SNAPSHOT_SCHEMA_VERSION } from './config';
import { dayIndexFromDate } from './hoursEngine';
import { getLocalUpserts, subscribeLocalStore } from './localStore';
import { KEYS, readLocalValue, subscribeLocalChanges, writeLocalValue } from './storage';
import type { Resource, ResourceSnapshot } from './types';
import { sanitizeResources } from './validation';

export type DataSource = 'bundled' | 'snapshot' | 'supabase' | 'local';
export interface ResourceState {
  resources: Resource[];
  source: DataSource;
  fetchedAt: string | null;
  refreshing: boolean;
}

export type RefreshOutcome =
  | { kind: 'success'; resources: unknown[]; at: string }
  | { kind: 'network_error' | 'timeout' }
  | { kind: 'http_error'; status: number };

export function mergeLocalOverrides(
  bundled: Resource[],
  upserts: Record<string, Resource>,
): Resource[] {
  const byId = new Map(bundled.map((resource) => [resource.id, resource]));
  for (const resource of Object.values(upserts)) byId.set(resource.id, resource);
  return [...byId.values()];
}

export function publicOnly(resources: readonly Resource[]): Resource[] {
  return resources.filter((resource) => resource.published);
}

function validPlaces(inputs: unknown[]): Resource[] {
  const { valid, invalid } = sanitizeResources(inputs);
  for (const { index } of invalid) console.warn('Skipped an invalid place at index', index);
  return valid;
}

function isSnapshotDate(value: unknown): value is string {
  // Date.parse also accepts partial dates and rolls invalid days into the next month.
  if (typeof value !== 'string' || dayIndexFromDate(value.slice(0, 10)) === null) return false;
  if (value.length === 10) return true;
  return /^T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value.slice(10))
    && Number.isFinite(Date.parse(value));
}

export function parseSnapshot(raw: string | null): ResourceSnapshot | null {
  if (!raw) return null;
  try {
    const data = JSON.parse(raw);
    if (data?.schemaVersion !== SNAPSHOT_SCHEMA_VERSION || data.source !== 'supabase') return null;
    const { fetchedAt, schemaVersion, source } = data;
    if (!isSnapshotDate(fetchedAt)) return null;
    if (!Array.isArray(data.resources)) return null;
    const resources = validPlaces(data.resources);
    if (data.resources.length > 0 && resources.length === 0) return null;
    return { schemaVersion, source, fetchedAt, resources };
  } catch {
    return null;
  }
}

export function serializeSnapshot(snapshot: ResourceSnapshot): string {
  return JSON.stringify(snapshot);
}

export function decideRefresh(current: ResourceState, outcome: RefreshOutcome): ResourceState {
  if (outcome.kind === 'success') {
    const valid = validPlaces(outcome.resources);
    if (valid.length) {
      return {
        resources: publicOnly(valid), source: 'supabase', fetchedAt: outcome.at, refreshing: false,
      };
    }
  }
  return current.refreshing ? { ...current, refreshing: false } : current;
}

const bundled = validPlaces(bundle.resources);
const initial: ResourceState = {
  resources: publicOnly(bundled), source: 'bundled', fetchedAt: bundle.updatedAt, refreshing: false,
};
const listeners = new Set<() => void>();
let state = initial;
let active: Promise<void> | null = null;
let stopLocal: (() => void) | undefined;
let loaded: string | null | undefined;

export function getAllForAdmin(): Resource[] {
  return mergeLocalOverrides(bundled, getLocalUpserts());
}

function publish(next: ResourceState): void {
  if (state === next) return;
  state = next;
  listeners.forEach((listener) => listener());
}

function loadLocal(): void {
  const upserts = getLocalUpserts();
  if (!Object.keys(upserts).length) {
    publish(initial);
    return;
  }
  const resources = publicOnly(mergeLocalOverrides(bundled, upserts));
  publish({ ...initial, source: 'local', resources });
}

function loadSnapshot(cleared = false): void {
  const raw = readLocalValue(KEYS.snapshot);
  if (!cleared && loaded === raw) return;
  loaded = raw;
  // A request started before another tab cleared or replaced the snapshot is obsolete.
  active = null;
  const saved = parseSnapshot(raw);
  publish(saved?.resources.length ? {
    source: 'snapshot', resources: publicOnly(saved.resources),
    fetchedAt: saved.fetchedAt, refreshing: false,
  } : initial);
}

async function requestPlaces(): Promise<RefreshOutcome> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), NETWORK_TIMEOUT_MS);
  try {
    const response = await fetch('/api/resources', { signal: controller.signal });
    if (!response.ok) return { kind: 'http_error', status: response.status };
    const data = await response.json();
    if (data?.source !== 'supabase' || !Array.isArray(data.resources)) return { kind: 'network_error' };
    return { kind: 'success', resources: data.resources, at: new Date().toISOString() };
  } catch {
    return { kind: controller.signal.aborted ? 'timeout' : 'network_error' };
  } finally {
    clearTimeout(timeout);
  }
}

export function refresh(): Promise<void> {
  if (APP_MODE === 'local') {
    loadLocal();
    return Promise.resolve();
  }
  loadSnapshot();
  if (active) return active;
  const request = requestPlaces().then((outcome) => {
    loadSnapshot();
    if (active !== request) return;
    const next = decideRefresh(state, outcome);
    // A failed refresh retains the previous list and timestamp, even if its source is Supabase.
    if (next.resources !== state.resources && next.fetchedAt) {
      loaded = serializeSnapshot({
        schemaVersion: SNAPSHOT_SCHEMA_VERSION,
        source: 'supabase',
        fetchedAt: next.fetchedAt,
        resources: next.resources,
      });
      writeLocalValue(KEYS.snapshot, loaded);
    }
    publish(next);
  }).finally(() => { if (active === request) active = null; });
  active = request;
  publish({ ...state, refreshing: true });
  return active;
}

export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (listeners.size === 1) {
    if (APP_MODE === 'local') {
      stopLocal = subscribeLocalStore(loadLocal);
      loadLocal();
    } else {
      window.addEventListener('online', refresh);
      stopLocal = subscribeLocalChanges((key) => {
        if (key === null || key === KEYS.snapshot) loadSnapshot(key === null);
      });
      void refresh();
    }
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      stopLocal?.();
      window.removeEventListener('online', refresh);
    }
  };
}

export function getSnapshot(): ResourceState {
  return state;
}

export function getServerSnapshot(): ResourceState {
  return initial;
}

export function useResources(): ResourceState {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
