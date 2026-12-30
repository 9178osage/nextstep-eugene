// Feature: nextstep-eugene, Property 17: Stored data parsers are total on untrusted strings
import fc from 'fast-check';
import { expect, it } from 'vitest';
import { parseSnapshot } from '@/lib/dataService';
import { parseLocalStore } from '@/lib/localStore';
import { parseQueue } from '@/lib/offlineQueue';
import { parseProgress } from '@/lib/planProgress';
import { parsePrefs } from '@/lib/storage';

const ids = new Set(['food-today', 'safe-sleep']);

it('accepts arbitrary strings without throwing and resets invalid storage formats', () => {
  const raw = fc.option(fc.oneof(fc.string(), fc.json()));
  fc.assert(fc.property(raw, (value) => {
    expect(() => {
      parseQueue(value);
      parseProgress(value, ids);
      parsePrefs(value);
      parseSnapshot(value);
      parseLocalStore(value);
    }).not.toThrow();

    // Wrap arbitrary input in a known-invalid container for all five formats.
    const invalid = JSON.stringify({
      version: 1, schemaVersion: -1,
      items: [value], done: [123, value], upserts: [value],
      largeText: [value], highContrast: { value },
    });
    for (const damaged of [invalid, value === null ? null : '{' + value + '!']) {
      expect(parseQueue(damaged)).toEqual([]);
      expect(parseProgress(damaged, ids)).toEqual(new Set());
      expect(parsePrefs(damaged)).toEqual({ largeText: false, highContrast: false });
      expect(parseSnapshot(damaged)).toBeNull();
      expect(parseLocalStore(damaged)).toEqual({ version: 1, upserts: {} });
    }
  }), { examples: [[null], [''], ['{"version":1}'], ['null'], ['[]'], ['{']] });
});
