// Feature: nextstep-eugene, Property 8: Filtering preserves exactly the matching published places
import fc from 'fast-check';
import { expect, it } from 'vitest';
import {
  filterResources,
  parseCategoryParam,
  sortByStatus,
  type ListItem,
} from '@/lib/resourceList';
import type { LiveStatus } from '@/lib/types';
import { CATEGORY_IDS } from '@/lib/vocab';
import { arbResource } from '../helpers/arbitraries';

const arbStatus: fc.Arbitrary<LiveStatus> = fc.record({
  kind: fc.constantFrom('open', 'always_open', 'closing_soon', 'call_ahead', 'closed'),
  label: fc.string(),
  changeAt: fc.option(fc.nat(), { nil: undefined }),
});
const arbItems = fc.array(fc.record({ resource: arbResource, status: fc.option(arbStatus) }));

it('keeps matching published items in their original order', () => {
  const arbCategory = fc.constantFrom('all' as const, ...CATEGORY_IDS);
  fc.assert(
    fc.property(arbItems, arbCategory, fc.boolean(), (items, category, openNow) => {
      const expected = items
        .filter(({ resource }) => resource.published)
        .filter(({ resource }) => category === 'all' || resource.categories.includes(category))
        .filter(({ status }) =>
          !openNow || (status !== null && !['closed', 'call_ahead'].includes(status.kind)),
        );
      expect(filterResources(items, { category, openNow })).toStrictEqual(expected);
    }),
  );
});

// Feature: nextstep-eugene, Property 9: Sorting preserves every item and respects status groups
it('orders groups, then opening times for closed places or names for other places', () => {
  const rank = { open: 0, always_open: 0, closing_soon: 1, call_ahead: 2, closed: 3 };
  const withStatus = fc.array(fc.record({ resource: arbResource, status: arbStatus }));
  fc.assert(
    fc.property(withStatus, (items) => {
      const original: ListItem[] = [...items];
      const sorted = sortByStatus(items);
      expect(items).toStrictEqual(original);
      const positions = sorted.map((item) => original.indexOf(item)).sort((a, b) => a - b);
      expect(positions).toEqual(original.map((_, i) => i));
      for (let i = 1; i < sorted.length; i++) {
        const a = sorted[i - 1];
        const b = sorted[i];
        if (!a.status || !b.status) throw new Error('Missing status after sorting');
        expect(rank[a.status.kind]).toBeLessThanOrEqual(rank[b.status.kind]);
        if (rank[a.status.kind] !== rank[b.status.kind]) continue;
        if (a.status.kind === 'closed') {
          expect(a.status.changeAt ?? Infinity).toBeLessThanOrEqual(b.status.changeAt ?? Infinity);
        } else {
          const order = a.resource.name.localeCompare(b.resource.name, 'en-US', {
            sensitivity: 'accent',
          });
          expect(order).toBeLessThanOrEqual(0);
          if (order === 0) expect(a.resource.id <= b.resource.id).toBe(true);
        }
      }
    }),
  );
});

it('breaks name ties by ID and puts places with unknown opening times last', () => {
  fc.assert(
    fc.property(arbResource, fc.nat(), (resource, opening) => {
      const items = ['beta', 'Alfa', 'alfa'].map((name, i) => ({
        resource: { ...resource, name, id: `place-${3 - i}` },
        status: null,
      }));
      expect(sortByStatus(items)).toEqual([items[2], items[1], items[0]]);
      const open: ListItem[] = items.map(({ resource }, i) => ({
        resource,
        status: { kind: i === 1 ? 'always_open' : 'open', label: 'Open' },
      }));
      expect(sortByStatus(open)).toEqual([open[2], open[1], open[0]]);
      const closed: ListItem[] = [opening, undefined, opening + 1].map((changeAt, i) => ({
        resource: items[i].resource,
        status: { kind: 'closed', label: 'Closed', changeAt },
      }));
      expect(sortByStatus(closed)).toEqual([closed[0], closed[2], closed[1]]);
    }),
  );
});

// Feature: nextstep-eugene, Property 10: The category query value must match a category ID exactly
it('handles arbitrary queries and ignores missing, empty, or unknown categories', () => {
  const value = fc.oneof(fc.constantFrom(...CATEGORY_IDS), fc.string());
  const query = fc.option(fc.oneof(
    fc.string(),
    value.map((id) => `?other=1&category=${encodeURIComponent(id)}&extra=2`),
  ));
  fc.assert(
    fc.property(query, (search) => {
      const first = new URLSearchParams(search ?? '').get('category');
      const expected = CATEGORY_IDS.find((id) => id === first) ?? 'all';
      expect(parseCategoryParam(search)).toBe(expected);
    }),
    { examples: [
      [null], [''], ['?category='], ['category=__proto__'], ['?category=constructor'],
      ['?category=FOOD'], ['?category=food+'], ['?category=%66ood&category=jobs'],
    ] },
  );
});
