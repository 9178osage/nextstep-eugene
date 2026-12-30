// Feature: nextstep-eugene, Property 4: Season windows apply to every kind of hours
import fc from 'fast-check';
import { expect, it } from 'vitest';
import { getLiveStatus, isInSeason, nextSeasonStart } from '@/lib/hoursEngine';
import type { Season } from '@/lib/types';
import { arbAlwaysSpec, arbInstant, arbSeason, arbWeeklySpec } from '../helpers/arbitraries';
import { referenceClock, referenceDate, referenceStatus } from '../helpers/referenceHours';

// Walk actual calendar dates to detect when the month and day reach the start of a new window.
function nextStart(day: number, season: Season): string {
  let previous = referenceDate(day).slice(5);
  for (let offset = 1; offset <= 8 * 366; offset++) {
    const date = referenceDate(day + offset);
    const md = date.slice(5);
    if (md === season.start) return date;
    if (previous < season.start && season.start < md && season.end !== season.start) return date;
    previous = md;
  }
  throw new Error('No start found in eight years');
}

it('handles inclusive endpoints, cross-year windows and seasonal closures', () => {
  const display = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' });
  fc.assert(
    fc.property(arbSeason, arbInstant, fc.oneof(arbAlwaysSpec, arbWeeklySpec), (season, now, hours) => {
      const { day, date } = referenceClock(now);
      const md = date.slice(5);
      const { start, end } = season;
      const inside = start > end ? !(end < md && md < start) : start <= md && md <= end;
      expect(isInSeason(date, season)).toBe(inside);
      for (const endpoint of [start, end]) expect(isInSeason('2028-' + endpoint, season)).toBe(true);

      const seasonStart = nextStart(day, season);
      expect(nextSeasonStart(date, season)).toBe(seasonStart);
      const closed = {
        kind: 'closed', seasonStart,
        label: 'Closed for the season · opens ' + display.format(new Date(seasonStart)),
      };
      for (const kind of ['appointment', 'varies'] as const) {
        const label = kind === 'appointment' ? 'By appointment' : 'Hours change. Call first.';
        const call = { kind: 'call_ahead', label };
        expect(getLiveStatus({ kind }, now)).toEqual(call);
        expect(getLiveStatus({ kind, season }, now)).toEqual(inside ? call : closed);
      }

      const spec = { ...hours, season };
      const expected = referenceStatus(spec, now);
      if (expected.kind === 'closed' && expected.changeAt === undefined) {
        expect(getLiveStatus(spec, now)).toEqual(closed);
      } else {
        expect(getLiveStatus(spec, now).seasonStart).toBeUndefined();
      }
      const closedDates = Array.from({ length: 16 }, (_, i) => referenceDate(day - 1 + i));
      expect(getLiveStatus({ ...spec, closedDates }, now)).toEqual(closed);
    }),
    { numRuns: 300 },
  );
});
