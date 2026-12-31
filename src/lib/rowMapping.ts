// Conversion between app objects (camelCase) and Supabase rows (snake_case).
//
// Writes produce exactly the columns the database accepts. Reads don't trust a row:
// fromResourceRow only renames fields and leaves checking to validateResource, and fromReportRow
// drops rows without a usable id, kind, or status. All functions are pure and send no requests.

import type {
  BarrierTag,
  CategoryId,
  HoursSpec,
  QueuedReport,
  ReportKind,
  Resource,
  StoredReport,
  TransitInfo,
} from './types';
import { isCategoryId, isReportKind, isReportStatus } from './vocab';

/**
 * Columns of `public.resources` that the app writes, in schema order. The table also has
 * `created_at` and `updated_at`, which the database maintains.
 */
export const RESOURCE_COLUMNS = [
  'id',
  'name',
  'categories',
  'description',
  'address',
  'phone',
  'website',
  'hours',
  'barriers',
  'eligibility_note',
  'transit',
  'source_url',
  'last_verified',
  'published',
] as const;

type ResourceColumn = (typeof RESOURCE_COLUMNS)[number];

/** A `public.resources` row as the app writes it. Missing optional values are `null`. */
export interface ResourceRow {
  id: string;
  name: string;
  categories: CategoryId[];
  description: string;
  address: string | null;
  /** E.164. */
  phone: string | null;
  website: string | null;
  /** `jsonb` column. */
  hours: HoursSpec;
  barriers: BarrierTag[];
  eligibility_note: string | null;
  /** `jsonb` column. */
  transit: TransitInfo | null;
  source_url: string;
  /** Postgres `date`, `YYYY-MM-DD`. */
  last_verified: string;
  published: boolean;
}

/**
 * A `public.reports` row as browsers insert it. schema.sql grants `anon` insert on these columns
 * only, so `status`, `created_at`, and `resolved_at` keep their database defaults.
 */
export interface ReportInsertRow {
  /** UUID made on the phone. It is also the idempotency key. */
  id: string;
  resource_id: string | null;
  kind: ReportKind;
  note: string | null;
  place_name: string | null;
  place_category: CategoryId | null;
  place_address: string | null;
  place_details: string | null;
  place_hours: string | null;
  /** When the report was made on the phone (`QueuedReport.createdAt`). */
  submitted_at: string;
}

/** A row read back from PostgREST: any named column may be missing or hold any JSON value. */
type UntrustedRow<Column extends string> = Partial<Record<Column, unknown>>;

/** Columns of a `public.reports` row, plus `resources`, the PostgREST embed of the linked place. */
type ReportRowKey = keyof ReportInsertRow | 'status' | 'created_at' | 'resolved_at' | 'resources';

/** Postgres `date` text followed by a time part, as in `2026-12-29T00:00:00+00:00`. */
const DATE_WITH_TIME = /^\d{4}-\d{2}-\d{2}[T ]/;

/**
 * Converts a Resource to the row to insert or update. Optional values become `null`, so an update
 * also clears them. `updatedAt` is left out because a database trigger sets `updated_at`.
 * Arrays are copied; `hours` and `transit` are passed through as JSON objects.
 */
export function toResourceRow(r: Resource): ResourceRow {
  // `satisfies` fails to compile unless the row has exactly the RESOURCE_COLUMNS keys.
  return {
    id: r.id,
    name: r.name,
    categories: [...r.categories],
    description: r.description,
    address: r.address ?? null,
    phone: r.phone ?? null,
    website: r.website ?? null,
    hours: r.hours,
    barriers: [...r.barriers],
    eligibility_note: r.eligibilityNote ?? null,
    transit: r.transit ?? null,
    source_url: r.sourceUrl,
    last_verified: r.lastVerified,
    published: r.published,
  } satisfies Record<ResourceColumn, unknown>;
}

/** Normalize writes from both the admin routes and the seed CLI. */
export function toResourceWrite(r: Resource): ResourceRow {
  return toResourceRow({ ...r, name: r.name.trim(), description: r.description.trim() });
}

/**
 * Renames a row's columns to Resource fields without checking the values. Columns that are `null`
 * or missing are left out, a string `updated_at` becomes `updatedAt`, and a timestamp in
 * `last_verified` keeps only its date. Pass the result to validateResource. A value that is not
 * an object comes back unchanged, so the validator rejects it.
 */
export function fromResourceRow(row: unknown): unknown {
  if (!isObject(row)) return row;
  const r: UntrustedRow<ResourceColumn | 'updated_at'> = row;
  const resource: Partial<Record<keyof Resource, unknown>> = {};
  setPresent(resource, 'id', r.id);
  setPresent(resource, 'name', r.name);
  setPresent(resource, 'categories', copyIfArray(r.categories));
  setPresent(resource, 'description', r.description);
  setPresent(resource, 'address', r.address);
  setPresent(resource, 'phone', r.phone);
  setPresent(resource, 'website', r.website);
  setPresent(resource, 'hours', r.hours);
  setPresent(resource, 'barriers', copyIfArray(r.barriers));
  setPresent(resource, 'eligibilityNote', r.eligibility_note);
  setPresent(resource, 'transit', r.transit);
  setPresent(resource, 'sourceUrl', r.source_url);
  setPresent(resource, 'lastVerified', dateOnly(r.last_verified));
  setPresent(resource, 'published', r.published);
  setPresent(resource, 'updatedAt', asString(r.updated_at));
  return resource;
}

/**
 * Converts a queued report to the body of `POST /rest/v1/reports`: the 10 columns `anon` may
 * insert, with `null` for missing values. Other properties of `r` are never copied.
 */
export function toReportInsertRow(r: QueuedReport): ReportInsertRow {
  return {
    id: r.id,
    resource_id: r.resourceId ?? null,
    kind: r.kind,
    note: r.note ?? null,
    place_name: r.placeName ?? null,
    place_category: r.placeCategory ?? null,
    place_address: r.placeAddress ?? null,
    place_details: r.placeDetails ?? null,
    place_hours: r.placeHours ?? null,
    submitted_at: r.createdAt,
  };
}

/**
 * Reads one row of `select=*,resources(name)`. Returns null unless the row has a non-empty string
 * `id`, a known `kind` and `status`, and a timestamp. `createdAt` is the phone's `submitted_at`,
 * or the server's `created_at` when that is missing. The embedded `resources` is `{ name }` or
 * `null`; its name becomes `resourceName`. Optional fields that are `null`, of the wrong type, or
 * (for `place_category`) not a known Category are left out.
 */
export function fromReportRow(row: unknown): StoredReport | null {
  if (!isObject(row)) return null;
  const r: UntrustedRow<ReportRowKey> = row;
  const { id, kind, status } = r;
  if (typeof id !== 'string' || id === '' || !isReportKind(kind) || !isReportStatus(status)) {
    return null;
  }
  const createdAt = asString(r.submitted_at) ?? asString(r.created_at);
  if (createdAt === undefined) return null;

  const report: StoredReport = {
    id,
    createdAt,
    kind,
    status,
    resolvedAt: asString(r.resolved_at) ?? null,
  };
  setPresent(report, 'resourceId', asString(r.resource_id));
  setPresent(report, 'note', asString(r.note));
  setPresent(report, 'placeName', asString(r.place_name));
  setPresent(report, 'placeCategory', isCategoryId(r.place_category) ? r.place_category : undefined);
  setPresent(report, 'placeAddress', asString(r.place_address));
  setPresent(report, 'placeDetails', asString(r.place_details));
  setPresent(report, 'placeHours', asString(r.place_hours));
  setPresent(report, 'resourceName', embeddedName(r.resources));
  return report;
}

/** A non-null, non-array object. */
function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Sets `target[key]` unless `value` is `null` or `undefined`, so no property ends up holding
 * either. Deep equality then matches objects that simply omit the field.
 */
function setPresent<T, K extends keyof T>(target: T, key: K, value: T[K] | null | undefined): void {
  if (value !== null && value !== undefined) target[key] = value;
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

/** Arrays are copied so the result shares no array with the row. Other values are unchanged. */
function copyIfArray(value: unknown): unknown {
  return Array.isArray(value) ? [...value] : value;
}

/** Keeps the `YYYY-MM-DD` part of a timestamp string. Other values are unchanged. */
function dateOnly(value: unknown): unknown {
  return typeof value === 'string' && DATE_WITH_TIME.test(value) ? value.slice(0, 10) : value;
}

/** The linked place's name from the `resources(name)` embed, if there is one. */
function embeddedName(embed: unknown): string | undefined {
  if (!isObject(embed)) return undefined;
  const name = asString(embed.name);
  return name === '' ? undefined : name;
}
