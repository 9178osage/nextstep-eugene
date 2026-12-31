// Hours_Engine: works out Live_Status from a Hours_Spec on the phone, with no network.
//
// Every function here is pure. Nothing reads the network or the device time zone, so a phone set
// to any zone gets the same answers. Times are Pacific wall-clock times (America/Los_Angeles):
// - a day index counts days since 1970-01-01;
// - a minute index is `dayIndex * 1440 + minute`.
// Every day on this scale has 1440 minutes, even when daylight saving time starts or ends, so
// "9 AM to 5 PM" keeps its wall-clock meaning on those days.

import { CLOSING_SOON_MINUTES, HORIZON_DAYS, LIMITS, PACIFIC_TZ } from './config';
import type { DayKey, HoursSpec, LiveStatus, Season, TimeRange, ValidationIssue } from './types';
import { DAY_KEYS, DAY_LABELS, isDayKey } from './vocab';

/** A moment as read on a Pacific wall clock. */
export interface WallClock {
  /** Pacific date, `YYYY-MM-DD`. */
  date: string;
  /** Days since 1970-01-01. */
  dayIndex: number;
  dayKey: DayKey;
  /** Minutes since Pacific midnight, 0–1439. */
  minute: number;
}

const MINUTES_PER_DAY = 1440;
const NOON = 720;
const MS_PER_DAY = 86_400_000;

/** Weekdays by day index modulo 7. Day index 0, 1970-01-01, was a Thursday. */
const WEEKDAYS_FROM_EPOCH: readonly DayKey[] = ['thu', 'fri', 'sat', 'sun', 'mon', 'tue', 'wed'];

const MONTH_LABELS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

const HHMM_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;
const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

// Built once: creating an Intl.DateTimeFormat is much slower than formatting with one.
// The explicit time zone keeps the device time zone out of every result.
const PACIFIC_CLOCK_FORMAT = new Intl.DateTimeFormat('en-US', {
  timeZone: PACIFIC_TZ,
  hourCycle: 'h23',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

interface CalendarDate {
  year: number;
  /** 1–12. */
  month: number;
  day: number;
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

/** Day index of a Gregorian date. Like `Date`, months and days out of range roll over. */
function toDayIndex({ year, month, day }: CalendarDate): number {
  // Not Date.UTC, which reads years 0–99 as 1900–1999.
  return new Date(0).setUTCFullYear(year, month - 1, day) / MS_PER_DAY;
}

function toCalendarDate(dayIndex: number): CalendarDate {
  const date = new Date(dayIndex * MS_PER_DAY);
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate() };
}

function toDateString({ year, month, day }: CalendarDate): string {
  return `${String(year).padStart(4, '0')}-${pad2(month)}-${pad2(day)}`;
}

function assertDayIndex(dayIndex: number): void {
  if (!Number.isInteger(dayIndex)) {
    throw new RangeError(`Expected a whole-number day index, got ${dayIndex}`);
  }
}

function assertMinuteOfDay(minutes: number): void {
  if (!Number.isInteger(minutes) || minutes < 0 || minutes > MINUTES_PER_DAY) {
    throw new RangeError(`Expected whole minutes from 0 to 1440, got ${minutes}`);
  }
}

/** Day index of a `YYYY-MM-DD` date, or null if `value` isn't a real calendar date in that form. */
export function dayIndexFromDate(value: unknown): number | null {
  if (typeof value !== 'string') return null;
  const match = DATE_PATTERN.exec(value);
  if (!match) return null;
  const date: CalendarDate = {
    year: Number(match[1]),
    month: Number(match[2]),
    day: Number(match[3]),
  };
  const dayIndex = toDayIndex(date);
  // Dates such as 2026-02-30 roll over into the next month, so they don't map back.
  return toDateString(toCalendarDate(dayIndex)) === value ? dayIndex : null;
}

/** `YYYY-MM-DD` date of a day index, for dates in years 0000–9999. */
export function dateFromDayIndex(dayIndex: number): string {
  assertDayIndex(dayIndex);
  return toDateString(toCalendarDate(dayIndex));
}

/** Weekday of a day index. */
export function dayKeyFromDayIndex(dayIndex: number): DayKey {
  assertDayIndex(dayIndex);
  return WEEKDAYS_FROM_EPOCH[((dayIndex % 7) + 7) % 7];
}

/**
 * Reads `instant` on a Pacific wall clock. On daylight saving days the result follows the local
 * clock: in spring 1:59 AM is followed by 3:00 AM, and in fall the hour from 1:00 AM repeats.
 */
export function toPacificWallClock(instant: Date): WallClock {
  const parts = PACIFIC_CLOCK_FORMAT.formatToParts(instant);
  const read = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value);
  const date: CalendarDate = { year: read('year'), month: read('month'), day: read('day') };
  const dayIndex = toDayIndex(date);
  // `hourCycle: 'h23'` should write midnight as 00, but some engines write 24 on the same date.
  const hour = read('hour') % 24;
  return {
    date: toDateString(date),
    dayIndex,
    dayKey: dayKeyFromDayIndex(dayIndex),
    minute: hour * 60 + read('minute'),
  };
}

/** Pacific date of `instant` as `YYYY-MM-DD`. */
export function pacificToday(instant: Date): string {
  return toPacificWallClock(instant).date;
}

/**
 * Minutes since midnight for `HH:MM` from `00:00` to `23:59`, or 1440 for exactly `24:00`.
 * Anything else, including `7:00`, `24:01`, padded text, and non-strings, gives null.
 */
export function parseHHMM(value: unknown): number | null {
  if (value === '24:00') return MINUTES_PER_DAY;
  if (typeof value !== 'string') return null;
  const match = HHMM_PATTERN.exec(value);
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

/** `HH:MM` for 0–1440 minutes; 1440 gives `24:00`. The inverse of parseHHMM. */
export function toHHMM(minutes: number): string {
  assertMinuteOfDay(minutes);
  return `${pad2(Math.floor(minutes / 60))}:${pad2(minutes % 60)}`;
}

/**
 * 12-hour English time for 0–1440 minutes: "5 PM", "4:30 PM", "12:15 AM".
 * 0 and 1440 give "midnight", and 720 gives "noon".
 */
export function formatClock(minutes: number): string {
  assertMinuteOfDay(minutes);
  if (minutes === 0 || minutes === MINUTES_PER_DAY) return 'midnight';
  if (minutes === NOON) return 'noon';
  const hour = Math.floor(minutes / 60);
  const minute = minutes % 60;
  const period = hour < 12 ? 'AM' : 'PM';
  const hour12 = hour % 12 === 0 ? 12 : hour % 12;
  return minute === 0 ? `${hour12} ${period}` : `${hour12}:${pad2(minute)} ${period}`;
}

/** "Jan 5" for a `YYYY-MM-DD` date or a day index. Throws a RangeError for an invalid date. */
export function formatMonthDay(date: string | number): string {
  const dayIndex = typeof date === 'number' ? date : dayIndexFromDate(date);
  if (dayIndex === null) throw new RangeError(`Expected a YYYY-MM-DD date, got "${date}"`);
  assertDayIndex(dayIndex);
  const { month, day } = toCalendarDate(dayIndex);
  return `${MONTH_LABELS[month - 1]} ${day}`;
}

/**
 * The {when} in "until {when}" and "opens {when}". `target` is a minute index.
 * The text depends on how many days after `now` the target falls: 0 gives "8 AM", 1 gives
 * "tomorrow 7 AM", 2–6 give "Thu 8 AM", and 7 or more give "Jan 5, 8 AM". A time at exactly
 * 00:00 shows as "midnight" of the day before, so a place that closes at 24:00 today reads
 * "until midnight". A target day before today reads as today.
 */
export function formatWhen(target: number, now: WallClock): string {
  // Display day: the target's own day, or the day before when the target is exactly 00:00.
  // The time of day is then 1–1440, and 1440 formats as "midnight".
  const day = Math.ceil(target / MINUTES_PER_DAY) - 1;
  const clock = formatClock(target - day * MINUTES_PER_DAY);
  const daysAhead = day - now.dayIndex;
  if (daysAhead <= 0) return clock;
  if (daysAhead === 1) return `tomorrow ${clock}`;
  if (daysAhead < 7) return `${DAY_LABELS[dayKeyFromDayIndex(day)]} ${clock}`;
  return `${formatMonthDay(day)}, ${clock}`;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function checkRange(range: unknown, path: string, issues: ValidationIssue[]): void {
  if (!isObject(range)) {
    issues.push({ path, message: 'Add an opening time and a closing time.' });
    return;
  }
  const open = parseHHMM(range.open);
  const close = parseHHMM(range.close);
  if (open === null || open === MINUTES_PER_DAY) {
    issues.push({ path: `${path}.open`, message: 'Use a time from 00:00 to 23:59.' });
  }
  if (close === null) {
    issues.push({ path: `${path}.close`, message: 'Use a time from 00:00 to 24:00.' });
  } else if (close === open) {
    issues.push({ path: `${path}.close`, message: 'Pick a time different from the opening time.' });
  }
}

function checkWeek(weekly: unknown, issues: ValidationIssue[]): void {
  let hasRange = false;
  if (isObject(weekly)) {
    for (const [day, ranges] of Object.entries(weekly)) {
      const path = `hours.weekly.${day}`;
      if (!isDayKey(day)) {
        issues.push({ path, message: 'Use a day from mon to sun.' });
      } else if (!Array.isArray(ranges)) {
        issues.push({ path, message: 'Use a list of hours for this day.' });
      } else {
        for (const [index, range] of ranges.entries()) {
          hasRange = true;
          checkRange(range, `${path}[${index}]`, issues);
        }
      }
    }
  }
  if (!hasRange) {
    issues.push({ path: 'hours.weekly', message: 'Add hours for at least one day.' });
  }
}

/** Paths include the resource's "hours" field so forms can use the issues directly. */
export function validateHours(input: unknown): ValidationIssue[] {
  if (!isObject(input)) return [{ path: 'hours', message: 'Add hours for this place.' }];

  const issues: ValidationIssue[] = [];
  const { kind, weekly, season, closedDates, specialHours, note } = input;
  if (kind === 'weekly') {
    checkWeek(weekly, issues);
  } else if (kind !== 'always' && kind !== 'appointment' && kind !== 'varies') {
    issues.push({ path: 'hours.kind', message: 'Pick a type of hours.' });
  } else if (weekly !== undefined) {
    issues.push({ path: 'hours.weekly', message: 'Choose weekly hours to add times.' });
  }

  if (specialHours !== undefined) {
    if (kind !== 'weekly' || !Array.isArray(specialHours)) {
      issues.push({ path: 'hours.specialHours', message: 'Use a list of dates with weekly hours.' });
    } else {
      for (const [i, range] of specialHours.entries()) {
        const path = `hours.specialHours[${i}]`;
        if (!isObject(range) || dayIndexFromDate(range.date) === null) {
          issues.push({ path: `${path}.date`, message: 'Use a date like 2026-12-31.' });
        }
        checkRange(range, path, issues);
      }
    }
  }
  if (season !== undefined) {
    for (const key of ['start', 'end']) {
      const value = isObject(season) ? season[key] : undefined;
      // A leap year allows a recurring date of Feb 29, but never Feb 30.
      if (typeof value !== 'string' || dayIndexFromDate(`2000-${value}`) === null) {
        issues.push({ path: `hours.season.${key}`, message: 'Use a date like 11-15.' });
      }
    }
  }
  if (closedDates !== undefined) {
    if (kind !== 'weekly' && kind !== 'always') {
      issues.push({ path: 'hours.closedDates', message: 'Remove days off for this type of hours.' });
    } else if (!Array.isArray(closedDates)) {
      issues.push({ path: 'hours.closedDates', message: 'Use a list of dates.' });
    } else {
      for (const [index, value] of closedDates.entries()) {
        if (dayIndexFromDate(value) === null) {
          issues.push({ path: `hours.closedDates[${index}]`, message: 'Use a date like 2026-12-31.' });
        }
      }
    }
  }
  if (note !== undefined && (typeof note !== 'string' || note.length > LIMITS.note)) {
    issues.push({ path: 'hours.note', message: `Use up to ${LIMITS.note} characters.` });
  }
  return issues;
}

/** Both endpoints are included. A winter window can span two calendar years. */
export function isInSeason(date: string, season: Season): boolean {
  const day = date.slice(5);
  return season.start <= season.end
    ? season.start <= day && day <= season.end
    : day >= season.start || day <= season.end;
}

/** First date of the next window. In a common year, Feb 29 rolls into March if in season. */
export function nextSeasonStart(date: string, season: Season): string {
  const firstYear = Number(date.slice(0, 4));
  const [month, day] = season.start.split('-').map(Number);
  // At most eight years separate leap days across a century boundary.
  for (let year = firstYear; year <= firstYear + 8; year++) {
    const next = dateFromDayIndex(toDayIndex({ year, month, day }));
    if (next > date && isInSeason(next, season)) return next;
  }
  throw new RangeError('Expected a valid season start and date.');
}

type WeeklyLike = Extract<HoursSpec, { kind: 'weekly' | 'always' }>;
type Block = [start: number, end: number];

/** Offsets from midnight on the opening day. Overnight periods can end past minute 1440. */
function rangeMinutes(range: TimeRange): Block {
  const start = parseHHMM(range.open);
  const end = parseHHMM(range.close);
  if (start === null || end === null || start === end || start === MINUTES_PER_DAY) {
    throw new RangeError('Expected a valid opening period.');
  }
  return [start, end < start ? end + MINUTES_PER_DAY : end];
}

/** Merge touching and overlapping periods, including those that meet across midnight. */
export function buildOpenBlocks(hours: WeeklyLike, fromDay: number, toDay: number): Block[] {
  const periods: Block[] = [];
  const daysOff = new Set(hours.closedDates);
  for (let day = fromDay; day <= toDay; day++) {
    const date = dateFromDayIndex(day);
    // Only the start date controls whether the entire period applies.
    if (daysOff.has(date) || (hours.season && !isInSeason(date, hours.season))) continue;

    const midnight = day * MINUTES_PER_DAY;
    if (hours.kind === 'always') {
      periods.push([midnight, midnight + MINUTES_PER_DAY]);
    } else {
      const special = hours.specialHours?.filter((range) => range.date === date);
      const ranges = special?.length ? special : hours.weekly[dayKeyFromDayIndex(day)];
      for (const range of ranges ?? []) {
        const [open, close] = rangeMinutes(range);
        periods.push([midnight + open, midnight + close]);
      }
    }
  }

  const blocks: Block[] = [];
  for (const period of periods.sort((a, b) => a[0] - b[0])) {
    const last = blocks[blocks.length - 1];
    if (last && period[0] <= last[1]) {
      last[1] = Math.max(last[1], period[1]);
    } else {
      blocks.push(period);
    }
  }
  return blocks;
}

const CALL_AHEAD = {
  appointment: 'By appointment',
  varies: 'Hours change. Call first.',
};

function closedForSeason(date: string, season: Season): LiveStatus {
  const seasonStart = nextSeasonStart(date, season);
  return {
    kind: 'closed',
    label: `Closed for the season · opens ${formatMonthDay(seasonStart)}`,
    seasonStart,
  };
}

/** A long break can outlast the forecast without ending the current season. */
function opensLaterThisSeason(hours: WeeklyLike, clock: WallClock, lastDay: number): boolean {
  const { season } = hours;
  if (!season || !isInSeason(clock.date, season)) return false;
  const year = Number(clock.date.slice(0, 4)) + (clock.date.slice(5) > season.end ? 1 : 0);
  // In a common year a window ending Feb 29 includes dates through Feb 28.
  const end = dayIndexFromDate(`${String(year).padStart(4, '0')}-${season.end}`)
    ?? toDayIndex({ year, month: 2, day: 28 });
  if (end <= lastDay) return false;

  // Only the presence of a shift matters here. Avoid building or sorting more blocks.
  const daysOff = new Set(hours.closedDates);
  const special = hours.kind === 'weekly' ? new Set(hours.specialHours?.map((range) => range.date)) : null;
  for (let day = lastDay + 1; day <= end; day++) {
    const date = dateFromDayIndex(day);
    if (daysOff.has(date)) continue;
    if (hours.kind === 'always' || special?.has(date) || hours.weekly[dayKeyFromDayIndex(day)]?.length) {
      return true;
    }
  }
  return false;
}

/** Compute the badge and the next known change from a validated schedule. */
export function getLiveStatus(
  hours: HoursSpec,
  now: Date,
  options?: { closingSoonMinutes?: number; horizonDays?: number },
): LiveStatus {
  const clock = toPacificWallClock(now);
  if (hours.kind === 'appointment' || hours.kind === 'varies') {
    if (hours.season && !isInSeason(clock.date, hours.season)) {
      return closedForSeason(clock.date, hours.season);
    }
    return { kind: 'call_ahead', label: CALL_AHEAD[hours.kind] };
  }
  if (hours.kind === 'always' && !hours.season && !hours.closedDates?.length) {
    return { kind: 'always_open', label: 'Open 24/7' };
  }

  const t = clock.dayIndex * MINUTES_PER_DAY + clock.minute;
  const lastDay = clock.dayIndex + (options?.horizonDays ?? HORIZON_DAYS);
  const windowEnd = (lastDay + 1) * MINUTES_PER_DAY;
  // Yesterday's last shift may still be open this morning.
  for (const [start, end] of buildOpenBlocks(hours, clock.dayIndex - 1, lastDay)) {
    if (end <= t) continue;
    if (start > t) {
      return { kind: 'closed', label: `Closed · opens ${formatWhen(start, clock)}`, changeAt: start };
    }
    if (end >= windowEnd) return { kind: 'always_open', label: 'Open 24/7' };
    const soon = end - t <= (options?.closingSoonMinutes ?? CLOSING_SOON_MINUTES);
    return {
      kind: soon ? 'closing_soon' : 'open',
      label: `${soon ? 'Closing soon' : 'Open now'} · until ${formatWhen(end, clock)}`,
      changeAt: end,
    };
  }
  if (hours.season && !opensLaterThisSeason(hours, clock, lastDay)) {
    return closedForSeason(clock.date, hours.season);
  }
  return { kind: 'closed', label: 'Closed' };
}

/** Display a day's regular or special periods without changing their original order in storage. */
export function describeRanges(ranges: TimeRange[]): string {
  return ranges.map(rangeMinutes)
    .sort((a, b) => a[0] - b[0])
    .map(([open, close]) => {
      if (open === 0 && close === MINUTES_PER_DAY) return 'Open 24 hours';
      const overnight = close > MINUTES_PER_DAY;
      const end = formatClock(overnight ? close - MINUTES_PER_DAY : close);
      return `${formatClock(open)} – ${end}${overnight ? ' next day' : ''}`;
    })
    .join(', ') || 'Closed';
}

/** List the regular schedule under the day each period starts, Monday first. */
export function describeWeek(hours: HoursSpec): Array<{ day: DayKey; label: string; text: string }> {
  return DAY_KEYS.map((day) => {
    const label = DAY_LABELS[day];
    if (hours.kind !== 'weekly') {
      const text = hours.kind === 'always' ? 'Open 24 hours' : CALL_AHEAD[hours.kind];
      return { day, label, text };
    }
    return { day, label, text: describeRanges(hours.weekly[day] ?? []) };
  });
}
