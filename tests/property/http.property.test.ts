// Feature: nextstep-eugene, Property 29: Request body byte and JSON limits
import fc from 'fast-check';
import { expect, it } from 'vitest';
import { parseBodyText } from '@/lib/server/http';

it('counts UTF-8 bytes before parsing arbitrary JSON and malformed bodies', () => {
  const limit = 32768;
  const nearLimit = fc.tuple(fc.integer({ min: -3, max: 3 }), fc.boolean())
    .map(([offset, valid]) => `"${'好'.repeat(10920)}${' '.repeat(6 + offset)}${valid ? '"' : '!'}`);
  const text = fc.oneof(fc.string({ unit: 'grapheme' }), fc.json(), nearLimit);
  fc.assert(fc.property(text, (input) => {
    const parsed = parseBodyText(input, limit);
    if (new TextEncoder().encode(input).length > limit) {
      expect(parsed).toEqual({ ok: false, status: 413, error: 'body_too_large' });
      return;
    }
    let value: unknown;
    try {
      value = JSON.parse(input);
    } catch {
      expect(parsed).toEqual({ ok: false, status: 400, error: 'invalid_json' });
      return;
    }
    expect(parsed).toEqual({ ok: true, value });
  }));
});
