import fc from 'fast-check';
import type { HoursSpec, Resource, Season, TimeRange } from '@/lib/types';
import { BARRIER_TAG_IDS, CATEGORY_IDS, DAY_KEYS, REPORT_KINDS } from '@/lib/vocab';

// Generate clock strings directly, without depending on the functions under test.
export function clockText(minute: number): string {
  return [Math.floor(minute / 60), minute % 60].map((n) => String(n).padStart(2, '0')).join(':');
}

export const arbTimeRange: fc.Arbitrary<TimeRange> = fc
  .tuple(
    fc.oneof(fc.constant(0), fc.integer({ min: 0, max: 1439 })),
    fc.oneof(fc.constant(1440), fc.integer({ min: 0, max: 1440 })),
  )
  .filter(([open, close]) => open !== close)
  .map(([open, close]) => ({ open: clockText(open), close: clockText(close) }));

const arbMonthDay = fc.oneof(
  { weight: 1, arbitrary: fc.constant('02-29') },
  { weight: 10, arbitrary: fc.integer({ min: 0, max: 365 })
    .map((day) => new Date(Date.UTC(2024, 0, day + 1)).toISOString().slice(5, 10)) },
);
export const arbSeason: fc.Arbitrary<Season> = fc.record({ start: arbMonthDay, end: arbMonthDay });

const dstInstants = [
  '2026-03-08T09:59:59Z', '2026-03-08T10:00:00Z',
  '2026-11-01T08:59:59Z', '2026-11-01T09:00:00Z',
  '2026-01-01T07:59:59Z', '2026-01-01T08:00:00Z',
].map((iso) => new Date(iso));

export const arbInstant = fc.oneof(
  { weight: 1, arbitrary: fc.constantFrom(...dstInstants) },
  { weight: 5, arbitrary: fc.date({
    min: new Date('2024-01-01T00:00:00Z'),
    max: new Date('2030-12-31T23:59:59.999Z'),
    noInvalidDate: true,
  }) },
);

export const arbClosedDates = fc.uniqueArray(
  arbInstant.map((date) => date.toISOString().slice(0, 10)),
  { maxLength: 8 },
);

type Weekly = Extract<HoursSpec, { kind: 'weekly' }>;
const arbWeek = fc.dictionary(fc.constantFrom(...DAY_KEYS), fc.array(arbTimeRange, { maxLength: 3 }), {
  minKeys: 1,
}).filter((week) => Object.values(week).some((ranges) => ranges.length > 0));

const common = { note: fc.string({ maxLength: 300 }), season: arbSeason };
export const arbWeeklySpec: fc.Arbitrary<Weekly> = fc.record({
  kind: fc.constant('weekly' as const),
  weekly: arbWeek,
  specialHours: fc.array(fc.tuple(arbInstant, arbTimeRange).map(([instant, period]) => ({
    date: instant.toISOString().slice(0, 10), ...period,
  })), { maxLength: 3 }),
  ...common,
  closedDates: arbClosedDates,
}, { requiredKeys: ['kind', 'weekly'] });

export const arbAlwaysSpec = fc.record({
  kind: fc.constant('always' as const),
  ...common,
  closedDates: arbClosedDates,
}, { requiredKeys: ['kind'] });

export const arbHours: fc.Arbitrary<HoursSpec> = fc.oneof(
  arbWeeklySpec,
  arbAlwaysSpec,
  fc.record({ kind: fc.constantFrom('appointment', 'varies'), ...common }, { requiredKeys: ['kind'] }),
);

const arbId = fc.stringMatching(/^[a-z0-9]{1,12}(-[a-z0-9]{1,12}){0,4}$/);
const arbUrl = fc.tuple(fc.constantFrom('http', 'https'), arbId)
  .map(([scheme, id]) => `${scheme}://example.org/${id}`);

function nonBlank(maxLength: number) {
  return fc.oneof(
    { weight: 9, arbitrary: fc.string({ minLength: 1, maxLength }).filter((s) => s.trim() !== '') },
    { weight: 1, arbitrary: fc.constant('x'.repeat(maxLength)) },
  );
}

// Generate the writable columns only. The database supplies updatedAt after a write.
export const arbResource: fc.Arbitrary<Resource> = fc.record({
  id: arbId,
  name: nonBlank(120),
  categories: fc.shuffledSubarray([...CATEGORY_IDS], { minLength: 1 }),
  description: nonBlank(300),
  address: fc.string({ maxLength: 200 }),
  phone: fc.stringMatching(/^\+1[2-9]\d{2}[2-9]\d{6}$/),
  website: arbUrl,
  hours: arbHours,
  barriers: fc.shuffledSubarray([...BARRIER_TAG_IDS]),
  eligibilityNote: fc.string({ maxLength: 300 }),
  transit: fc.record({
    routes: fc.array(nonBlank(20), { minLength: 1, maxLength: 10 }),
    stop: fc.string({ maxLength: 120 }),
  }, { requiredKeys: ['routes'] }),
  sourceUrl: arbUrl,
  lastVerified: arbInstant.map((date) => date.toISOString().slice(0, 10)),
  published: fc.boolean(),
}, {
  requiredKeys: ['id', 'name', 'categories', 'description', 'hours', 'barriers', 'sourceUrl',
    'lastVerified', 'published'],
});

// Each mutation violates one field rule. An undefined replacement removes a required key.
const defects: [keyof Resource, unknown][] = [
  ['id', 'two--words'], ['id', 'x'.repeat(65)],
  ['name', ' \t '], ['name', 'x'.repeat(121)],
  ['categories', []], ['categories', ['food', 'food']], ['categories', ['constructor']],
  ['description', undefined], ['description', 'x'.repeat(301)],
  ['address', 'x'.repeat(201)], ['eligibilityNote', 'x'.repeat(301)],
  ['phone', '(541) 555-0100'], ['phone', '+15411550100'],
  ['website', 'ftp://example.org'], ['sourceUrl', undefined], ['sourceUrl', 'https://'],
  ['website', 'https://example.org/' + 'x'.repeat(281)],
  ['barriers', ['free', 'free']], ['barriers', ['__proto__']],
  ['hours', { kind: 'weekly', weekly: { tue: [{ open: '24:00', close: '08:00' }] } }],
  ['hours', { kind: 'always', closedDates: ['2025-02-29'] }],
  ['transit', { routes: [] }], ['transit', { routes: Array(11).fill('1') }],
  ['transit', { routes: ['x'.repeat(21)] }],
  ['transit', { routes: ['EmX'], stop: 'x'.repeat(121) }],
  ['lastVerified', '2026-04-31'], ['published', 'true'],
];

export const arbCorruptResource = fc.tuple(arbResource, fc.constantFrom(...defects))
  .map(([resource, [field, replacement]]) => {
    const input: Record<string, unknown> = { ...resource };
    if (replacement === undefined) delete input[field];
    else input[field] = replacement;
    return { input, field };
  });

function reportText(limit: number) {
  return fc.oneof(
    fc.string(),
    fc.string().map((text) => ` \t${text}\n`),
    fc.constantFrom('  ', 'x'.repeat(limit), 'x'.repeat(limit + 1)),
  );
}

// Untrusted form values include padding, missing fields and keys the queue must never copy.
export const arbReportDraft = fc.record({
  kind: fc.constantFrom(...REPORT_KINDS, ' new_place ', ' helpful ', 'unknown'),
  resourceId: fc.oneof(arbId, reportText(500)),
  note: reportText(500),
  placeName: reportText(120),
  placeCategory: fc.constantFrom(...CATEGORY_IDS, ' food ', '', 'constructor'),
  placeAddress: reportText(500),
  placeDetails: reportText(500),
  placeHours: reportText(500),
  id: fc.uuid(),
  extra: fc.string(),
}, { requiredKeys: ['kind', 'extra'] });

const arbSendOutcome = fc.constantFrom('accepted', 'rejected', 'retry');
export const arbQueueOps = fc.array(
  fc.oneof(
    fc.record({ kind: fc.constant('enqueue' as const), note: fc.string() }),
    fc.record({ kind: fc.constant('flush' as const), outcomes: fc.array(arbSendOutcome) }),
  ),
  { minLength: 1, maxLength: 80 },
);
