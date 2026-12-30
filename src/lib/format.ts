import { PACIFIC_TZ, STALE_DAYS } from './config';
import { dayIndexFromDate, formatMonthDay, pacificToday } from './hoursEngine';

export function formatPhone(e164: string): string {
  return e164.replace(/^\+1(\d{3})(\d{3})(\d{4})$/, '($1) $2-$3');
}

export function telHref(e164: string): string {
  return `tel:${e164}`;
}

/** Accept common US punctuation and an optional 1 or +1 country code. */
export function normalizePhoneInput(input: string): string | null {
  const compact = input.replace(/[\s().-]/g, '');
  const match = /^(?:\+?1)?([2-9]\d{2}[2-9]\d{6})$/.exec(compact);
  return match ? `+1${match[1]}` : null;
}

export function directionsUrl(address: string): string {
  const params = new URLSearchParams({ api: '1', destination: address, travelmode: 'transit' });
  return `https://www.google.com/maps/dir/?${params}`;
}

const PACIFIC_DATE_TIME = new Intl.DateTimeFormat('en-US', {
  timeZone: PACIFIC_TZ,
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
});

/** A date-only value is already a Pacific calendar date, not an instant at UTC midnight. */
export function formatPacificDate(value: string | Date): string {
  const date = typeof value === 'string' && !value.includes('T')
    ? value
    : pacificToday(new Date(value));
  return `${formatMonthDay(date)}, ${date.slice(0, 4)}`;
}

export function formatPacificDateTime(iso: string): string {
  // Bundled data provides a verification date without a time of day.
  if (!iso.includes('T')) return formatPacificDate(iso);
  return PACIFIC_DATE_TIME.format(new Date(iso));
}

/** Count calendar days, including days with a daylight saving time change. */
export function daysBetween(from: string, to: string): number {
  const start = dayIndexFromDate(from);
  const end = dayIndexFromDate(to);
  if (start === null || end === null) throw new RangeError('Expected two YYYY-MM-DD dates');
  return end - start;
}

export function isStale(lastVerified: string, today: string, thresholdDays = STALE_DAYS): boolean {
  return daysBetween(lastVerified, today) > thresholdDays;
}

export function generateResourceId(name: string, existing: ReadonlySet<string>): string {
  const base = name
    .normalize('NFKD')
    .toLowerCase()
    .replace(/\p{M}/gu, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-/, '')
    .slice(0, 60)
    .replace(/-$/, '') || 'place';

  let id = base;
  for (let n = 2; existing.has(id); n++) {
    const suffix = `-${n}`;
    // A four-digit or longer counter needs more than the four reserved characters.
    id = base.slice(0, 64 - suffix.length).replace(/-$/, '') + suffix;
  }
  return id;
}

export function newUuid(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();

  // getRandomValues also works on local HTTP. Set the UUID v4 version and variant bits.
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
