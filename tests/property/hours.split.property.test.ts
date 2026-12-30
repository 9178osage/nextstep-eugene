// Feature: nextstep-eugene, Property 2: Splitting an opening period preserves live status
import fc from 'fast-check';
import { expect, it } from 'vitest';
import { getLiveStatus, validateHours } from '@/lib/hoursEngine';
import { DAY_KEYS } from '@/lib/vocab';
import { arbInstant, arbWeeklySpec, clockText } from '../helpers/arbitraries';
import { readTime } from '../helpers/referenceHours';

// Pick a period that has an interior minute, giving midnight splits extra weight.
const arbSplit = arbWeeklySpec.map(({ weekly }) => {
  const choices = DAY_KEYS.flatMap((day) => (weekly[day] ?? []).map((range, index) => {
    const start = readTime(range.open);
    const close = readTime(range.close);
    return { day, index, start, end: close < start ? close + 1440 : close };
  })).filter(({ start, end }) => end > start + 1);
  return { weekly, choices };
}).filter(({ choices }) => choices.length > 0)
  .chain(({ weekly, choices }) => fc.constantFrom(...choices).chain(({ day, index, start, end }) => {
    const interior = fc.integer({ min: start + 1, max: end - 1 });
    const cut = end > 1440 ? fc.oneof(fc.constant(1440), interior) : interior;
    return cut.map((minute) => ({ weekly, day, index, minute }));
  }));

it('keeps the same status, change time and label even when a split crosses into Monday', () => {
  fc.assert(
    fc.property(arbSplit, arbInstant, ({ weekly, day, index, minute }, now) => {
      const split = structuredClone(weekly);
      const range = split[day]![index];
      const secondDay = minute < 1440 ? day : DAY_KEYS[(DAY_KEYS.indexOf(day) + 1) % 7];
      const second = { open: clockText(minute % 1440), close: range.close };
      range.close = clockText(minute > 1440 ? minute - 1440 : minute);
      (split[secondDay] ??= []).push(second);

      const after = { kind: 'weekly' as const, weekly: split };
      expect(validateHours(after)).toEqual([]);
      expect(getLiveStatus(after, now)).toEqual(getLiveStatus({ kind: 'weekly', weekly }, now));
    }),
    { numRuns: 300, examples: [[{
      weekly: { sun: [{ open: '22:00', close: '07:00' }] }, day: 'sun', index: 0, minute: 1440,
    }, new Date('2026-01-05T07:30Z')]] },
  );
});
