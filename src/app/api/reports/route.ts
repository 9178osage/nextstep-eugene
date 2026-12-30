import 'server-only';
import { fromReportRow } from '@/lib/rowMapping';
import { adminResponse, adminWrite, apiError, denyUnauthorized } from '@/lib/server/http';
import {
  getServerSupabase,
  selectReports,
  updateReportRow,
  UpstreamError,
} from '@/lib/server/supabaseAdmin';
import { validateReportStatusUpdate } from '@/lib/validation';
import { isReportStatus } from '@/lib/vocab';

export const runtime = 'nodejs';

export async function GET(request: Request): Promise<Response> {
  const denied = denyUnauthorized(request);
  if (denied) return denied;
  const status = new URL(request.url).searchParams.get('status') ?? 'new';
  if (!isReportStatus(status)) {
    return adminResponse({
      error: 'invalid_body',
      issues: [{ path: 'status', message: 'Pick a report status.' }],
    }, 400);
  }
  if (!getServerSupabase()) return adminResponse({ mode: 'local', reports: [] });
  try {
    const rows = await selectReports(status);
    const reports = rows.map(fromReportRow).filter((report) => report !== null);
    return adminResponse({ mode: 'supabase', reports });
  } catch (error) {
    return apiError(error);
  }
}

export function PATCH(request: Request): Promise<Response> {
  return adminWrite(request, validateReportStatusUpdate, async ({ id, status }) => {
    const report = fromReportRow(await updateReportRow(id, status));
    if (!report) throw new UpstreamError(0);
    return adminResponse({ report });
  });
}
