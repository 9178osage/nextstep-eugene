import { expect, it, vi } from 'vitest';
import {
  formatPacificDate,
  formatPacificDateTime,
  formatPhone,
  generateResourceId,
  newUuid,
  normalizePhoneInput,
} from '@/lib/format';

it('preserves a date-only value and converts instants to Pacific time', () => {
  expect(formatPacificDate('2026-12-12')).toBe('Dec 12, 2026');
  expect(formatPacificDateTime('2026-12-12')).toBe('Dec 12, 2026');
  expect(formatPacificDate(new Date('2026-01-01T07:59:00Z'))).toBe('Dec 31, 2025');
  expect(formatPacificDateTime('2026-12-13T00:05:00Z')).toBe('Dec 12, 4:05 PM');
  expect(formatPacificDateTime('2026-07-01T07:00:00Z')).toBe('Jul 1, 12:00 AM');
});

it('accepts US numbers with common punctuation and rejects invalid area or exchange codes', () => {
  expect(formatPhone('+15415550100')).toBe('(541) 555-0100');
  expect(normalizePhoneInput(' +1 (541) 555-0100 ')).toBe('+15415550100');
  expect(normalizePhoneInput('1.541.555.0100')).toBe('+15415550100');
  expect(normalizePhoneInput('141-555-0100')).toBeNull();
  expect(normalizePhoneInput('541-155-0100')).toBeNull();
  expect(normalizePhoneInput('541-555-0100 ext 5')).toBeNull();
});

it('uses a short slug, with a counter that still fits after 999 collisions', () => {
  expect(generateResourceId(' Café & Tea! ', new Set(['cafe-tea']))).toBe('cafe-tea-2');
  expect(generateResourceId('…', new Set())).toBe('place');
  const prefix = 'a'.repeat(58);
  const base = `${prefix}-b`;
  const existing = new Set([base]);
  for (let i = 2; i <= 999; i++) existing.add(`${base}-${i}`);
  expect(generateResourceId(base + 'c', existing)).toBe(`${prefix}-1000`);
});

it('sets UUID v4 version and variant bits when randomUUID is unavailable', () => {
  vi.stubGlobal('crypto', { getRandomValues: (bytes: Uint8Array) => bytes.fill(0xff) });
  try {
    expect(newUuid()).toBe('ffffffff-ffff-4fff-bfff-ffffffffffff');
  } finally {
    vi.unstubAllGlobals();
  }
});
