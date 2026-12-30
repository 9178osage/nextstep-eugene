import 'server-only';
import bundled from '@/data/resources.json';
import { fromResourceRow, toResourceRow, type ResourceRow } from '@/lib/rowMapping';
import {
  adminResponse,
  adminWrite,
  apiError,
  denyUnauthorized,
  jsonResponse,
} from '@/lib/server/http';
import {
  getServerSupabase,
  insertResource,
  selectResources,
  updateResourceRow,
  UpstreamError,
} from '@/lib/server/supabaseAdmin';
import { sanitizeResources, validateResource } from '@/lib/validation';

export const runtime = 'nodejs';

export async function GET(request: Request): Promise<Response> {
  const all = new URL(request.url).searchParams.get('scope') === 'all';
  if (all) {
    const denied = denyUnauthorized(request);
    if (denied) return denied;
  }

  const cloud = getServerSupabase() !== null;
  try {
    const records = cloud
      ? (await selectResources({ includeUnpublished: all })).map(fromResourceRow)
      : bundled.resources;
    const { valid, invalid } = sanitizeResources(records);
    if (invalid.length) console.warn('Skipped invalid places:', invalid.length);
    if (all) {
      return adminResponse({ mode: cloud ? 'supabase' : 'local', resources: valid, invalid });
    }
    return jsonResponse({
      source: cloud ? 'supabase' : 'bundled',
      generatedAt: new Date().toISOString(),
      resources: valid.filter((resource) => resource.published),
    }, { cache: request.headers.has('Authorization') ? 'no-store' : 'public' });
  } catch (error) {
    return apiError(error);
  }
}

function writeResource(
  request: Request,
  write: (row: ResourceRow) => Promise<unknown>,
  status: number,
): Promise<Response> {
  return adminWrite(request, validateResource, async (resource) => {
    const row = toResourceRow(resource);
    row.name = row.name.trim();
    row.description = row.description.trim();
    const saved = validateResource(fromResourceRow(await write(row)));
    if (!saved.ok) throw new UpstreamError(0);
    return adminResponse({ resource: saved.value }, status);
  });
}

export function POST(request: Request): Promise<Response> {
  return writeResource(request, insertResource, 201);
}

export function PUT(request: Request): Promise<Response> {
  return writeResource(request, updateResourceRow, 200);
}
