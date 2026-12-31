// Feature: nextstep-eugene, Property 26: Admin guard decision table
import fc from 'fast-check';
import { expect, it } from 'vitest';
import { checkAdmin, getAdminState, safeEqual } from '@/lib/server/adminAuth';

it('enables the right passcode for each environment and requires an exact Bearer value', () => {
  const passcode = fc.oneof(
    fc.constant(undefined), fc.constant(''),
    fc.string({ minLength: 1, maxLength: 11 }),
    fc.string({ minLength: 12, maxLength: 80 }),
  );
  fc.assert(
    fc.property(
      fc.constantFrom('development', 'test', 'production'),
      passcode,
      fc.string(),
      (mode, code, other) => {
        const env: NodeJS.ProcessEnv = { NODE_ENV: mode, ADMIN_PASSCODE: code };
        const disabled = mode === 'production' && (code?.trim().length ?? 0) < 12;
        const expected = code || 'eugene-demo';
        expect(getAdminState(env)).toEqual({
          state: disabled ? 'disabled' : code ? 'enabled' : 'demo',
          expected: disabled ? null : expected,
        });
        for (const auth of [undefined, `Basic ${expected}`, `Bearer ${other}`, `Bearer ${expected}`]) {
          const request = new Request('https://example.org/api/reports', {
            headers: auth ? { Authorization: auth } : {},
          });
          const allowed = request.headers.get('Authorization') === `Bearer ${expected}`;
          const denial = disabled
            ? { ok: false, status: 503, error: 'admin_disabled' }
            : { ok: false, status: 401, error: 'unauthorized' };
          expect(checkAdmin(request, env)).toEqual(allowed && !disabled ? { ok: true } : denial);
        }
      },
    ),
  );
});

it('compares arbitrary strings including non-ASCII text and lone surrogates', () => {
  const text = fc.oneof(fc.string({ unit: 'grapheme' }), fc.constantFrom('\ud800', '\ud801', '\ufffd'));
  fc.assert(fc.property(text, text, (a, b) => {
    expect(safeEqual(a, a)).toBe(true);
    expect(safeEqual(a, b)).toBe(a === b);
  }));
});
