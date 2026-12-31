// Shared by the bundled data loader, admin forms, and API routes. Collect all field errors
// in one pass so a form can show them together.

import { LIMITS } from './config';
import { normalizePhoneInput } from './format';
import { dayIndexFromDate, validateHours } from './hoursEngine';
import type { ReportDraft, ReportStatus, Resource, Result, Roadmap, ValidationIssue } from './types';
import { isBarrierTag, isCategoryId, isReportKind, isReportStatus } from './vocab';

export type { Result, ValidationIssue } from './types';

const RESOURCE_ID = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const UUID = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isNonBlank(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

/** Return the original value only after its field checks have all passed. */
function checked<T>(value: unknown, issues: ValidationIssue[]): Result<T> {
  return issues.length ? { ok: false, issues } : { ok: true, value: value as T };
}

function isWebUrl(value: unknown): boolean {
  if (typeof value !== 'string' || value.length > LIMITS.url || !/^https?:\/\/[^\s/?#\\]/i.test(value)) return false;
  try {
    const url = new URL(value);
    return !url.username && !url.password;
  } catch {
    return false;
  }
}

function checkOptionalText(
  value: unknown,
  path: string,
  max: number,
  issues: ValidationIssue[],
): void {
  if (value !== undefined && (typeof value !== 'string' || value.length > max)) {
    issues.push({ path, message: `Use up to ${max} characters.` });
  }
}

function checkChoices(
  value: unknown,
  path: 'categories' | 'barriers',
  issues: ValidationIssue[],
): void {
  if (!Array.isArray(value) || (path === 'categories' && value.length === 0)) {
    const message = path === 'categories' ? 'Pick at least one category.' : 'Use a list of tags.';
    issues.push({ path, message });
    return;
  }
  const isKnown = path === 'categories' ? isCategoryId : isBarrierTag;
  const seen = new Set<string>();
  for (const [i, item] of value.entries()) {
    if (!isKnown(item) || seen.has(item)) {
      issues.push({ path: `${path}[${i}]`, message: 'Pick a valid option only once.' });
    } else {
      seen.add(item);
    }
  }
}

function checkTransit(value: unknown, issues: ValidationIssue[]): void {
  if (!isObject(value)) {
    issues.push({ path: 'transit', message: 'Add bus routes or remove the bus info.' });
    return;
  }
  const { routes, stop } = value;
  if (!Array.isArray(routes) || routes.length < 1 || routes.length > 10) {
    issues.push({ path: 'transit.routes', message: 'Add 1 to 10 bus routes.' });
  } else {
    for (const [i, route] of routes.entries()) {
      if (!isNonBlank(route) || route.length > 20) {
        issues.push({ path: `transit.routes[${i}]`, message: 'Use 1 to 20 characters.' });
      }
    }
  }
  checkOptionalText(stop, 'transit.stop', 120, issues);
}

/** Check a complete resource, including unpublished records and database timestamps. */
export function validateResource(input: unknown): Result<Resource> {
  if (!isObject(input)) {
    return { ok: false, issues: [{ path: 'resource', message: 'Enter a place.' }] };
  }
  const issues = validateHours(input.hours);
  const { id, name, description, phone, updatedAt } = input;
  if (typeof id !== 'string' || id.length > 64 || !RESOURCE_ID.test(id)) {
    issues.push({ path: 'id', message: 'Use up to 64 lowercase letters, numbers, and hyphens.' });
  }
  if (!isNonBlank(name) || name.trim().length > LIMITS.name) {
    issues.push({ path: 'name', message: `Add a name with up to ${LIMITS.name} characters.` });
  }
  if (!isNonBlank(description) || description.trim().length > LIMITS.description) {
    issues.push({
      path: 'description',
      message: `Add a description with up to ${LIMITS.description} characters.`,
    });
  }
  checkChoices(input.categories, 'categories', issues);
  checkChoices(input.barriers, 'barriers', issues);
  checkOptionalText(input.address, 'address', LIMITS.address, issues);
  checkOptionalText(input.eligibilityNote, 'eligibilityNote', LIMITS.note, issues);
  if (phone !== undefined && (typeof phone !== 'string' || normalizePhoneInput(phone) !== phone)) {
    issues.push({ path: 'phone', message: 'Use +1 and a 10-digit phone number.' });
  }
  for (const path of ['website', 'sourceUrl']) {
    if (path === 'website' && input.website === undefined) continue;
    if (!isWebUrl(input[path])) {
      issues.push({ path, message: `Use an http or https link with up to ${LIMITS.url} characters.` });
    }
  }
  if (input.transit !== undefined) checkTransit(input.transit, issues);
  if (dayIndexFromDate(input.lastVerified) === null) {
    issues.push({ path: 'lastVerified', message: 'Use a date like 2026-12-31.' });
  }
  if (typeof input.published !== 'boolean') {
    issues.push({ path: 'published', message: 'Choose whether to publish this place.' });
  }
  if (
    updatedAt !== undefined &&
    (typeof updatedAt !== 'string' || !Number.isFinite(Date.parse(updatedAt)))
  ) {
    issues.push({ path: 'updatedAt', message: 'Use a valid date and time.' });
  }
  return checked<Resource>(input, issues);
}

interface InvalidResource {
  index: number;
  id?: string;
  issues: ValidationIssue[];
}

/** Keep the input order on both sides. Callers can warn about failures without logging raw data. */
export function sanitizeResources(inputs: readonly unknown[]): {
  valid: Resource[];
  invalid: InvalidResource[];
} {
  const valid: Resource[] = [];
  const invalid: InvalidResource[] = [];
  for (const [index, input] of inputs.entries()) {
    const result = validateResource(input);
    if (result.ok) {
      valid.push(result.value);
    } else {
      const error: InvalidResource = { index, issues: result.issues };
      if (isObject(input) && typeof input.id === 'string') error.id = input.id;
      invalid.push(error);
    }
  }
  return { valid, invalid };
}

/** Build a fresh draft. Only fields from the active report form may enter the offline queue. */
export function normalizeReportDraft(input: unknown): Result<ReportDraft> {
  const data = isObject(input) ? input : {};
  const kind = typeof data.kind === 'string' ? data.kind.trim() : '';
  if (!isReportKind(kind)) {
    return { ok: false, issues: [{ path: 'kind', message: 'Pick a type of report.' }] };
  }
  const issues: ValidationIssue[] = [];
  const draft: ReportDraft = { kind };
  const fields = kind === 'new_place'
    ? ['placeName', 'placeAddress', 'placeDetails', 'placeHours', 'note'] as const
    : ['resourceId', 'note'] as const;

  for (const path of fields) {
    const raw = data[path];
    const text = typeof raw === 'string' ? raw.trim() : '';
    const max = path === 'placeName' ? LIMITS.placeName : LIMITS.reportText;
    if (path === 'placeName' && !text) {
      issues.push({ path, message: 'Please add the place name.' });
    } else if (path === 'resourceId' && !text) {
      issues.push({ path, message: 'Please pick a place.' });
    } else if (raw !== undefined && (typeof raw !== 'string' || text.length > max)) {
      issues.push({ path, message: `Use up to ${max} characters.` });
    } else if (raw !== undefined) {
      draft[path] = text;
    }
  }
  if (kind === 'new_place') {
    const category = typeof data.placeCategory === 'string' ? data.placeCategory.trim() : '';
    if (isCategoryId(category)) draft.placeCategory = category;
    else issues.push({ path: 'placeCategory', message: 'Please pick one.' });
  }
  return issues.length ? { ok: false, issues } : { ok: true, value: draft };
}

export function validateReportStatusUpdate(
  input: unknown,
): Result<{ id: string; status: ReportStatus }> {
  const { id, status } = isObject(input) ? input : {};
  const issues: ValidationIssue[] = [];
  if (typeof id !== 'string' || !UUID.test(id)) {
    issues.push({ path: 'id', message: 'Pick a report with a valid ID.' });
  }
  if (!isReportStatus(status)) {
    issues.push({ path: 'status', message: 'Pick a report status.' });
  }
  return checked({ id, status }, issues);
}

function checkId(value: unknown, path: string, ids: Set<string>, issues: ValidationIssue[]): void {
  if (!isNonBlank(value) || ids.has(value)) {
    issues.push({ path, message: 'Use a unique ID.' });
  } else {
    ids.add(value);
  }
}

function checkStep(step: unknown, path: string, ids: Set<string>, issues: ValidationIssue[]): void {
  if (!isObject(step)) {
    issues.push({ path, message: 'Add a step.' });
    return;
  }
  checkId(step.id, `${path}.id`, ids, issues);
  if (!isNonBlank(step.title)) issues.push({ path: `${path}.title`, message: 'Add a title.' });
  if (!isNonBlank(step.description)) {
    issues.push({ path: `${path}.description`, message: 'Add a description.' });
  }
  if (!isCategoryId(step.category)) {
    issues.push({ path: `${path}.category`, message: 'Pick a category.' });
  }
  const items = step.whatToBring;
  if (items !== undefined && (!Array.isArray(items) || !items.every(isNonBlank))) {
    issues.push({ path: `${path}.whatToBring`, message: 'List what to bring.' });
  }
}

/** Step IDs are unique across the entire plan because the progress store uses a single set. */
export function validateRoadmap(input: unknown): Result<Roadmap> {
  if (!isObject(input)) {
    return { ok: false, issues: [{ path: 'roadmap', message: 'Add a plan.' }] };
  }
  const issues: ValidationIssue[] = [];
  if (typeof input.version !== 'number' || !Number.isInteger(input.version) || input.version < 1) {
    issues.push({ path: 'version', message: 'Use a positive version number.' });
  }
  if (!Array.isArray(input.phases) || input.phases.length !== 3) {
    issues.push({ path: 'phases', message: 'Add 3 phases.' });
    return { ok: false, issues };
  }
  const phaseIds = new Set<string>();
  const stepIds = new Set<string>();
  for (const [i, phase] of input.phases.entries()) {
    const path = `phases[${i}]`;
    if (!isObject(phase)) {
      issues.push({ path, message: 'Add a phase.' });
      continue;
    }
    checkId(phase.id, `${path}.id`, phaseIds, issues);
    if (!isNonBlank(phase.title)) issues.push({ path: `${path}.title`, message: 'Add a title.' });
    if (!isNonBlank(phase.summary)) issues.push({ path: `${path}.summary`, message: 'Add a summary.' });
    if (!Array.isArray(phase.steps) || phase.steps.length !== 4) {
      issues.push({ path: `${path}.steps`, message: 'Add 4 steps.' });
      continue;
    }
    for (const [j, step] of phase.steps.entries()) {
      checkStep(step, `${path}.steps[${j}]`, stepIds, issues);
    }
  }
  return checked<Roadmap>(input, issues);
}
