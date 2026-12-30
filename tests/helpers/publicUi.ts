import { afterAll, beforeAll } from 'vitest';
import type { Resource } from '@/lib/types';

export const place: Resource = {
  id: 'library',
  name: 'Test Library',
  categories: ['day_center'],
  description: 'Rest and use a computer.',
  hours: { kind: 'always' },
  barriers: [],
  sourceUrl: 'https://example.org/library',
  lastVerified: '2026-01-01',
  published: true,
};

// jsdom has HTMLDialogElement but lacks showModal() and close(). Browsers handle focus trapping.
export function supportDialogs() {
  const prototype = HTMLDialogElement.prototype;
  if (typeof prototype.showModal === 'function') return;
  beforeAll(() => {
    prototype.showModal = function () { this.open = true; };
    prototype.close = function () { this.open = false; };
  });
  afterAll(() => {
    Reflect.deleteProperty(prototype, 'showModal');
    Reflect.deleteProperty(prototype, 'close');
  });
}
