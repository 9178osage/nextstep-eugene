import { APP_MODE, QUEUE_LIMIT, SUPABASE_PUBLIC } from './config';
import { newUuid } from './format';
import { addLocalReport } from './localStore';
import { toReportInsertRow } from './rowMapping';
import { KEYS, readRaw, subscribeLocalChanges, writeRaw } from './storage';
import { restRequest } from './supabaseRest';
import type { QueuedReport, ValidationIssue } from './types';
import { normalizeReportDraft } from './validation';

export type SendOutcome = 'accepted' | 'rejected' | 'retry';
export type Sender = (report: QueuedReport) => Promise<SendOutcome>;
export type EnqueueResult =
  | { ok: true; report: QueuedReport; persisted: boolean }
  | { ok: false; reason: 'full' | 'invalid'; issues?: ValidationIssue[] };
export interface FlushResult {
  delivered: string[];
  dropped: string[];
  kept: string[];
}
export interface OfflineQueue {
  enqueue(draft: unknown): EnqueueResult;
  flush(): Promise<FlushResult>;
  pendingCount(): number;
  subscribe(listener: () => void): () => void;
}

export function classifyResponse(status: number, body: { code?: string } | null): SendOutcome {
  if (status >= 200 && status < 300) return 'accepted';
  if (status === 409 && body?.code === '23505') return 'accepted';
  if (status === 408 || status === 429 || status < 400 || status >= 500) return 'retry';
  return 'rejected';
}

export function parseQueue(raw: string | null): QueuedReport[] {
  if (!raw) return [];
  try {
    const data = JSON.parse(raw);
    if (data?.version !== 1 || !Array.isArray(data.items) || data.items.length > QUEUE_LIMIT) return [];
    const result: QueuedReport[] = [];
    const ids = new Set<string>();
    for (const item of data.items) {
      const draft = normalizeReportDraft(item);
      if (!draft.ok) return [];
      const { id, createdAt } = item;
      if (typeof id !== 'string' || !id || ids.has(id)) return [];
      if (typeof createdAt !== 'string' || !Number.isFinite(Date.parse(createdAt))) return [];
      ids.add(id);
      result.push({ ...draft.value, id, createdAt });
    }
    return result;
  } catch {
    return [];
  }
}

interface QueueDependencies {
  read: () => string | null;
  write: (value: string) => boolean;
  sender: Sender;
  now: () => Date;
  uuid: () => string;
  isOnline: () => boolean;
}

export function createQueue(deps: QueueDependencies): OfflineQueue {
  return createQueueStore(deps).queue;
}

function createQueueStore(deps: QueueDependencies) {
  const listeners = new Set<() => void>();
  let saved = deps.read();
  let items = parseQueue(saved);
  let dirty = false;
  let active: Promise<FlushResult> | null = null;
  let rerun = false;

  function notify(): void {
    listeners.forEach((listener) => listener());
  }

  // A second tab may have enqueued, sent or cleared reports while this page was idle.
  // Read before every change as storage events need not have arrived yet.
  function sync(cleared = false): void {
    const raw = deps.read();
    if (!cleared && raw === saved) return;
    const previousCount = items.length;
    const shared = parseQueue(raw);
    if (!cleared && dirty && raw !== null) {
      // Replay only additions and removals that failed to persist. An explicit clear wins.
      const before = new Set(parseQueue(saved).map(({ id }) => id));
      const current = new Set(items.map(({ id }) => id));
      const incoming = new Set(shared.map(({ id }) => id));
      items = [
        ...shared.filter(({ id }) => !before.has(id) || current.has(id)),
        ...items.filter(({ id }) => !before.has(id) && !incoming.has(id)),
      ];
    } else {
      items = shared;
      dirty = false;
    }
    saved = raw;
    if (items.length !== previousCount) notify();
  }

  function persist(): boolean {
    // Another tab can fill the queue while this tab has memory-only reports. Never
    // write an oversized envelope that parseQueue would discard on the next load.
    const raw = JSON.stringify({ version: 1, items: items.slice(0, QUEUE_LIMIT) });
    const written = deps.write(raw);
    if (written) saved = raw;
    dirty = !written || items.length > QUEUE_LIMIT;
    return !dirty;
  }

  function enqueue(draft: unknown): EnqueueResult {
    const checked = normalizeReportDraft(draft);
    if (!checked.ok) return { ok: false, reason: 'invalid', issues: checked.issues };
    sync();
    if (items.length >= QUEUE_LIMIT) return { ok: false, reason: 'full' };
    const report = { ...checked.value, id: deps.uuid(), createdAt: deps.now().toISOString() };
    items.push(report);
    const persisted = persist();
    notify();
    return { ok: true, report, persisted };
  }

  async function drain(): Promise<FlushResult> {
    const delivered: string[] = [];
    const dropped: string[] = [];
    try {
      // A caller joining an active flush may have enqueued another report. Include a final
      // pass before resolving the shared promise, even if the last attempt ended in a retry.
      for (;;) {
        sync();
        if (dirty) persist();
        while (items.length && deps.isOnline()) {
          const report = items[0];
          let outcome: SendOutcome;
          try {
            outcome = await deps.sender(report);
          } catch {
            outcome = 'retry';
          }
          sync();
          if (outcome === 'retry') break;
          if (outcome === 'accepted') delivered.push(report.id);
          else {
            console.warn('Report rejected by the destination. It will not be retried.');
            dropped.push(report.id);
          }
          // Another page may already have removed this UUID or cleared all data.
          const index = items.findIndex(({ id }) => id === report.id);
          if (index !== -1) {
            items.splice(index, 1);
            persist();
            notify();
          }
        }
        if (!rerun) break;
        rerun = false;
      }
      return { delivered, dropped, kept: items.map(({ id }) => id) };
    } finally {
      active = null;
    }
  }

  function flush(): Promise<FlushResult> {
    if (active) rerun = true;
    // Publish the shared promise before the first sender can call back into the queue.
    else active = Promise.resolve().then(drain);
    return active;
  }

  const queue: OfflineQueue = {
    enqueue,
    flush,
    pendingCount: () => items.length,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  return { queue, sync };
}

const localSender: Sender = async (report) => addLocalReport(report) ? 'accepted' : 'retry';

let retryAt = 0;
let retryTimer: number | undefined;

export function waitingForReportQuota(): boolean {
  return retryAt > Date.now();
}

function retryWhenReady() {
  window.clearTimeout(retryTimer);
  if (waitingForReportQuota()) {
    retryTimer = window.setTimeout(() => {
      if (document.visibilityState === 'visible') void queue.flush();
    }, retryAt - Date.now());
  }
}

const supabaseSender: Sender = async (report) => {
  if (!SUPABASE_PUBLIC || waitingForReportQuota()) return 'retry';
  const { url, key } = SUPABASE_PUBLIC;
  const response = await restRequest(url, key, '/rest/v1/reports', {
    method: 'POST',
    redirect: 'error',
    headers: { 'Content-Type': 'application/json', Prefer: 'return=minimal' },
    body: JSON.stringify(toReportInsertRow(report)),
  });
  if (response.status === 429) {
    // The database replenishes one slot per minute. Do not spin on a full queue.
    retryAt = Date.now() + 60_000;
    retryWhenReady();
  }
  const body = response.status === 409 ? await response.json().catch(() => null) : null;
  return classifyResponse(response.status, body);
};

// A queued report may only go to its original destination, even across deployments.
// The original unscoped key belongs to the local-only version of the app.
const queueKey = SUPABASE_PUBLIC ? `${KEYS.queue}:${SUPABASE_PUBLIC.url}` : KEYS.queue;
const browserStore = createQueueStore({
  read: () => readRaw(queueKey),
  write: (value) => writeRaw(queueKey, value),
  sender: APP_MODE === 'local' ? localSender : supabaseSender,
  now: () => new Date(),
  uuid: newUuid,
  isOnline: () => APP_MODE === 'local' || navigator.onLine,
});
export const queue = browserStore.queue;

export function startQueueSync(): () => void {
  const flush = () => void queue.flush();
  const stopStorage = subscribeLocalChanges((key) => {
    if (key === null) {
      retryAt = 0;
      window.clearTimeout(retryTimer);
    }
    if (key === null || key === queueKey) browserStore.sync(key === null);
  });
  const onVisibility = () => {
    if (document.visibilityState === 'visible') flush();
  };
  window.addEventListener('online', flush);
  document.addEventListener('visibilitychange', onVisibility);
  retryWhenReady();
  flush();
  return () => {
    window.clearTimeout(retryTimer);
    window.removeEventListener('online', flush);
    stopStorage();
    document.removeEventListener('visibilitychange', onVisibility);
  };
}
