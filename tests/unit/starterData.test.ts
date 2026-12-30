import { statSync } from 'node:fs';
import { expect, it } from 'vitest';
import bundled from '@/data/resources.json';
import roadmap from '@/data/roadmap.json';
import { dayIndexFromDate } from '@/lib/hoursEngine';
import { validateResource, validateRoadmap } from '@/lib/validation';
import { CATEGORY_IDS, isCategoryId } from '@/lib/vocab';
import { fleschKincaidGrade, sentences, wordCount } from '../helpers/readability';

const { resources } = bundled;
const steps = roadmap.phases.flatMap((phase) => phase.steps);
const banned = /\b(?:homeless|homelessness|vagrants?|transients?|poor|bums?|indigent)\b/i;

it('ships 15 valid, distinct places with a public source, checked date and US phone format', () => {
  expect(bundled.version).toBe(1);
  expect(dayIndexFromDate(bundled.updatedAt)).not.toBeNull();
  expect(resources).toHaveLength(15);
  expect(new Set(resources.map(({ id }) => id)).size).toBe(resources.length);
  for (const resource of resources) {
    expect(validateResource(resource), resource.id).toEqual({ ok: true, value: resource });
    expect(new URL(resource.sourceUrl).protocol).toMatch(/^https?:$/);
    expect(dayIndexFromDate(resource.lastVerified)).not.toBeNull();
    if (resource.phone !== undefined) expect(resource.phone).toMatch(/^\+1[2-9]\d{2}[2-9]\d{6}$/);
  }
  const categories = resources.filter((r) => r.published).flatMap((r) => r.categories);
  expect(new Set(categories)).toEqual(new Set(CATEGORY_IDS));
});

it('treats Egan as a weather-dependent winter shelter', () => {
  const egan = resources.find((resource) => resource.id === 'egan-warming-centers');
  expect(egan?.hours).toMatchObject({
    kind: 'varies',
    season: { start: '11-15', end: '03-31' },
    note: expect.stringContaining('30°F'),
  });
});

it('has three ordered phases with four steps each, unique IDs and valid help links', () => {
  expect(validateRoadmap(roadmap)).toEqual({ ok: true, value: roadmap });
  expect(roadmap.phases.map(({ id }) => id)).toEqual(['stay-safe', 'get-papers', 'find-work']);
  for (const phase of roadmap.phases) expect(phase.steps).toHaveLength(4);
  expect(new Set(steps.map(({ id }) => id)).size).toBe(12);
  for (const step of steps) expect(isCategoryId(step.category)).toBe(true);
});

it('uses respectful language and keeps each sentence to 20 words or fewer', () => {
  expect(JSON.stringify([bundled, roadmap])).not.toMatch(banned);
  const fields = [
    ...resources.flatMap((r) => [r.name, r.description, r.eligibilityNote, r.hours.note]),
    ...roadmap.phases.flatMap((phase) => [phase.title, phase.summary]),
    ...steps.flatMap((step) => [step.title, step.description, ...(step.whatToBring ?? [])]),
  ];
  for (const field of fields) {
    if (!field) continue;
    for (const sentence of sentences(field)) {
      expect(wordCount(sentence), sentence).toBeLessThanOrEqual(20);
    }
  }
});

it('keeps both the plan and the place descriptions at grade six or below', () => {
  const plan = steps.flatMap((step) => [step.title, step.description]);
  const descriptions = resources.map((r) => r.description);
  expect(fleschKincaidGrade(plan)).toBeLessThanOrEqual(6);
  expect(fleschKincaidGrade(descriptions)).toBeLessThanOrEqual(6);
});

it('keeps the combined JSON payload within 60 KB', () => {
  const bytes = statSync('src/data/resources.json').size + statSync('src/data/roadmap.json').size;
  expect(bytes).toBeLessThanOrEqual(60 * 1024);
});
