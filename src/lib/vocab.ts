// Fixed vocabularies: English labels and type guards for the ID unions in types.ts.
//
// Every table is `as const satisfies Record<Union, ...>`, so a missing, extra, or misspelled ID
// fails to compile. ID lists are read from the table keys, which keep the order written here.

import type { BarrierTag, CategoryId, DayKey, ReportKind, ReportStatus } from './types';

/**
 * `ok` lowers a barrier ("No ID needed").
 * `heads_up` is something to know or bring first ("Bring your ID").
 */
export type BarrierTone = 'ok' | 'heads_up';

export interface BarrierTagInfo {
  label: string;
  tone: BarrierTone;
}

/** "Report a problem" choices on a Resource_Card. `new_place` is only for "Suggest a place". */
export type ResourceReportKind = Exclude<ReportKind, 'new_place'>;

export interface ReportKindOption {
  kind: ResourceReportKind;
  label: string;
}

/** Keys of a vocab table in the order written. The `satisfies` checks below make the cast exact. */
function keysOf<K extends string>(table: Readonly<Record<K, unknown>>): readonly K[] {
  return Object.keys(table) as K[];
}

/** Own keys only, so inherited names such as `__proto__` and `constructor` are rejected. */
function isKeyOf<K extends string>(
  table: Readonly<Record<K, unknown>>,
  value: unknown,
): value is K {
  return typeof value === 'string' && Object.hasOwn(table, value);
}

export const CATEGORIES = {
  shelter: 'Shelter',
  food: 'Food',
  hygiene: 'Showers & Laundry',
  health: 'Health Care',
  day_center: 'Day Centers',
  id_documents: 'ID & Papers',
  transit: 'Bus & Transit',
  jobs: 'Jobs & Training',
} as const satisfies Record<CategoryId, string>;

/** Category IDs in display order. */
export const CATEGORY_IDS = keysOf(CATEGORIES);

export const BARRIER_TAGS = {
  no_id_needed: { label: 'No ID needed', tone: 'ok' },
  walk_in: { label: 'Walk-ins OK', tone: 'ok' },
  free: { label: 'Free', tone: 'ok' },
  pets_ok: { label: 'Pets OK', tone: 'ok' },
  families_welcome: { label: 'Families welcome', tone: 'ok' },
  wheelchair_access: { label: 'Wheelchair access', tone: 'ok' },
  spanish_spoken: { label: 'Spanish spoken', tone: 'ok' },
  id_required: { label: 'Bring your ID', tone: 'heads_up' },
  appointment_needed: { label: 'Appointment needed', tone: 'heads_up' },
  small_fee: { label: 'Small fee', tone: 'heads_up' },
  adults_only: { label: 'Ages 18+', tone: 'heads_up' },
  youth_only: { label: 'Youth only', tone: 'heads_up' },
  sober_space: { label: 'Sober space', tone: 'heads_up' },
  waitlist: { label: 'Waitlist', tone: 'heads_up' },
} as const satisfies Record<BarrierTag, BarrierTagInfo>;

export const BARRIER_TAG_IDS = keysOf(BARRIER_TAGS);

export const DAY_LABELS = {
  mon: 'Mon',
  tue: 'Tue',
  wed: 'Wed',
  thu: 'Thu',
  fri: 'Fri',
  sat: 'Sat',
  sun: 'Sun',
} as const satisfies Record<DayKey, string>;

/** Monday first, the order used by "See hours". */
export const DAY_KEYS = keysOf(DAY_LABELS);

const REPORT_KIND_LABELS = {
  hours_wrong: 'Hours are wrong',
  phone_wrong: 'Phone number is wrong',
  closed_for_good: 'Closed for good',
  helpful: 'This place helped me',
  other: 'Something else',
} as const satisfies Record<ResourceReportKind, string>;

/** Step 1 choices of the Report_Modal, in display order. */
export const REPORT_KIND_OPTIONS: readonly ReportKindOption[] = keysOf(REPORT_KIND_LABELS).map(
  (kind) => ({ kind, label: REPORT_KIND_LABELS[kind] }),
);

export const REPORT_KINDS: readonly ReportKind[] = [...keysOf(REPORT_KIND_LABELS), 'new_place'];

// Report statuses have no labels in this module, so this table only lists the IDs.
const REPORT_STATUS_TABLE = {
  new: true,
  resolved: true,
  dismissed: true,
} as const satisfies Record<ReportStatus, true>;

export const REPORT_STATUSES = keysOf(REPORT_STATUS_TABLE);

export function isCategoryId(value: unknown): value is CategoryId {
  return isKeyOf(CATEGORIES, value);
}

export function isBarrierTag(value: unknown): value is BarrierTag {
  return isKeyOf(BARRIER_TAGS, value);
}

export function isDayKey(value: unknown): value is DayKey {
  return isKeyOf(DAY_LABELS, value);
}

export function isReportKind(value: unknown): value is ReportKind {
  return value === 'new_place' || isKeyOf(REPORT_KIND_LABELS, value);
}

export function isReportStatus(value: unknown): value is ReportStatus {
  return isKeyOf(REPORT_STATUS_TABLE, value);
}
