import type { DayKey, HoursSpec, LiveStatus } from '@/lib/types';

const pacific = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'America/Los_Angeles',
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
});

/** Treat the fields on a Pacific clock as UTC to get a linear, DST-free minute scale. */
export function referenceClock(instant: Date) {
  const parts = Object.fromEntries(pacific.formatToParts(instant).map(({ type, value }) => [type, value]));
  const date = `${parts.year}-${parts.month}-${parts.day}`;
  const day = Date.parse(date) / 86_400_000;
  const minute = Number(parts.hour) * 60 + Number(parts.minute);
  return { date, day, minute };
}

export function referenceDate(day: number): string {
  return new Date(day * 86_400_000).toISOString().slice(0, 10);
}

export function readTime(value: string): number {
  const [hour, minute] = value.split(':').map(Number);
  return hour * 60 + minute;
}

const days: DayKey[] = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

/** Mark each open minute, then walk forward to the first change. No interval merging. */
export function referenceStatus(
  hours: Extract<HoursSpec, { kind: 'weekly' | 'always' }>,
  now: Date,
): Pick<LiveStatus, 'kind' | 'changeAt'> {
  const { day, minute } = referenceClock(now);
  const first = day - 1;
  const open = new Uint8Array(16 * 1440); // Yesterday, today and the next 14 days.
  for (let i = 0; i < 16; i++) {
    const date = referenceDate(first + i);
    if (hours.closedDates?.includes(date)) continue;
    if (hours.season) {
      const { start, end } = hours.season;
      const md = date.slice(5);
      if (start > end ? md > end && md < start : md < start || md > end) continue;
    }
    const offset = i * 1440;
    if (hours.kind === 'always') {
      open.fill(1, offset, offset + 1440);
    } else {
      const weekday = days[new Date(date).getUTCDay()];
      const overrides = hours.specialHours?.filter((period) => period.date === date) ?? [];
      const ranges = overrides.length === 0 ? hours.weekly[weekday] ?? [] : overrides;
      for (const range of ranges) {
        const start = readTime(range.open);
        let finish = readTime(range.close);
        if (finish < start) finish += 1440;
        open.fill(1, offset + start, offset + finish);
      }
    }
  }

  const current = 1440 + minute;
  let next = current;
  while (next < open.length && open[next] === open[current]) next++;
  if (next === open.length) return { kind: open[current] ? 'always_open' : 'closed' };
  const changeAt = first * 1440 + next;
  if (!open[current]) return { kind: 'closed', changeAt };
  return { kind: next - current <= 60 ? 'closing_soon' : 'open', changeAt };
}
