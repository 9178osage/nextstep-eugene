import { describe, expect, it } from 'vitest';
import { fromResourceRow } from '@/lib/rowMapping';
import {
  normalizeReportDraft,
  sanitizeResources,
  validateReportStatusUpdate,
  validateResource,
  validateRoadmap,
} from '@/lib/validation';

it('preserves the server timestamp and reports exact field paths for damaged rows', () => {
  const updatedAt = '2026-12-01T19:20:00+00:00';
  const place = fromResourceRow({
    id: 'center',
    name: 'Center',
    categories: ['day_center'],
    description: 'Stop by for help.',
    hours: { kind: 'always' },
    barriers: [],
    source_url: 'https://example.org/',
    last_verified: '2026-12-01',
    updated_at: updatedAt,
    published: false,
  });
  const result = validateResource(place);
  expect(result).toMatchObject({ ok: true, value: { updatedAt, published: false } });
  if (!result.ok) return;
  const hours = { kind: 'weekly', weekly: { mon: [{ open: '24:00', close: '14:00' }] } };
  const { invalid } = sanitizeResources([null, place, { ...result.value, hours }]);
  expect(invalid).toMatchObject([
    { index: 0, issues: [{ path: 'resource' }] },
    { index: 2, id: 'center', issues: [{ path: 'hours.weekly.mon[0].open' }] },
  ]);
});

describe('report validation', () => {
  it('trims allowed fields and discards extra data before storage', () => {
    expect(normalizeReportDraft({
      kind: ' helpful ', resourceId: ' center ', note: ' Nice! ', email: 'extra', status: 'resolved',
    })).toEqual({ ok: true, value: { kind: 'helpful', resourceId: 'center', note: 'Nice!' } });
    const placeName = 'A'.repeat(120);
    const placeHours = 'B'.repeat(500);
    expect(normalizeReportDraft({
      kind: 'new_place', placeName: ` ${placeName} `, placeHours, placeCategory: ' food ', id: 'extra',
    })).toEqual({ ok: true, value: { kind: 'new_place', placeName, placeHours, placeCategory: 'food' } });
  });

  it('returns the form prompts for a missing name and an unknown category', () => {
    expect(normalizeReportDraft({ kind: 'new_place', placeName: '  ', placeCategory: 'constructor' }))
      .toEqual({
        ok: false,
        issues: [
          { path: 'placeName', message: 'Please add the place name.' },
          { path: 'placeCategory', message: 'Please pick one.' },
        ],
      });
  });

  it('requires a resource ID for existing places and checks optional text limits', () => {
    expect(normalizeReportDraft({ kind: 'other', resourceId: ' ', note: 'x'.repeat(501) }))
      .toMatchObject({ ok: false, issues: [{ path: 'resourceId' }, { path: 'note' }] });
  });

  it('accepts only a UUID and a known status for updates', () => {
    const id = '8d37c49e-4a1e-41f9-8b9d-f07f97d5f088';
    expect(validateReportStatusUpdate({ id, status: 'dismissed', note: 'extra' }))
      .toEqual({ ok: true, value: { id, status: 'dismissed' } });
    expect(validateReportStatusUpdate({ id: 'abc', status: 'constructor' }))
      .toMatchObject({ ok: false, issues: [{ path: 'id' }, { path: 'status' }] });
  });
});

it('requires three phases with four steps each, unique step IDs, and known categories', () => {
  const phases = [1, 2, 3].map((phase) => ({
    id: `phase-${phase}`, title: 'Start here', summary: 'Get ready.',
    steps: [1, 2, 3, 4].map((step) => ({
      id: `step-${phase}-${step}`, title: 'Ride the bus', description: 'Find your stop.',
      category: 'transit', whatToBring: ['Bus pass'],
    })),
  }));
  const plan = { version: 1, phases };
  expect(validateRoadmap(plan)).toEqual({ ok: true, value: plan });
  expect(validateRoadmap({ ...plan, phases: phases.slice(1) }).ok).toBe(false);
  phases[1].steps[0].id = phases[0].steps[0].id;
  phases[1].steps[1].category = 'unknown';
  phases[2].steps.pop();
  expect(validateRoadmap(plan)).toMatchObject({
    ok: false,
    issues: [
      { path: 'phases[1].steps[0].id' },
      { path: 'phases[1].steps[1].category' },
      { path: 'phases[2].steps' },
    ],
  });
});
