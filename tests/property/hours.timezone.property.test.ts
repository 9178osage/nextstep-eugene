// Feature: nextstep-eugene, Property 3: Live status is independent of the device time zone
import fc from 'fast-check';
import { expect, it } from 'vitest';
import { getLiveStatus } from '@/lib/hoursEngine';
import { arbHours, arbInstant } from '../helpers/arbitraries';

const zones = [
  'UTC', 'America/New_York', 'Asia/Shanghai', 'Australia/Lord_Howe',
  'Pacific/Kiritimati', 'America/Los_Angeles',
];

it('gives the same result as UTC with a different system time zone', () => {
  const original = process.env.TZ;
  try {
    fc.assert(
      fc.property(arbHours, arbInstant, fc.constantFrom(...zones), (hours, now, zone) => {
        process.env.TZ = 'UTC';
        expect(Math.abs(now.getTimezoneOffset())).toBe(0);
        const baseline = getLiveStatus(hours, now);
        process.env.TZ = zone;
        // Detect a test runner that ignores changes to TZ.
        if (zone !== 'UTC') expect(now.getTimezoneOffset()).not.toBe(0);
        expect(getLiveStatus(hours, now)).toEqual(baseline);
      }),
      { numRuns: 300 },
    );
  } finally {
    if (original === undefined) delete process.env.TZ;
    else process.env.TZ = original;
  }
});
