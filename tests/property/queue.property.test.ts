// Feature: nextstep-eugene, Property 13: Normalize report fields and whitelist stored values
import fc from 'fast-check';
import { afterEach, expect, it, vi } from 'vitest';
import { newUuid } from '@/lib/format';
import { addLocalReport, listLocalReports } from '@/lib/localStore';
import {
  classifyResponse, createQueue, parseQueue, type Sender, type SendOutcome,
} from '@/lib/offlineQueue';
import { KEYS } from '@/lib/storage';
import { normalizeReportDraft } from '@/lib/validation';
import { CATEGORY_IDS, REPORT_KINDS } from '@/lib/vocab';
import { arbQueueOps, arbReportDraft } from '../helpers/arbitraries';

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.removeItem(KEYS.localReports);
});

function testQueue(sender: Sender) {
  let raw: string | null = null;
  const read = () => raw;
  const queue = createQueue({
    read,
    write: (value) => { raw = value; return true; },
    sender,
    now: () => new Date('2026-05-30T10:11:12.345Z'),
    uuid: newUuid,
    isOnline: () => true,
  });
  return { queue, read };
}

it('trims and validates the active form and adds only an ID and timestamp to a valid draft', () => {
  fc.assert(fc.property(arbReportDraft, (input) => {
    const kind = input.kind.trim();
    const fields = kind === 'new_place'
      ? ['placeName', 'placeCategory', 'placeAddress', 'placeDetails', 'placeHours', 'note'] as const
      : ['resourceId', 'note'] as const;
    const expected: Record<string, string> = { kind };
    for (const key of fields) {
      if (input[key] !== undefined) expected[key] = input[key].trim();
    }
    const valid = REPORT_KINDS.some((id) => id === kind)
      && Object.entries(expected).every(([key, text]) => text.length <= (key === 'placeName' ? 120 : 500))
      && (kind === 'new_place'
        ? Boolean(expected.placeName) && CATEGORY_IDS.some((id) => id === expected.placeCategory)
        : Boolean(expected.resourceId));

    const result = normalizeReportDraft(input);
    const { queue, read } = testQueue(async () => 'accepted');
    const queued = queue.enqueue(input);
    expect(result.ok).toBe(valid);
    expect(queued.ok).toBe(valid);
    if (!queued.ok) {
      expect(queued.reason).toBe('invalid');
      expect(read()).toBeNull();
      return;
    }
    expect(result).toStrictEqual({ ok: true, value: expected });
    const { id, createdAt } = queued.report;
    expect(id).toMatch(/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i);
    expect(new Date(createdAt).toISOString()).toBe('2026-05-30T10:11:12.345Z');
    expect(JSON.parse(read() ?? '{}').items).toStrictEqual([{ ...expected, id, createdAt }]);
  }));
});

// Feature: nextstep-eugene, Property 14: FIFO retry, capacity and idempotent delivery
it('matches the queue and destination after every operation, including duplicate deliveries', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  await fc.assert(fc.asyncProperty(arbQueueOps, async (ops) => {
    localStorage.removeItem(KEYS.localReports);
    const pending: string[] = [];
    const accepted = new Set<string>();
    let outcomes: SendOutcome[] = [];
    const calls: string[] = [];
    const { queue, read } = testQueue(async (report) => {
      calls.push(report.id);
      const result = outcomes.shift() ?? 'accepted';
      if (result === 'accepted') {
        addLocalReport(report);
        addLocalReport(report);
      }
      return result;
    });

    for (const op of ops) {
      if (op.kind === 'enqueue') {
        const before = read();
        const result = queue.enqueue({ kind: 'helpful', resourceId: 'center', note: op.note });
        if (pending.length === 50) {
          expect(result).toEqual({ ok: false, reason: 'full' });
          expect(read()).toBe(before);
        } else {
          if (!result.ok) throw new Error('Expected a valid enqueue');
          pending.push(result.report.id);
        }
      } else {
        calls.length = 0;
        outcomes = [...op.outcomes];
        const expectedCalls: string[] = [];
        const delivered: string[] = [];
        const dropped: string[] = [];
        while (pending.length) {
          const next = op.outcomes[expectedCalls.length] ?? 'accepted';
          const id = pending[0];
          expectedCalls.push(id);
          if (next === 'retry') break;
          pending.shift();
          if (next === 'accepted') {
            accepted.add(id);
            delivered.push(id);
          } else dropped.push(id);
        }
        expect(await queue.flush()).toEqual({ delivered, dropped, kept: pending });
        expect(calls).toEqual(expectedCalls);
      }
      expect(queue.pendingCount()).toBe(pending.length);
      expect(parseQueue(read()).map(({ id }) => id)).toEqual(pending);
      expect(listLocalReports().map(({ id }) => id).sort()).toEqual([...accepted].sort());
    }
  }), {
    examples: [[[
      ...Array.from({ length: 51 }, () => ({ kind: 'enqueue' as const, note: 'ok' })),
      { kind: 'flush', outcomes: ['accepted', 'rejected', 'retry', 'accepted'] },
      { kind: 'flush', outcomes: [] },
    ]]],
  });
});

// Feature: nextstep-eugene, Property 15: Concurrent callers share one delivery
it('shares the in-flight promise and delivers each report once', async () => {
  await fc.assert(fc.asyncProperty(fc.nat(50), fc.integer({ min: 1, max: 50 }), async (size, k) => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const calls: string[] = [];
    const { queue } = testQueue(async ({ id }) => {
      calls.push(id);
      await gate;
      return 'accepted';
    });
    const ids = Array.from({ length: size }, () => {
      const result = queue.enqueue({ kind: 'helpful', resourceId: 'center' });
      if (!result.ok) throw new Error('Expected a valid enqueue');
      return result.report.id;
    });
    const first = queue.flush();
    // Start all calls together so an empty queue cannot finish before the next call.
    const other = Array.from({ length: k - 1 }, () => queue.flush());
    await Promise.resolve();
    expect(calls).toEqual(ids.slice(0, 1));
    expect(other.every((promise) => promise === first)).toBe(true);
    release();
    expect((await first).delivered).toEqual(ids);
    expect(calls).toEqual(ids);
    expect(queue.pendingCount()).toBe(0);
  }));
});

// Feature: nextstep-eugene, Property 16: HTTP response classification
it('distinguishes duplicate inserts, transient failures and permanent errors', () => {
  const code = fc.option(fc.oneof(fc.string(), fc.constantFrom('23505', '23503')));
  fc.assert(fc.property(fc.integer({ min: 100, max: 599 }), code, (status, code) => {
    let expected: SendOutcome = 'retry';
    if (Math.floor(status / 100) === 2 || (status === 409 && code === '23505')) expected = 'accepted';
    else if (Math.floor(status / 100) === 4 && ![408, 429].includes(status)) expected = 'rejected';
    expect(classifyResponse(status, code === null ? null : { code })).toBe(expected);
  }), { examples: [[409, '23505'], [409, '23503'], [408, null], [429, null], [503, '23505']] });
});
