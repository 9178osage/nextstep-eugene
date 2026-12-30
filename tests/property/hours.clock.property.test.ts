// Feature: nextstep-eugene, Property 5: Clock parsing and formatting round-trip
import fc from 'fast-check';
import { expect, it } from 'vitest';
import { formatClock, formatWhen, parseHHMM, toHHMM, toPacificWallClock } from '@/lib/hoursEngine';
import { arbInstant, clockText } from '../helpers/arbitraries';
import { referenceClock } from '../helpers/referenceHours';

it('round-trips every kind of clock time and rejects other strings', () => {
  const valid = new Set(Array.from({ length: 1441 }, (_, m) => clockText(m)));
  const invalid = fc.oneof(
    fc.string(),
    fc.stringMatching(/^\d{1,3}:\d{1,3}$/),
    fc.integer({ min: 0, max: 1440 }).map((m) => clockText(m) + ' '),
  ).filter((value) => !valid.has(value));
  fc.assert(
    fc.property(fc.integer({ min: 0, max: 1440 }), invalid, (minute, bad) => {
      expect(toHHMM(minute)).toBe(clockText(minute));
      expect(parseHHMM(toHHMM(minute))).toBe(minute);
      expect(parseHHMM(bad)).toBeNull();
      const label = formatClock(minute);
      if (minute === 0 || minute === 1440) expect(label).toBe('midnight');
      else if (minute === 720) expect(label).toBe('noon');
      else {
        expect(label).toMatch(/^(1[0-2]|[1-9])(:[0-5]\d)? (AM|PM)$/);
        expect(label).not.toContain(':00');
        const [time, period] = label.split(' ');
        const [hour, mins = 0] = time.split(':').map(Number);
        expect(hour % 12 * 60 + mins + (period === 'PM' ? 720 : 0)).toBe(minute);
      }
    }),
    { examples: [[0, '24:01'], [720, '12:60'], [1440, '0:00'], [1020, '17:00\n']] },
  );
});

// Feature: nextstep-eugene, Property 6: Relative dates use the display day of midnight
it('uses today, tomorrow, a weekday or a month and day as the prefix', () => {
  const weekday = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'short' });
  const monthDay = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' });
  const target = fc.oneof(
    fc.nat(30 * 1440).map((minutes) => ({ minutes })),
    fc.integer({ min: 1, max: 30 }).map((midnight) => ({ midnight })),
  );
  fc.assert(
    fc.property(arbInstant, target, (instant, offset) => {
      const { day, minute } = referenceClock(instant);
      const delta = 'minutes' in offset ? offset.minutes : offset.midnight * 1440 - minute;
      const t = day * 1440 + minute + delta;
      const displayDay = Math.floor(t / 1440) - (t % 1440 === 0 ? 1 : 0);
      const date = new Date(displayDay * 86_400_000);
      const gap = displayDay - day;
      let prefix = '';
      if (gap >= 7) prefix = monthDay.format(date) + ', ';
      else if (gap >= 2) prefix = weekday.format(date) + ' ';
      else if (gap === 1) prefix = 'tomorrow ';
      expect(formatWhen(t, toPacificWallClock(instant))).toBe(prefix + formatClock(t % 1440));
    }),
  );
});
