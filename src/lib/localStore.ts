import {
  KEYS, readLocalValue, readRaw, subscribeLocalChanges, writeLocalValue, writeRaw,
} from './storage';
import type { LocalStoreData, QueuedReport, ReportStatus, Resource, StoredReport } from './types';
import { normalizeReportDraft, validateResource } from './validation';
import { isReportStatus } from './vocab';

const listeners = new Set<() => void>();
let stop: (() => void) | undefined;
let revision = 0;

export function subscribeLocalStore(listener: () => void): () => void {
  listeners.add(listener);
  stop ??= subscribeLocalChanges((key) => {
    if (key === null || key === KEYS.localResources || key === KEYS.localReports) notify();
  });
  return () => {
    listeners.delete(listener);
    if (!listeners.size) {
      stop?.();
      stop = undefined;
    }
  };
}

export function getLocalRevision(): number {
  return revision;
}

function notify(): void {
  revision++;
  listeners.forEach((listener) => listener());
}

function parseEnvelope(raw: string | null): Record<string, unknown> | null {
  if (!raw) return null;
  try {
    const data = JSON.parse(raw);
    return data?.version === 1 ? data : null;
  } catch {
    return null;
  }
}

export function parseLocalStore(raw: string | null): LocalStoreData {
  const entries = parseEnvelope(raw)?.upserts;
  const result: LocalStoreData = { version: 1, upserts: {} };
  if (!entries || typeof entries !== 'object' || Array.isArray(entries)) return result;

  for (const [key, value] of Object.entries(entries)) {
    const checked = validateResource(value);
    if (checked.ok && checked.value.id === key) result.upserts[key] = checked.value;
    else console.warn('Skipped an invalid local place.');
  }
  return result;
}

export function getLocalUpserts(): Record<string, Resource> {
  return parseLocalStore(readLocalValue(KEYS.localResources)).upserts;
}

export function saveLocalResource(resource: Resource): boolean {
  if (!validateResource(resource).ok) return false;
  const upserts = { ...getLocalUpserts(), [resource.id]: resource };
  const raw = JSON.stringify({ version: 1, upserts });
  const saved = writeLocalValue(KEYS.localResources, raw);
  notify();
  return saved;
}

function readReports(): StoredReport[] {
  const entries = parseEnvelope(readRaw(KEYS.localReports))?.reports;
  if (!Array.isArray(entries)) return [];
  const reports: StoredReport[] = [];
  for (const entry of entries) {
    const checked = normalizeReportDraft(entry);
    if (!checked.ok || typeof entry.id !== 'string' || !entry.id || !isReportStatus(entry.status)) continue;
    if (typeof entry.createdAt !== 'string' || !Number.isFinite(Date.parse(entry.createdAt))) continue;
    const { id, createdAt, status, resolvedAt } = entry;
    if (resolvedAt !== null && typeof resolvedAt !== 'string') continue;
    reports.push({ ...checked.value, id, createdAt, status, resolvedAt });
  }
  return reports;
}

function newestFirst(a: StoredReport, b: StoredReport): number {
  return Date.parse(b.createdAt) - Date.parse(a.createdAt);
}

export function listReports(reports: readonly StoredReport[], status: ReportStatus): StoredReport[] {
  return reports.filter((report) => report.status === status).sort(newestFirst);
}

export function listLocalReports(status?: ReportStatus): StoredReport[] {
  const reports = readReports();
  return status ? listReports(reports, status) : reports.sort(newestFirst);
}

// The queue owns the in-memory fallback. Only a durable inbox write acknowledges delivery.
function saveReports(reports: StoredReport[]): boolean {
  if (!writeRaw(KEYS.localReports, JSON.stringify({ version: 1, reports }))) return false;
  notify();
  return true;
}

export function addLocalReport(report: QueuedReport): boolean {
  const reports = readReports();
  // A retry after an interrupted queue write must not reopen an already reviewed report.
  if (reports.some(({ id }) => id === report.id)) return true;
  const draft = normalizeReportDraft(report);
  if (!draft.ok) return false;
  reports.push({
    ...draft.value, id: report.id, createdAt: report.createdAt, status: 'new', resolvedAt: null,
  });
  return saveReports(reports);
}

export function applyStatus(
  reports: readonly StoredReport[],
  id: string,
  status: ReportStatus,
  nowIso: string,
): StoredReport[] {
  return reports.map((report) => report.id === id
    ? { ...report, status, resolvedAt: status === 'new' ? null : nowIso }
    : report);
}

export function updateLocalReportStatus(
  id: string,
  status: ReportStatus,
  now: Date,
): StoredReport | null {
  const reports = applyStatus(readReports(), id, status, now.toISOString());
  const updated = reports.find((report) => report.id === id);
  return updated && saveReports(reports) ? updated : null;
}
