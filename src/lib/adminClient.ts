import { NETWORK_TIMEOUT_MS, type AppMode } from './config';
import type { ReportStatus, Resource, StoredReport, ValidationIssue } from './types';

export type AdminErrorKind =
  | 'id_taken'
  | 'rate_limited'
  | 'storage'
  | 'unauthorized'
  | 'disabled'
  | 'local_mode'
  | 'invalid'
  | 'missing_config'
  | 'upstream'
  | 'network';

export class AdminError extends Error {
  constructor(
    readonly kind: AdminErrorKind,
    readonly issues: ValidationIssue[] = [],
    readonly missing?: string,
  ) {
    super(kind);
    this.name = 'AdminError';
  }
}

interface ApiError {
  error?: string;
  missing?: string;
  issues?: ValidationIssue[];
}

function errorKind(status: number, code?: string): AdminErrorKind {
  if (status === 401) return 'unauthorized';
  if (code === 'admin_disabled') return 'disabled';
  if (code === 'missing_config') return 'missing_config';
  if (code === 'local_mode') return 'local_mode';
  if (status === 429) return 'rate_limited';
  if (code === 'id_taken') return 'id_taken';
  if (status === 400 || status === 413) return 'invalid';
  return 'upstream';
}

/** Use a same-origin request and never put credentials in a URL or an error message. */
async function request<T>(
  passcode: string,
  path: string,
  method = 'GET',
  body?: unknown,
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), NETWORK_TIMEOUT_MS);
  try {
    // A distinct scheme prevents encoded values from colliding with legacy Bearer credentials.
    let authorization = `Bearer ${passcode}`;
    if (/[^ -~]/.test(passcode) || passcode !== passcode.trim()) {
      let bytes = '';
      for (const byte of new TextEncoder().encode(passcode)) bytes += String.fromCharCode(byte);
      authorization = 'NSE-UTF8 ' + btoa(bytes);
    }
    const headers = new Headers({ Authorization: authorization });
    if (body !== undefined) headers.set('Content-Type', 'application/json');
    const response = await fetch(`/api/${path}`, {
      method, headers, body: JSON.stringify(body),
      cache: 'no-store', redirect: 'error', signal: controller.signal,
    });
    const data = await response.json().catch(() => null);
    if (!response.ok) {
      const error: ApiError = data ?? {};
      throw new AdminError(errorKind(response.status, error.error), error.issues, error.missing);
    }
    if (!data || typeof data !== 'object') throw new AdminError('upstream');
    return data;
  } catch (error) {
    if (error instanceof AdminError) throw error;
    throw new AdminError('network');
  } finally {
    clearTimeout(timer);
  }
}

export async function verifyPasscode(passcode: string): Promise<{ mode: AppMode }> {
  const { mode } = await request<{ mode: AppMode }>(passcode, 'reports');
  if (mode !== 'local' && mode !== 'supabase') throw new AdminError('upstream');
  return { mode };
}

interface ResourceList {
  resources: Resource[];
  invalid: Array<{ index: number; id?: string; issues: ValidationIssue[] }>;
}

export async function listResourcesWithIssues(passcode: string): Promise<ResourceList> {
  const { resources, invalid = [] } = await request<ResourceList>(passcode, 'resources?scope=all');
  if (!Array.isArray(resources) || !Array.isArray(invalid)) throw new AdminError('upstream');
  return { resources, invalid };
}

export async function listAllResources(passcode: string): Promise<Resource[]> {
  return (await listResourcesWithIssues(passcode)).resources;
}

export async function createResource(passcode: string, r: Resource): Promise<Resource> {
  const { resource } = await request<{ resource: Resource }>(passcode, 'resources', 'POST', r);
  if (!resource) throw new AdminError('upstream');
  return resource;
}

export async function updateResource(passcode: string, r: Resource): Promise<Resource> {
  const { resource } = await request<{ resource: Resource }>(passcode, 'resources', 'PUT', r);
  if (!resource) throw new AdminError('upstream');
  return resource;
}

export async function listReports(passcode: string, status: ReportStatus): Promise<StoredReport[]> {
  return (await listReportsPage(passcode, status, 0)).reports;
}

export async function listReportsPage(passcode: string, status: ReportStatus, offset: number) {
  const path = `reports?status=${status}` + (offset ? `&offset=${offset}` : '');
  const { reports, total } = await request<{ reports: StoredReport[]; total?: number }>(passcode, path);
  if (!Array.isArray(reports)) throw new AdminError('upstream');
  if (total !== undefined && (!Number.isSafeInteger(total) || total < 0)) throw new AdminError('upstream');
  return { reports, total: total ?? reports.length };
}

export async function updateReport(
  passcode: string,
  id: string,
  status: ReportStatus,
): Promise<StoredReport> {
  const { report } = await request<{ report: StoredReport }>(passcode, 'reports', 'PATCH', { id, status });
  if (!report) throw new AdminError('upstream');
  return report;
}
