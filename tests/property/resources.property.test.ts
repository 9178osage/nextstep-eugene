// Feature: nextstep-eugene, Property 28: Resource validation
import fc from 'fast-check';
import { expect, it } from 'vitest';
import { fromResourceRow, RESOURCE_COLUMNS, toResourceRow } from '@/lib/rowMapping';
import { sanitizeResources, validateResource } from '@/lib/validation';
import { arbCorruptResource, arbResource } from '../helpers/arbitraries';

it('preserves valid resources and points to the field with a defect', () => {
  fc.assert(
    fc.property(arbResource, arbCorruptResource, (resource, { input, field }) => {
      const original = structuredClone(resource);
      expect(validateResource(resource)).toEqual({ ok: true, value: original });

      const result = validateResource(input);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.issues.some(({ path }) => path.startsWith(field))).toBe(true);
      }
    }),
  );
});

// Feature: nextstep-eugene, Property 21: Resource list sanitization
it('keeps valid resources in order and reports every invalid input index', () => {
  // Label records by construction so the expected partition is independent of the validator.
  const entry = fc.oneof(
    arbResource.map((input) => ({ valid: true, input } as const)),
    arbCorruptResource.map(({ input }) => ({ valid: false, input } as const)),
    fc.constantFrom(null, false, 0, 'invalid', []).map((input) => ({ valid: false, input } as const)),
  );
  fc.assert(
    fc.property(fc.array(entry), (entries) => {
      const expected = entries.flatMap((item) => item.valid ? [item.input] : []);
      const invalidIndices = entries.flatMap((item, index) => item.valid ? [] : [index]);
      const { valid, invalid } = sanitizeResources(entries.map(({ input }) => input));
      expect(valid).toEqual(expected);
      expect(invalid.map(({ index }) => index)).toEqual(invalidIndices);
      for (const { index, id, issues } of invalid) {
        const { input } = entries[index];
        expect(issues.length).toBeGreaterThan(0);
        if (input && typeof input === 'object' && 'id' in input && typeof input.id === 'string') {
          expect(id).toBe(input.id);
        }
      }
    }),
  );
});

// Feature: nextstep-eugene, Property 19: Resource row round-trip
it('writes only resource columns and reconstructs the original validated resource', () => {
  fc.assert(
    fc.property(arbResource, (resource) => {
      const original = structuredClone(resource);
      const row = toResourceRow(resource);
      expect(Object.keys(row).sort()).toEqual([...RESOURCE_COLUMNS].sort());
      expect(row.eligibility_note).toBe(original.eligibilityNote ?? null);
      expect(row.source_url).toBe(original.sourceUrl);
      expect(row.last_verified).toBe(original.lastVerified);
      const restored = fromResourceRow(row);
      expect(restored).toEqual(original);
      expect(validateResource(restored)).toEqual({ ok: true, value: original });
    }),
  );
});
