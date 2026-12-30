// Feature: nextstep-eugene, Property 18: Local edits override bundled places without reordering
import fc from 'fast-check';
import { afterEach, expect, it, vi } from 'vitest';
import {
  decideRefresh, mergeLocalOverrides, parseSnapshot, serializeSnapshot,
  type RefreshOutcome, type ResourceState,
} from '@/lib/dataService';
import { applyStatus, listReports } from '@/lib/localStore';
import { SNAPSHOT_SCHEMA_VERSION } from '@/lib/config';
import type { ResourceSnapshot, StoredReport } from '@/lib/types';
import { REPORT_STATUSES } from '@/lib/vocab';
import { arbCorruptResource, arbInstant, arbResource } from '../helpers/arbitraries';

afterEach(() => vi.restoreAllMocks());

const arbList = fc.uniqueArray(arbResource, { selector: (r) => r.id, maxLength: 10 });
const arbIso = arbInstant.map((date) => date.toISOString());

it('merges new places, edits and unpublishing idempotently and preserves original positions', () => {
  fc.assert(fc.property(arbList, arbList, fc.nat(), (bundled, edits, split) => {
    const replaced = edits.map((edit, i) =>
      i < split % (bundled.length + 1) ? { ...edit, id: bundled[i].id } : edit);
    const upserts = Object.fromEntries(replaced.map((place) => [place.id, place]));
    const merged = mergeLocalOverrides(bundled, upserts);
    const originalIds = bundled.map(({ id }) => id);
    const allIds = new Set([...originalIds, ...Object.keys(upserts)]);
    expect(merged.map(({ id }) => id)).toEqual([...allIds]);
    for (const place of merged) {
      const original = bundled.find((entry) => entry.id === place.id);
      expect(place).toEqual(Object.hasOwn(upserts, place.id) ? upserts[place.id] : original);
    }
    expect(mergeLocalOverrides(merged, upserts)).toEqual(merged);
  }));
});

// Feature: nextstep-eugene, Property 20: Snapshot round-trip and schema version gate
it('preserves valid snapshots exactly and discards versions it cannot read', () => {
  const version = fc.oneof(fc.integer(), fc.string(), fc.constant(null))
    .filter((v) => v !== SNAPSHOT_SCHEMA_VERSION);
  fc.assert(fc.property(arbList, arbIso, version, (resources, fetchedAt, otherVersion) => {
    const snapshot: ResourceSnapshot = {
      resources, fetchedAt, schemaVersion: SNAPSHOT_SCHEMA_VERSION, source: 'supabase',
    };
    // JSON preserves the fields of fast-check's null-prototype records, not their prototypes.
    expect(parseSnapshot(serializeSnapshot(snapshot))).toEqual(snapshot);
    expect(parseSnapshot(JSON.stringify({ ...snapshot, schemaVersion: otherVersion }))).toBeNull();
  }));
});

// Feature: nextstep-eugene, Property 22: Only successful, non-empty refreshes replace data
it('retains existing data on errors or entirely corrupt results and never exposes drafts', () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const current: fc.Arbitrary<ResourceState> = fc.record({
    resources: arbList.map((list) => list.filter((resource) => resource.published)),
    source: fc.constantFrom('bundled', 'snapshot', 'supabase', 'local'),
    fetchedAt: fc.option(arbIso),
    refreshing: fc.boolean(),
  });
  const error: fc.Arbitrary<RefreshOutcome> = fc.oneof(
    fc.record({ kind: fc.constantFrom('network_error', 'timeout') }),
    fc.record({ kind: fc.constant('http_error' as const), status: fc.integer({ min: 400, max: 599 }) }),
  );
  fc.assert(fc.property(current, error, arbList, arbCorruptResource, arbIso,
    (before, failure, valid, bad, at) => {
      const saved = { ...before, refreshing: false };
      expect(decideRefresh(before, failure)).toEqual(saved);
      expect(decideRefresh(before, { kind: 'success', resources: [], at })).toEqual(saved);
      const outcome = { kind: 'success' as const, resources: [bad.input, ...valid], at };
      const next = decideRefresh(before, outcome);
      expect(next).toEqual(valid.length ? {
        resources: valid.filter((r) => r.published), source: 'supabase', fetchedAt: at, refreshing: false,
      } : saved);
    }));
});

// Feature: nextstep-eugene, Property 30: Filtering, sorting and updating local reports
it('updates only the chosen report and lists each status from newest to oldest', () => {
  const status = fc.constantFrom(...REPORT_STATUSES);
  const report: fc.Arbitrary<StoredReport> = fc.record({
    id: fc.uuid(), kind: fc.constant('helpful' as const), resourceId: fc.constant('center'),
    status, createdAt: arbIso, resolvedAt: fc.option(arbIso),
  });
  const updates = fc.array(fc.record({ index: fc.nat(), status, time: arbIso }), { minLength: 1 });
  fc.assert(fc.property(fc.uniqueArray(report, { selector: (r) => r.id }), updates, (input, ops) => {
    let reports = input;
    for (const op of ops) {
      const index = op.index % (reports.length + 1);
      const id = reports[index]?.id ?? 'missing';
      const next = applyStatus(reports, id, op.status, op.time);
      const expected = [...reports];
      if (index < reports.length) {
        expected[index] = {
          ...reports[index], status: op.status, resolvedAt: op.status === 'new' ? null : op.time,
        };
      }
      expect(next).toEqual(expected);
      reports = next;
      const sorted = [...reports].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      for (const status of REPORT_STATUSES) {
        expect(listReports(reports, status)).toEqual(sorted.filter((r) => r.status === status));
      }
    }
  }));
});
