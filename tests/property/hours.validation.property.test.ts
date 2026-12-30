// Feature: nextstep-eugene, Property 7: Valid hours pass and defects identify the affected field
import fc from 'fast-check';
import { expect, it } from 'vitest';
import { validateHours } from '@/lib/hoursEngine';
import { DAY_KEYS } from '@/lib/vocab';
import { arbHours, arbTimeRange, arbWeeklySpec } from '../helpers/arbitraries';

it('accepts all four kinds and pinpoints each injected defect', () => {
  const unknownDay = fc.constantFrom('__proto__', 'constructor', 'Mon', 'monday', 'abc');
  const badTime = fc.constantFrom('7:30', '24:01', '23:60', ' 09:00', '10:00 ', '-1:30', '');
  const badDate = fc.constantFrom('02-30', '04-31', '00-01', '12-32', '13-01', '2-01', '09-00');
  const sample = fc.record({
    hours: arbHours, week: arbWeeklySpec, day: fc.constantFrom(...DAY_KEYS),
    range: arbTimeRange, unknownDay, badTime, badDate,
  });
  fc.assert(
    fc.property(sample, ({ hours, week, day, range, unknownDay, badTime, badDate }) => {
      expect(validateHours(hours)).toEqual([]);
      expect(validateHours(week)).toEqual([]);
      const check = (input: unknown, path: string) => {
        const issues = validateHours(input);
        expect(issues.some((issue) => issue.path === path && issue.message.length > 0)).toBe(true);
      };
      const previous = week.weekly[day] ?? [];
      const path = `hours.weekly.${day}[${previous.length}]`;
      const append = (patch: Partial<typeof range>) => ({
        ...week, weekly: { ...week.weekly, [day]: [...previous, { ...range, ...patch }] },
      });
      check(append({ open: badTime }), path + '.open');
      check(append({ close: badTime }), path + '.close');
      check(append({ close: range.open }), path + '.close');
      check(append({ open: '24:00' }), path + '.open');
      check({ ...week, weekly: { ...week.weekly, [unknownDay]: [range] } }, `hours.weekly.${unknownDay}`);
      check({ ...hours, season: { start: badDate, end: '12-31' } }, 'hours.season.start');
      check({ ...hours, season: { start: '01-01', end: badDate } }, 'hours.season.end');
      const dates = week.closedDates ?? [];
      check({ ...week, closedDates: [...dates, '2025-02-29'] }, `hours.closedDates[${dates.length}]`);
    }),
  );
});
