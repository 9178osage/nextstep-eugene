import { afterEach, expect, it, vi } from 'vitest';
import { newUuid } from '@/lib/format';
import { addLocalReport, listLocalReports, updateLocalReportStatus } from '@/lib/localStore';
import { createQueue, parseQueue, type SendOutcome } from '@/lib/offlineQueue';
import { clearAppData, KEYS } from '@/lib/storage';
import { restHeaders, restRequest } from '@/lib/supabaseRest';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.useRealTimers();
  localStorage.clear();
});

const draft = { kind: 'helpful', resourceId: 'center' } as const;
const cloudKey = 'nse:report-queue:https://example.org';

it('persists before sending and includes a new report in an overlapping flush after a retry', async () => {
  let raw: string | null = null;
  let release!: (outcome: SendOutcome) => void;
  const gate = new Promise<SendOutcome>((resolve) => { release = resolve; });
  const calls: string[] = [];
  const queue = createQueue({
    read: () => raw, write: (text) => { raw = text; return true; },
    uuid: newUuid, now: () => new Date(), isOnline: () => true,
    sender: async (report) => {
      calls.push(report.id);
      expect(parseQueue(raw)[0]).toEqual(report);
      return calls.length === 1 ? gate : 'accepted';
    },
  });
  const counts: number[] = [];
  const stop = queue.subscribe(() => counts.push(queue.pendingCount()));
  queue.enqueue(draft);
  const first = queue.flush();
  await Promise.resolve();
  expect(calls).toHaveLength(1);
  queue.enqueue(draft);
  const second = queue.flush();
  expect(first).toBe(second);
  const ids = parseQueue(raw).map(({ id }) => id);
  release('retry');
  expect(await second).toEqual({ delivered: ids, dropped: [], kept: [] });
  expect(calls).toEqual([ids[0], ...ids]);
  expect(counts).toEqual([1, 2, 1, 0]);
  stop();
  queue.enqueue(draft);
  expect(counts).toHaveLength(4);
});

function sharedStore() {
  let raw: string | null = null;
  const read = () => raw;
  const write = vi.fn((text: string) => { raw = text; return true; });
  const deps = { read, write, uuid: newUuid, now: () => new Date(), isOnline: () => true };
  return { deps, clear: () => { raw = null; }, ids: () => parseQueue(raw).map(({ id }) => id) };
}

it('preserves both tabs’ reports and checks the shared limit even before a storage event', async () => {
  const { deps, ids } = sharedStore();
  const options = { ...deps, sender: async () => 'accepted' as const };
  const a = createQueue(options);
  const b = createQueue(options);
  const expected = Array.from({ length: 50 }, (_, index) => {
    const result = (index % 2 ? a : b).enqueue(draft);
    if (!result.ok) throw new Error('Expected room for another report');
    return result.report.id;
  });
  expect(ids()).toEqual(expected);
  expect(b.enqueue(draft)).toEqual({ ok: false, reason: 'full' });
  expect((await a.flush()).delivered).toEqual(expected);
  expect(await b.flush()).toEqual({ delivered: [], dropped: [], kept: [] });
});

it('does not remove a different report when another tab delivers the first one', async () => {
  const { deps, ids } = sharedStore();
  let release!: (result: SendOutcome) => void;
  const gate = new Promise<SendOutcome>((resolve) => { release = resolve; });
  const a = createQueue({ ...deps, sender: vi.fn().mockReturnValueOnce(gate).mockResolvedValue('retry') });
  const b = createQueue({ ...deps, sender: async () => 'accepted' });
  a.enqueue(draft);
  const [first] = ids();
  const pending = a.flush();
  await Promise.resolve();
  expect((await b.flush()).delivered).toEqual([first]);
  b.enqueue(draft);
  const [second] = ids();
  release('accepted');
  expect(await pending).toEqual({ delivered: [first], dropped: [], kept: [second] });
  expect(ids()).toEqual([second]);
});

it('honors a clear from another page both before sending and during a pending request', async () => {
  const { deps, clear } = sharedStore();
  let release!: (result: SendOutcome) => void;
  const gate = new Promise<SendOutcome>((resolve) => { release = resolve; });
  const sender = vi.fn(() => gate);
  const queue = createQueue({ ...deps, sender });
  queue.enqueue(draft);
  clear();
  expect((await queue.flush()).kept).toEqual([]);
  expect(sender).not.toHaveBeenCalled();
  queue.enqueue(draft);
  queue.enqueue(draft);
  const pending = queue.flush();
  await Promise.resolve();
  expect(sender).toHaveBeenCalledTimes(1);
  clear();
  release('accepted');
  expect((await pending).kept).toEqual([]);
  expect(sender).toHaveBeenCalledTimes(1);
  expect(deps.read()).toBeNull();
});

it('keeps memory-only reports during a quota error and retries persistence after another tab writes', async () => {
  const { deps, ids } = sharedStore();
  const options = { ...deps, sender: async () => 'retry' as const };
  const a = createQueue(options);
  const b = createQueue(options);
  deps.write.mockReturnValueOnce(false);
  const local = a.enqueue(draft);
  if (!local.ok) throw new Error('Expected an in-memory report');
  expect(local.persisted).toBe(false);
  expect(a.pendingCount()).toBe(1);
  expect(ids()).toEqual([]);
  expect(b.enqueue(draft)).toMatchObject({ ok: true, persisted: true });
  const [shared] = ids();
  expect((await a.flush()).kept).toEqual([shared, local.report.id]);
  expect(ids()).toEqual([shared, local.report.id]);
});

it('does not resurrect an acknowledged report when queue cleanup failed and another tab writes', async () => {
  const { deps, ids } = sharedStore();
  const sender = vi.fn(async () => 'accepted' as const);
  const a = createQueue({ ...deps, sender });
  const b = createQueue({ ...deps, sender });
  a.enqueue(draft);
  const [first] = ids();
  deps.write.mockReturnValueOnce(false);
  expect((await a.flush()).delivered).toEqual([first]);
  expect(ids()).toEqual([first]);
  b.enqueue(draft);
  const [, second] = ids();
  expect((await a.flush()).delivered).toEqual([second]);
  expect(ids()).toEqual([]);
  expect(sender).toHaveBeenCalledTimes(2);
});

it('updates subscribers on queue storage events and removes the listener on cleanup', async () => {
  vi.resetModules();
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', '');
  const { queue, startQueueSync } = await import('@/lib/offlineQueue');
  const stop = startQueueSync();
  await queue.flush();
  const count = vi.fn(() => queue.pendingCount());
  const unsubscribe = queue.subscribe(count);
  const raw = JSON.stringify({ version: 1, items: [{ ...draft, id: newUuid(), createdAt: new Date().toISOString() }] });
  localStorage.setItem(KEYS.queue, raw);
  window.dispatchEvent(new StorageEvent('storage', { key: KEYS.queue, newValue: raw }));
  expect(count).toHaveLastReturnedWith(1);
  localStorage.removeItem(KEYS.queue);
  window.dispatchEvent(new StorageEvent('storage', { key: KEYS.queue, oldValue: raw }));
  expect(count).toHaveLastReturnedWith(0);
  stop();
  localStorage.setItem(KEYS.queue, raw);
  window.dispatchEvent(new StorageEvent('storage', { key: KEYS.queue, newValue: raw }));
  expect(count).toHaveBeenCalledTimes(2);
  unsubscribe();
});

it('keeps a locally undelivered report queued until the inbox write succeeds', async () => {
  vi.resetModules();
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', '');
  const { queue } = await import('@/lib/offlineQueue');
  const { listLocalReports } = await import('@/lib/localStore');
  const result = queue.enqueue(draft);
  if (!result.ok) throw new Error('Expected a valid report');
  const { id } = result.report;
  const blocked = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('Full'); });
  for (let attempt = 0; attempt < 2; attempt++) {
    expect(await queue.flush()).toEqual({ delivered: [], dropped: [], kept: [id] });
    expect(parseQueue(localStorage.getItem(KEYS.queue))).toEqual([result.report]);
    expect(listLocalReports()).toEqual([]);
  }
  blocked.mockRestore();
  expect((await queue.flush()).delivered).toEqual([id]);
  expect(listLocalReports()).toEqual([expect.objectContaining({ id, status: 'new' })]);
  expect(queue.pendingCount()).toBe(0);
});

it('keeps the original ID in memory when neither queue nor inbox storage is available', async () => {
  vi.resetModules();
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', '');
  const { queue } = await import('@/lib/offlineQueue');
  const { listLocalReports } = await import('@/lib/localStore');
  const blocked = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('Full'); });
  const result = queue.enqueue(draft);
  if (!result.ok) throw new Error('Expected an in-memory report');
  expect(result.persisted).toBe(false);
  expect((await queue.flush()).kept).toEqual([result.report.id]);
  expect(localStorage.getItem(KEYS.queue)).toBeNull();
  blocked.mockRestore();
  expect((await queue.flush()).delivered).toEqual([result.report.id]);
  expect(listLocalReports()).toEqual([expect.objectContaining(result.report)]);
});

it('forgets an unsaved queue after a clear signal from another tab', async () => {
  vi.resetModules();
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', '');
  const { queue, startQueueSync } = await import('@/lib/offlineQueue');
  const stop = startQueueSync();
  try {
    await queue.flush();
    const blocked = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('Full'); });
    expect(queue.enqueue(draft)).toMatchObject({ ok: true, persisted: false });
    expect(queue.pendingCount()).toBe(1);
    window.dispatchEvent(new StorageEvent('storage', { key: null }));
    blocked.mockRestore();
    expect(queue.pendingCount()).toBe(0);
    expect(await queue.flush()).toEqual({ delivered: [], dropped: [], kept: [] });
    expect(localStorage.getItem(KEYS.queue)).toBeNull();
  } finally {
    stop();
  }
});

it('syncs on startup, reconnect and return to the page and unregisters on cleanup', async () => {
  const { queue, startQueueSync } = await import('@/lib/offlineQueue');
  const flush = vi.spyOn(queue, 'flush').mockResolvedValue({ delivered: [], kept: [], dropped: [] });
  const stop = startQueueSync();
  expect(flush).toHaveBeenCalledTimes(1);
  window.dispatchEvent(new Event('online'));
  const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
  document.dispatchEvent(new Event('visibilitychange'));
  expect(flush).toHaveBeenCalledTimes(2);
  visibility.mockReturnValue('visible');
  document.dispatchEvent(new Event('visibilitychange'));
  expect(flush).toHaveBeenCalledTimes(3);
  stop();
  window.dispatchEvent(new Event('online'));
  document.dispatchEvent(new Event('visibilitychange'));
  expect(flush).toHaveBeenCalledTimes(3);
});

it('delivers locally while offline and a duplicate does not reopen a reviewed report', async () => {
  vi.resetModules();
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', '');
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  const { queue } = await import('@/lib/offlineQueue');
  const result = queue.enqueue(draft);
  if (!result.ok) throw new Error('Expected a valid report');
  const { id } = result.report;
  expect((await queue.flush()).delivered).toEqual([id]);
  const reviewed = updateLocalReportStatus(id, 'resolved', new Date());
  expect(reviewed?.status).toBe('resolved');
  addLocalReport(result.report);
  expect(listLocalReports()).toEqual([reviewed]);
  expect(fetch).not.toHaveBeenCalled();
});

async function loadQueueFor(url: string) {
  vi.resetModules();
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', url);
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'publishable');
  return import('@/lib/offlineQueue');
}

it('never uploads a local backlog or sends pending reports to a different Supabase project', async () => {
  const fetch = vi.fn().mockResolvedValue(new Response(null, { status: 201 }));
  vi.stubGlobal('fetch', fetch);
  const local = await loadQueueFor('');
  local.queue.enqueue(draft);
  await local.queue.flush();
  local.queue.enqueue({ ...draft, note: 'Keep on this device' });
  const localInbox = localStorage.getItem(KEYS.localReports);
  const localBacklog = localStorage.getItem('nse:report-queue');
  expect(parseQueue(localBacklog)).toHaveLength(1);
  expect(localInbox).toBeTruthy();

  const cloud = await loadQueueFor('https://example.org/');
  const stop = cloud.startQueueSync();
  try {
    await cloud.queue.flush();
    expect(cloud.queue.pendingCount()).toBe(0);
    expect(fetch).not.toHaveBeenCalled();
    const result = cloud.queue.enqueue(draft);
    if (!result.ok) throw new Error('Expected a cloud report');
    expect(parseQueue(localStorage.getItem(cloudKey))).toEqual([result.report]);
    const other = await loadQueueFor('https://other.example.org');
    await other.queue.flush();
    expect(fetch).not.toHaveBeenCalled();
    const restored = await loadQueueFor('https://example.org');
    expect((await restored.queue.flush()).delivered).toEqual([result.report.id]);
    expect(fetch).toHaveBeenCalledExactlyOnceWith('https://example.org/rest/v1/reports', expect.anything());
    expect(localStorage.getItem(KEYS.queue)).toBe(localBacklog);
    expect(localStorage.getItem(KEYS.localReports)).toBe(localInbox);
  } finally {
    stop();
  }
});

it('syncs storage events for the active project and clears queues across all destinations', async () => {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  const { queue, startQueueSync } = await loadQueueFor('https://example.org');
  const stop = startQueueSync();
  try {
    await queue.flush();
    const raw = JSON.stringify({ version: 1, items: [{ ...draft, id: newUuid(), createdAt: new Date().toISOString() }] });
    localStorage.setItem(KEYS.queue, raw);
    localStorage.setItem(cloudKey, raw);
    localStorage.setItem(KEYS.queue + ':https://other.example.org', raw);
    window.dispatchEvent(new StorageEvent('storage', { key: KEYS.queue, newValue: raw }));
    expect(queue.pendingCount()).toBe(0);
    window.dispatchEvent(new StorageEvent('storage', { key: cloudKey, newValue: raw }));
    expect(queue.pendingCount()).toBe(1);
    await clearAppData();
    window.dispatchEvent(new StorageEvent('storage', { key: cloudKey, oldValue: raw }));
    expect(queue.pendingCount()).toBe(0);
    expect(localStorage.length).toBe(0);
  } finally {
    stop();
  }
});

it('retains a cloud report through disconnection and retries with the same ID', async () => {
  vi.resetModules();
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://example.org/');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'publishable');
  const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  const fetch = vi.fn().mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce(Response.json({ code: '23505' }, { status: 409 }));
  vi.stubGlobal('fetch', fetch);
  const { queue } = await import('@/lib/offlineQueue');
  const result = queue.enqueue({ ...draft, note: ' Thanks ', extra: 'skip' });
  if (!result.ok) throw new Error('Expected a valid report');
  const { id, createdAt } = result.report;
  expect((await queue.flush()).kept).toEqual([id]);
  expect(fetch).not.toHaveBeenCalled();
  online.mockReturnValue(true);
  expect((await queue.flush()).kept).toEqual([id]);
  expect((await queue.flush()).delivered).toEqual([id]);
  expect(fetch).toHaveBeenCalledTimes(2);
  for (const [url, request] of fetch.mock.calls) {
    expect(url).toBe('https://example.org/rest/v1/reports');
    expect(request.method).toBe('POST');
    expect(request.headers.get('Prefer')).toBe('return=minimal');
    expect(request.headers.get('apikey')).toBe('publishable');
    expect(request.headers.get('Content-Type')).toBe('application/json');
    expect(request.headers.has('Authorization')).toBe(false);
    expect(JSON.parse(request.body)).toEqual({
      id, kind: 'helpful', resource_id: 'center', note: 'Thanks', submitted_at: createdAt,
      place_name: null, place_category: null, place_address: null, place_details: null, place_hours: null,
    });
  }
  expect(parseQueue(localStorage.getItem(cloudKey))).toEqual([]);
  expect(localStorage.getItem(KEYS.queue)).toBeNull();
});

it('keeps a throttled submission and retries the same UUID when a slot refills', async () => {
  const cloud = await loadQueueFor('https://example.org');
  vi.useFakeTimers();
  const fetch = vi.fn().mockResolvedValueOnce(new Response(null, { status: 429 }))
    .mockResolvedValueOnce(new Response(null, { status: 201 }));
  vi.stubGlobal('fetch', fetch);
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
  const stop = cloud.startQueueSync();
  try {
    cloud.queue.enqueue(draft);
    await cloud.queue.flush();
    expect(cloud.waitingForReportQuota()).toBe(true);
    expect(cloud.queue.pendingCount()).toBe(1);
    window.dispatchEvent(new Event('online'));
    await vi.advanceTimersByTimeAsync(59999);
    expect(fetch).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch.mock.calls[0][1].body).toBe(fetch.mock.calls[1][1].body);
    expect(cloud.queue.pendingCount()).toBe(0);
    expect(cloud.waitingForReportQuota()).toBe(false);
  } finally {
    stop();
  }
});

it('sends only legacy JWT keys as bearer tokens and aborts a stalled request', async () => {
  expect(restHeaders('eyJtest').get('Authorization')).toBe('Bearer eyJtest');
  expect(restHeaders('public', { Authorization: 'old' }).has('Authorization')).toBe(false);
  vi.useFakeTimers();
  vi.stubGlobal('fetch', (_url: string, { signal }: RequestInit) => new Promise((_, reject) => {
    signal?.addEventListener('abort', () => reject(new Error('Timed out')));
  }));
  const pending = restRequest('https://example.org', 'key', 'reports');
  const check = expect(pending).rejects.toThrow('Timed out');
  await vi.advanceTimersByTimeAsync(10_000);
  await check;
});

it('keeps reports in order if 409 headers arrive but the response body stalls', async () => {
  vi.resetModules();
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://example.org');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'publishable');
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
  const { queue } = await import('@/lib/offlineQueue');
  vi.useFakeTimers();
  const fetch = vi.fn(async (_url: string, { signal }: RequestInit) => {
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('{"code":'));
        signal?.addEventListener('abort', () => {
          controller.error(new DOMException('Timed out', 'AbortError'));
        });
      },
    });
    return new Response(body, { status: 409 });
  });
  vi.stubGlobal('fetch', fetch);
  queue.enqueue(draft);
  queue.enqueue(draft);
  const before = localStorage.getItem(cloudKey);
  const ids = parseQueue(before).map(({ id }) => id);
  const flushed = queue.flush();
  await vi.advanceTimersByTimeAsync(9_999);
  expect(queue.pendingCount()).toBe(2);
  await vi.advanceTimersByTimeAsync(1);
  expect(await flushed).toEqual({ delivered: [], kept: ids, dropped: [] });
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(localStorage.getItem(cloudKey)).toBe(before);
  expect(vi.getTimerCount()).toBe(0);
});
