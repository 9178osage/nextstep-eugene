import { afterEach, expect, it, vi } from 'vitest';
import bundle from '@/data/resources.json';
import { KEYS } from '@/lib/storage';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.useRealTimers();
  localStorage.clear();
});

function loadService(remote: boolean) {
  vi.resetModules();
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', remote ? 'https://example.org' : '');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', remote ? 'public' : '');
  return import('@/lib/dataService');
}

it('merges local admin edits without fetching and retains changes in memory when storage fails', async () => {
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  const service = await loadService(false);
  const local = await import('@/lib/localStore');
  const listener = vi.fn();
  const before = service.getServerSnapshot();
  const place = before.resources[0];
  const stop = service.subscribe(listener);
  try {
    expect(local.saveLocalResource({ ...place, published: false })).toBe(true);
    expect(service.getSnapshot().resources.some((r) => r.id === place.id)).toBe(false);
    expect(service.getAllForAdmin().find((r) => r.id === place.id)?.published).toBe(false);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('Full'); });
    const added = { ...place, id: 'new-place' };
    expect(local.saveLocalResource(added)).toBe(false);
    expect(service.getSnapshot().source).toBe('local');
    expect(service.getSnapshot().resources.at(-1)).toEqual(added);
    expect(service.getSnapshot()).toBe(service.getSnapshot());
    expect(service.getServerSnapshot()).toBe(before);
    expect(listener).toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  } finally {
    stop();
  }
});

it('discards invalid snapshot dates before the offline views can render them', async () => {
  const service = await loadService(true);
  const snapshot = (fetchedAt: string) => JSON.stringify({
    schemaVersion: 1, source: 'supabase', fetchedAt, resources: [bundle.resources[0]],
  });
  for (const date of ['2026', '2026-02-30', '2026-02-29T12:00:00Z', '2026-05-04 09:00:00Z']) {
    expect(service.parseSnapshot(snapshot(date))).toBeNull();
  }
  for (const date of ['2028-02-29', '2026-05-04T09:00:00-07:00', '2026-05-04T09:00:00.123Z']) {
    expect(service.parseSnapshot(snapshot(date))?.fetchedAt).toBe(date);
  }
  localStorage.setItem(KEYS.snapshot, snapshot('2026'));
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Offline')));
  const stop = service.subscribe(vi.fn());
  try {
    await service.refresh();
    expect(service.getSnapshot()).toEqual(service.getServerSnapshot());
  } finally {
    stop();
  }
});

it('shows a snapshot immediately, saves valid online updates and refreshes on reconnect', async () => {
  const service = await loadService(true);
  const snapshot = {
    source: 'supabase', schemaVersion: 1, fetchedAt: '2026-01-01T00:00:00Z',
    resources: [bundle.resources[0], { ...bundle.resources[1], published: false }],
  };
  localStorage.setItem(KEYS.snapshot, JSON.stringify(snapshot));
  const fetch = vi.fn()
    .mockResolvedValueOnce(Response.json({ source: 'supabase', resources: [bundle.resources[2]] }))
    .mockResolvedValueOnce(Response.json({ source: 'supabase', resources: [bundle.resources[3]] }))
    .mockResolvedValueOnce(Response.json({ source: 'supabase', resources: [] }));
  vi.stubGlobal('fetch', fetch);
  const stop = service.subscribe(vi.fn());
  try {
    expect(service.getSnapshot()).toEqual({
      source: 'snapshot', resources: [bundle.resources[0]], fetchedAt: snapshot.fetchedAt, refreshing: true,
    });
    const first = service.refresh();
    expect(service.refresh()).toBe(first);
    await first;
    expect(fetch).toHaveBeenCalledExactlyOnceWith('/api/resources', expect.anything());
    const saved = service.parseSnapshot(localStorage.getItem(KEYS.snapshot));
    expect(saved?.resources).toEqual([bundle.resources[2]]);
    expect(service.getSnapshot()).toEqual({
      source: 'supabase', resources: [bundle.resources[2]], fetchedAt: saved?.fetchedAt, refreshing: false,
    });

    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('Full'); });
    window.dispatchEvent(new Event('online'));
    expect(fetch).toHaveBeenCalledTimes(2);
    await service.refresh();
    const current = service.getSnapshot();
    expect(current.resources).toEqual([bundle.resources[3]]);
    await service.refresh();
    expect(service.getSnapshot()).toEqual(current);
  } finally {
    stop();
  }
  window.dispatchEvent(new Event('online'));
  expect(fetch).toHaveBeenCalledTimes(3);
});

it('keeps bundled places on timeout when no valid snapshot exists', async () => {
  const service = await loadService(true);
  vi.useFakeTimers();
  vi.stubGlobal('fetch', (_url: string, { signal }: RequestInit) => new Promise((_, reject) => {
    signal?.addEventListener('abort', () => reject(new Error('Timed out')));
  }));
  localStorage.setItem(KEYS.snapshot, '{bad json');
  const stop = service.subscribe(vi.fn());
  try {
    const pending = service.refresh();
    expect(service.getSnapshot().refreshing).toBe(true);
    await vi.advanceTimersByTimeAsync(10_000);
    await pending;
    expect(service.getSnapshot()).toEqual(service.getServerSnapshot());
  } finally {
    stop();
  }
});

it('replaces local overrides from a different tab and forgets failed saves on clear', async () => {
  const service = await loadService(false);
  const local = await import('@/lib/localStore');
  const stop = service.subscribe(vi.fn());
  try {
    const place = service.getServerSnapshot().resources[0];
    localStorage.setItem(KEYS.localResources, JSON.stringify({
      version: 1, upserts: { [place.id]: { ...place, published: false } },
    }));
    window.dispatchEvent(new StorageEvent('storage', { key: KEYS.localResources }));
    expect(service.getSnapshot().resources.some((r) => r.id === place.id)).toBe(false);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => { throw new Error('Full'); });
    expect(local.saveLocalResource({ ...place, id: 'unsaved' })).toBe(false);
    expect(service.getSnapshot().resources.at(-1)?.id).toBe('unsaved');
    localStorage.removeItem(KEYS.localResources);
    window.dispatchEvent(new StorageEvent('storage', { key: KEYS.localResources }));
    expect(service.getSnapshot()).toBe(service.getServerSnapshot());
    expect(local.getLocalUpserts()).toEqual({});
  } finally {
    stop();
  }
});

it('picks up newer snapshots across tabs and never writes a response started before a clear', async () => {
  const service = await loadService(true);
  const snapshot = JSON.stringify({
    schemaVersion: 1, source: 'supabase', fetchedAt: '2026-01-01', resources: [bundle.resources[1]],
  });
  let finish!: (response: Response) => void;
  vi.stubGlobal('fetch', vi.fn()
    .mockResolvedValueOnce(Response.json({ source: 'supabase', resources: [bundle.resources[0]] }))
    .mockImplementationOnce(() => new Promise<Response>((resolve) => { finish = resolve; }))
    .mockRejectedValue(new Error('Offline')));
  const stop = service.subscribe(vi.fn());
  try {
    await service.refresh();
    localStorage.setItem(KEYS.snapshot, snapshot);
    window.dispatchEvent(new StorageEvent('storage', { key: KEYS.snapshot }));
    expect(service.getSnapshot().resources).toEqual([bundle.resources[1]]);
    const pending = service.refresh();
    localStorage.removeItem(KEYS.snapshot);
    window.dispatchEvent(new StorageEvent('storage', { key: KEYS.snapshot }));
    expect(service.getSnapshot()).toBe(service.getServerSnapshot());
    finish(Response.json({ source: 'supabase', resources: [bundle.resources[2]] }));
    await pending;
    expect(service.getSnapshot()).toBe(service.getServerSnapshot());
    expect(localStorage.getItem(KEYS.snapshot)).toBeNull();
  } finally {
    stop();
  }
  localStorage.setItem(KEYS.snapshot, snapshot);
  const unsubscribe = service.subscribe(vi.fn());
  try {
    await service.refresh();
    expect(service.getSnapshot().resources).toEqual([bundle.resources[1]]);
  } finally {
    unsubscribe();
  }
});
