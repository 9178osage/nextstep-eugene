// Feature: nextstep-eugene, Property 1: Live status agrees with a minute-by-minute model
import fc from 'fast-check';
import { expect, it } from 'vitest';
import { getLiveStatus } from '@/lib/hoursEngine';
import { arbAlwaysSpec, arbInstant, arbWeeklySpec } from '../helpers/arbitraries';
import { referenceClock, referenceDate, referenceStatus } from '../helpers/referenceHours';

it('returns the first change in the Pacific minute grid', () => {
  const schedule = fc.oneof({ weight: 3, arbitrary: arbWeeklySpec }, arbAlwaysSpec);
  const daysOff = fc.uniqueArray(fc.integer({ min: -1, max: 14 }), { maxLength: 6 });
  fc.assert(
    fc.property(schedule, arbInstant, daysOff, (hours, now, offsets) => {
      // Also sample days off close enough to actually affect the search.
      const { day } = referenceClock(now);
      const nearby = offsets.map((offset) => referenceDate(day + offset));
      const spec = nearby.length
        ? { ...hours, closedDates: [...hours.closedDates ?? [], ...nearby] }
        : hours;
      const expected = referenceStatus(spec, now);
      const actual = getLiveStatus(spec, now);
      expect(actual.kind).toBe(expected.kind);
      expect(actual.changeAt).toBe(expected.changeAt);
    }),
    { numRuns: 300 },
  );
});
