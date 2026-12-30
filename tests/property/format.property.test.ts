// Feature: nextstep-eugene, Property 11: Stale information
import fc from 'fast-check';
import { expect, it } from 'vitest';
import {
  daysBetween,
  directionsUrl,
  formatPhone,
  generateResourceId,
  isStale,
  normalizePhoneInput,
  telHref,
} from '@/lib/format';

it('marks information stale only after 90 calendar days', () => {
  const calendarDate = fc.date({
    min: new Date('0000-01-01'),
    max: new Date('9999-12-31'),
    noInvalidDate: true,
  }).map((date) => date.toISOString().slice(0, 10));

  fc.assert(
    fc.property(calendarDate, calendarDate, (lastVerified, today) => {
      const days = (Date.parse(today) - Date.parse(lastVerified)) / 86_400_000;
      expect(daysBetween(lastVerified, today)).toBe(days);
      expect(isStale(lastVerified, today)).toBe(days > 90);
    }),
    { examples: [['2026-01-01', '2026-04-01'], ['2026-01-01', '2026-04-02']] },
  );
});

// Feature: nextstep-eugene, Property 12: Phone and transit links round-trip
it('preserves the phone number and the full transit destination', () => {
  const phone = fc.stringMatching(/^\+1[2-9]\d{2}[2-9]\d{6}$/);
  const address = fc.string({ unit: 'binary', minLength: 1 });
  fc.assert(
    fc.property(phone, address, (number, destination) => {
      expect(normalizePhoneInput(formatPhone(number))).toBe(number);
      expect(telHref(number)).toBe('tel:' + number);
      const url = new URL(directionsUrl(destination));
      expect(url.origin + url.pathname).toBe('https://www.google.com/maps/dir/');
      expect(url.searchParams.get('api')).toBe('1');
      expect(url.searchParams.get('destination')).toBe(destination);
      expect(url.searchParams.get('travelmode')).toBe('transit');
    }),
    { examples: [['+15415550100', 'A & B #3 + 100%?travelmode=driving']] },
  );
});

// Feature: nextstep-eugene, Property 27: Unique and valid resource IDs
it('produces an unused resource ID even after repeated collisions', () => {
  const name = fc.oneof(
    fc.string({ unit: 'grapheme' }),
    fc.string({ minLength: 60, maxLength: 160 }),
    fc.string(),
  );
  fc.assert(
    fc.property(name, fc.array(fc.string()), fc.nat(20), (value, ids, collisions) => {
      const existing = new Set(ids);
      const base = generateResourceId(value, new Set());
      for (let i = 1; i <= collisions; i++) {
        existing.add(i === 1 ? base : `${base}-${i}`);
      }
      const id = generateResourceId(value, existing);
      expect(existing.has(id)).toBe(false);
      expect(id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
      expect(id.length).toBeLessThanOrEqual(64);
    }),
  );
});
