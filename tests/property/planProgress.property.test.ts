// Feature: nextstep-eugene, Property 23: Progress round-trip drops obsolete IDs
import fc from 'fast-check';
import { expect, it } from 'vitest';
import {
  defaultExpandedPhaseId, parseProgress, phaseCounts, roadmap, serializeProgress, toggleStep,
} from '@/lib/planProgress';

const ids = roadmap.phases.flatMap(({ steps }) => steps.map(({ id }) => id));
const valid = new Set(ids);
const subset = fc.shuffledSubarray(ids);
const unknown = fc.uniqueArray(fc.string().filter((id) => !valid.has(id)));

it('round-trips any completed subset and ignores old IDs', () => {
  fc.assert(fc.property(subset, unknown, (done, removed) => {
    const all = new Set([...done, ...removed]);
    const raw = serializeProgress(all);
    expect(JSON.parse(raw)).toEqual({ version: 1, done: [...all].sort() });
    expect(parseProgress(raw, valid)).toEqual(new Set(done));
  }));
});

// Feature: nextstep-eugene, Property 24: Toggling and phase counts
it('changes one step without mutating the set and only counts valid steps', () => {
  fc.assert(fc.property(subset, unknown, fc.constantFrom(...ids), (done, stale, id) => {
    const original = new Set([...done, ...stale]);
    const next = toggleStep(original, id);
    expect(original).toEqual(new Set([...done, ...stale]));
    expect(toggleStep(next, id)).toEqual(original);
    for (const key of [...ids, ...stale]) {
      expect(next.has(key)).toBe(key === id ? !original.has(key) : original.has(key));
    }
    const counts = phaseCounts(roadmap, original);
    const expected = roadmap.phases.map((phase) => ({
      phaseId: phase.id, total: phase.steps.length,
      done: done.filter((id) => phase.steps.some((step) => step.id === id)).length,
    }));
    expect(counts).toEqual(expected);
    expect(counts.reduce((sum, phase) => sum + phase.done, 0)).toBe(done.length);
  }));
});

// Feature: nextstep-eugene, Property 25: The first unfinished phase is expanded by default
it('opens the phase of the first incomplete step, or none if all steps are complete', () => {
  fc.assert(fc.property(subset, (done) => {
    const first = ids.find((id) => !done.includes(id));
    const phase = roadmap.phases.find(({ steps }) => steps.some((step) => step.id === first));
    expect(defaultExpandedPhaseId(roadmap, new Set(done))).toBe(phase?.id ?? null);
  }), { examples: [[ids], [ids.slice(0, 4)], [ids.slice(0, 8)], [[]]] });
});
