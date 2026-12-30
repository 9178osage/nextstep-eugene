// Shared data types, following the design's Data Models section.
// ValidationIssue and Result live here instead of validation.ts so that hoursEngine.ts and
// validation.ts can both use them without importing each other.

export type CategoryId =
  | 'shelter'
  | 'food'
  | 'hygiene'
  | 'health'
  | 'day_center'
  | 'id_documents'
  | 'transit'
  | 'jobs';

export type BarrierTag =
  | 'no_id_needed'
  | 'walk_in'
  | 'free'
  | 'pets_ok'
  | 'families_welcome'
  | 'wheelchair_access'
  | 'spanish_spoken'
  | 'id_required'
  | 'appointment_needed'
  | 'small_fee'
  | 'adults_only'
  | 'youth_only'
  | 'sober_space'
  | 'waitlist';

export type DayKey = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';

/**
 * One opening period in 24-hour `HH:MM` Pacific wall-clock time. `close` may be `24:00`.
 * A `close` earlier than `open` ends on the next day.
 */
export interface TimeRange {
  open: string;
  close: string;
}

/** Yearly window as `MM-DD` dates, both ends included. `start` after `end` wraps past New Year. */
export interface Season {
  start: string;
  end: string;
}

interface HoursCommon {
  note?: string;
  season?: Season;
}

/** `closedDates` are `YYYY-MM-DD` Pacific dates. Periods that start on them are skipped. */
export type HoursSpec =
  | (HoursCommon & {
      kind: 'weekly';
      weekly: Partial<Record<DayKey, TimeRange[]>>;
      /** On these dates only, use the listed periods instead of the regular weekday. */
      specialHours?: Array<TimeRange & { date: string }>;
      closedDates?: string[];
    })
  | (HoursCommon & { kind: 'always'; closedDates?: string[] })
  | (HoursCommon & { kind: 'appointment' })
  | (HoursCommon & { kind: 'varies' });

export interface TransitInfo {
  /** LTD route names, e.g. "EmX". */
  routes: string[];
  stop?: string;
}

export interface Resource {
  id: string;
  name: string;
  categories: CategoryId[];
  description: string;
  address?: string;
  /** E.164, e.g. `+15415550100`. */
  phone?: string;
  website?: string;
  hours: HoursSpec;
  barriers: BarrierTag[];
  eligibilityNote?: string;
  transit?: TransitInfo;
  sourceUrl: string;
  /** `YYYY-MM-DD` Pacific date when the info was last checked. */
  lastVerified: string;
  published: boolean;
  /** ISO 8601 time of the last change. */
  updatedAt?: string;
}

export type LiveStatusKind = 'open' | 'closing_soon' | 'closed' | 'always_open' | 'call_ahead';

export interface LiveStatus {
  kind: LiveStatusKind;
  /** Badge text, e.g. "Open now · until 5 PM". */
  label: string;
  /** Pacific wall-clock minute index (dayIndex × 1440 + minute) of the closing or next opening. */
  changeAt?: number;
  /** `YYYY-MM-DD` start of the next season window, for "Closed for the season · opens {date}". */
  seasonStart?: string;
}

export type ReportKind =
  | 'hours_wrong'
  | 'phone_wrong'
  | 'closed_for_good'
  | 'helpful'
  | 'other'
  | 'new_place';

export type ReportStatus = 'new' | 'resolved' | 'dismissed';

/** A report as the Report_Modal builds it. The `place*` fields hold a new-place suggestion. */
export interface ReportDraft {
  kind: ReportKind;
  resourceId?: string;
  note?: string;
  placeName?: string;
  placeCategory?: CategoryId;
  placeAddress?: string;
  placeDetails?: string;
  placeHours?: string;
}

/** A report in the Offline_Queue. `id` is a random UUID and also serves as the idempotency key. */
export interface QueuedReport extends ReportDraft {
  id: string;
  /** ISO 8601 creation time. */
  createdAt: string;
}

export interface StoredReport extends QueuedReport {
  status: ReportStatus;
  /** ISO 8601 time the report was marked done or dismissed. */
  resolvedAt: string | null;
  /** Name of the linked Resource, when there is one. */
  resourceName?: string;
}

export interface RoadmapStep {
  /** Stable ID. Plan_Progress stores these. */
  id: string;
  title: string;
  description: string;
  whatToBring?: string[];
  /** "Find help for this step" links to `/?category={category}`. */
  category: CategoryId;
}

export interface RoadmapPhase {
  id: string;
  title: string;
  summary: string;
  steps: RoadmapStep[];
}

export interface Roadmap {
  version: number;
  phases: RoadmapPhase[];
}

/** Resources last fetched from Supabase, saved in localStorage. */
export interface ResourceSnapshot {
  /** Snapshots whose version differs from SNAPSHOT_SCHEMA_VERSION are discarded. */
  schemaVersion: number;
  source: 'supabase';
  /** ISO 8601 fetch time. */
  fetchedAt: string;
  resources: Resource[];
}

export interface Prefs {
  largeText: boolean;
  highContrast: boolean;
}

/** Local_Mode admin changes: full Resource records keyed by ID (added, edited, or unpublished). */
export interface LocalStoreData {
  version: 1;
  upserts: Record<string, Resource>;
}

/** One validation problem. `path` names the field, e.g. `hours.weekly.mon[0].open`. */
export interface ValidationIssue {
  path: string;
  message: string;
}

export type Result<T> = { ok: true; value: T } | { ok: false; issues: ValidationIssue[] };
