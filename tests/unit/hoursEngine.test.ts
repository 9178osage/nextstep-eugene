import { describe, expect, it, vi } from 'vitest';
import {
  buildOpenBlocks,
  describeWeek,
  getLiveStatus,
  nextSeasonStart,
  pacificToday,
  toPacificWallClock,
  validateHours,
} from '@/lib/hoursEngine';
import type { HoursSpec } from '@/lib/types';

describe('Pacific wall time', () => {
  it.each([
    ['2026-03-08T09:59:59Z', '2026-03-08', 119],
    ['2026-03-08T10:00:00Z', '2026-03-08', 180],
    ['2026-11-01T08:59:59Z', '2026-11-01', 119],
    ['2026-11-01T09:00:00Z', '2026-11-01', 60],
    ['2026-01-01T07:59:59Z', '2025-12-31', 1439],
    ['2026-01-01T08:00:00Z', '2026-01-01', 0],
    ['2026-07-01T06:59:59Z', '2026-06-30', 1439],
    ['2026-07-01T07:00:00Z', '2026-07-01', 0],
  ])('reads %s in Eugene', (iso, date, minute) => {
    const now = new Date(iso);
    expect(pacificToday(now)).toBe(date);
    expect(toPacificWallClock(now)).toMatchObject({ date, minute });
  });

  it('counts wall minutes across the spring gap and both fall 1 AMs', () => {
    const hours: HoursSpec = { kind: 'weekly', weekly: { sun: [{ open: '01:00', close: '03:30' }] } };
    const status = (iso: string) => getLiveStatus(hours, new Date(iso));
    expect(status('2026-03-08T09:59:59Z').kind).toBe('open');
    expect(status('2026-03-08T10:00:00Z').kind).toBe('closing_soon');
    expect(status('2026-11-01T08:30:00Z')).toEqual(status('2026-11-01T09:30:00Z'));
  });
});

it('keeps a night shift on a day off, closes at the exact end and never fetches', () => {
  const hours: HoursSpec = {
    kind: 'weekly',
    weekly: {
      mon: [{ open: '20:00', close: '07:00' }],
      tue: [{ open: '07:00', close: '12:00' }],
    },
    closedDates: ['2026-01-06'],
  };
  const request = vi.spyOn(globalThis, 'fetch');
  try {
    const status = (iso: string) => getLiveStatus(hours, new Date(iso));
    expect(status('2026-01-06T06:00Z').label).toBe('Open now · until tomorrow 7 AM');
    expect(status('2026-01-06T13:59Z').label).toBe('Open now · until 7 AM');
    expect(status('2026-01-06T14:00Z').label).toBe('Closing soon · until 7 AM');
    expect(status('2026-01-06T15:00Z').label).toBe('Closed · opens Mon 8 PM');
    expect(request).not.toHaveBeenCalled();
  } finally {
    request.mockRestore();
  }
});

it('merges unsorted, nested and touching hours across midnight without mutating the schedule', () => {
  const hours: HoursSpec = {
    kind: 'weekly',
    weekly: {
      thu: [
        { open: '21:00', close: '22:00' },
        { open: '20:00', close: '24:00' },
      ],
      fri: [{ open: '00:00', close: '05:00' }, { open: '04:00', close: '07:00' }],
    },
  };
  const before = structuredClone(hours);
  expect(buildOpenBlocks(hours, 0, 1)).toEqual([[20 * 60, 31 * 60]]);
  expect(describeWeek(hours)[3].text).toBe('8 PM – midnight, 9 PM – 10 PM');
  expect(hours).toEqual(before);
});

it('lists seven days and makes overnight hours clear', () => {
  const rows = describeWeek({
    kind: 'weekly',
    weekly: { sun: [{ open: '18:00', close: '08:30' }] },
  });
  expect(rows.map((row) => row.label)).toEqual(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);
  expect(rows[0]).toEqual({ day: 'mon', label: 'Mon', text: 'Closed' });
  expect(rows[6].text).toBe('6 PM – 8:30 AM next day');
  expect(describeWeek({ kind: 'appointment' })[1].text).toBe('By appointment');
});

it('honors the inclusive last search day and a custom closing window', () => {
  const now = new Date('2026-01-05T20:00Z'); // Monday at noon.
  const hours: HoursSpec = {
    kind: 'weekly', weekly: { mon: [{ open: '09:00', close: '14:00' }] },
    closedDates: ['2026-01-05', '2026-01-12'],
  };
  expect(getLiveStatus(hours, now).label).toBe('Closed · opens Jan 19, 9 AM');
  expect(getLiveStatus(hours, now, { horizonDays: 13 })).toEqual({ kind: 'closed', label: 'Closed' });
  expect(getLiveStatus({ ...hours, closedDates: [] }, now, { closingSoonMinutes: 120 }).kind)
    .toBe('closing_soon');
  expect(getLiveStatus({ kind: 'always', closedDates: ['2026-01-20'] }, now).kind).toBe('always_open');
});

it('applies the season only to opening dates and finds a real leap day', () => {
  const season = { start: '11-15', end: '03-31' };
  const hours: HoursSpec = {
    kind: 'weekly', season, weekly: { tue: [{ open: '20:00', close: '06:00' }] },
  };
  expect(getLiveStatus(hours, new Date('2026-04-01T09:00Z')).label).toBe('Open now · until 6 AM');
  expect(getLiveStatus(hours, new Date('2026-04-01T13:00Z'))).toEqual({
    kind: 'closed', seasonStart: '2026-11-15', label: 'Closed for the season · opens Nov 15',
  });
});

describe('closures beyond the forecast', () => {
  const closed = { kind: 'closed', label: 'Closed' };

  it('distinguishes a long break from the last shift, including a special final day', () => {
    const now = new Date('2026-01-05T20:00Z'); // Monday at noon.
    const closedDates = ['2026-01-05', '2026-01-12', '2026-01-19'];
    const hours: HoursSpec = {
      kind: 'weekly', weekly: { mon: [{ open: '09:00', close: '11:00' }] },
      season: { start: '01-01', end: '01-26' }, closedDates,
    };
    expect(getLiveStatus(hours, now)).toEqual(closed);
    expect(getLiveStatus(hours, new Date('2026-01-12T20:00Z')).label).toBe('Closed · opens Jan 26, 9 AM');
    const endsSunday = { ...hours, season: { start: '01-01', end: '01-25' } };
    const over = { kind: 'closed', seasonStart: '2027-01-01', label: 'Closed for the season · opens Jan 1' };
    expect(getLiveStatus(endsSunday, now)).toEqual(over);
    const extra = { ...endsSunday, specialHours: [{ date: '2026-01-25', open: '22:00', close: '05:00' }] };
    expect(getLiveStatus(extra, now)).toEqual(closed);
    expect(getLiveStatus({ ...extra, closedDates: [...closedDates, '2026-01-25'] }, now)).toEqual(over);
  });

  it('keeps a winter break temporary across New Year and preserves non-seasonal behavior', () => {
    const now = new Date('2026-12-20T20:00Z');
    const closedDates = Array.from({ length: 20 }, (_, i) =>
      new Date(Date.UTC(2026, 11, 20 + i)).toISOString().slice(0, 10));
    const hours: HoursSpec = { kind: 'always', closedDates };
    expect(getLiveStatus(hours, now)).toEqual(closed);
    expect(getLiveStatus({ ...hours, season: { start: '11-15', end: '03-31' } }, now)).toEqual(closed);
    expect(getLiveStatus({ ...hours, season: { start: '11-15', end: '01-08' } }, now)).toEqual({
      kind: 'closed', seasonStart: '2027-11-15', label: 'Closed for the season · opens Nov 15',
    });
  });

  it('counts Feb 29 as a possible final opening only in a leap year', () => {
    function status(year: number) {
      const closedDates = Array.from({ length: 15 }, (_, i) => `${year}-02-${14 + i}`);
      return getLiveStatus({
        kind: 'always', closedDates, season: { start: '11-15', end: '02-29' },
      }, new Date(`${year}-02-14T20:00Z`));
    }
    expect(status(2027)).toEqual({
      kind: 'closed', seasonStart: '2027-11-15', label: 'Closed for the season · opens Nov 15',
    });
    expect(status(2028)).toEqual(closed);
  });
});

it('starts a Feb 29 window on the first day it can cover in a common year', () => {
  const season = { start: '02-29', end: '03-31' };
  const hours: HoursSpec = { kind: 'appointment', season };
  expect(getLiveStatus(hours, new Date('2026-02-28T20:00Z'))).toEqual({
    kind: 'closed', seasonStart: '2026-03-01', label: 'Closed for the season · opens Mar 1',
  });
  expect(getLiveStatus(hours, new Date('2026-03-01T20:00Z')).kind).toBe('call_ahead');
  expect(nextSeasonStart('2028-02-28', season)).toBe('2028-02-29');
  expect(nextSeasonStart('2096-02-29', { start: '02-29', end: '02-29' })).toBe('2104-02-29');
});

it('reports malformed nested values and fields on the wrong schedule type', () => {
  for (const input of [null, [], {}, 'always', { kind: 'weekly', weekly: { fri: [] } }]) {
    expect(validateHours(input)).not.toHaveLength(0);
  }
  const issues = validateHours({
    kind: 'weekly', weekly: { wed: [null], fri: '08:00' }, note: 'x'.repeat(301),
    closedDates: [null, '2026-02-29'], season: { start: '02-29', end: '04-31' },
  });
  expect(issues.map(({ path }) => path).sort()).toEqual([
    'hours.closedDates[0]', 'hours.closedDates[1]', 'hours.note', 'hours.season.end',
    'hours.weekly.fri', 'hours.weekly.wed[0]',
  ]);
  expect(validateHours({ kind: 'appointment', closedDates: [] })[0].path).toBe('hours.closedDates');
});

it('replaces regular hours with all periods on a special date, unless closed', () => {
  const date = '2026-12-31';
  const hours: HoursSpec = {
    kind: 'weekly', weekly: { thu: [{ open: '09:30', close: '20:00' }] },
    specialHours: [
      { date, open: '09:30', close: '12:00' }, { date, open: '13:00', close: '18:00' },
      { date: '2027-01-01', open: '09:00', close: '17:00' },
    ],
  };
  expect(getLiveStatus(hours, new Date('2026-12-31T20:30Z')).label).toBe('Closed · opens 1 PM');
  const evening = new Date('2027-01-01T02:00Z');
  expect(getLiveStatus(hours, evening).label).toBe('Closed · opens tomorrow 9 AM');
  expect(getLiveStatus({ ...hours, closedDates: ['2027-01-01'] }, evening).label)
    .toBe('Closed · opens Jan 7, 9:30 AM');
  const issues = validateHours({ ...hours, specialHours: [{ date: '2026-02-29', open: '24:00' }] });
  expect(issues.map((issue) => issue.path)).toEqual([
    'hours.specialHours[0].date', 'hours.specialHours[0].open', 'hours.specialHours[0].close',
  ]);
});
