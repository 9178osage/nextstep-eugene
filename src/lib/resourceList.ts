import type { CategoryId, LiveStatus, LiveStatusKind, Resource } from './types';
import { isCategoryId } from './vocab';

export interface ListItem {
  resource: Resource;
  /** Null during prerendering and hydration, before the device clock is available. */
  status: LiveStatus | null;
}

export const STATUS_RANK: Record<LiveStatusKind, number> = {
  open: 0,
  always_open: 0,
  closing_soon: 1,
  call_ahead: 2,
  closed: 3,
};

export function parseCategoryParam(search: string | null): CategoryId | 'all' {
  const category = new URLSearchParams(search ?? '').get('category');
  return isCategoryId(category) ? category : 'all';
}

/** Only published places can match, even with both filters off. */
export function filterResources(
  items: ListItem[],
  filter: { category: CategoryId | 'all'; openNow: boolean },
): ListItem[] {
  return items.filter(({ resource, status }) => {
    if (!resource.published) return false;
    if (filter.category !== 'all' && !resource.categories.includes(filter.category)) return false;
    if (!filter.openNow) return true;
    const kind = status?.kind;
    return kind === 'open' || kind === 'always_open' || kind === 'closing_soon';
  });
}

const collator = new Intl.Collator('en-US', { sensitivity: 'accent' });

/** Sort a copy. Before the clock starts all places have the same rank, so names decide. */
export function sortByStatus(items: ListItem[]): ListItem[] {
  return [...items].sort((a, b) => {
    const rankA = a.status ? STATUS_RANK[a.status.kind] : Infinity;
    const rankB = b.status ? STATUS_RANK[b.status.kind] : Infinity;
    if (rankA !== rankB) return rankA - rankB;

    if (a.status?.kind === 'closed' && b.status?.kind === 'closed') {
      const nextA = a.status.changeAt ?? Infinity;
      const nextB = b.status.changeAt ?? Infinity;
      if (nextA !== nextB) return nextA - nextB;
    }

    const byName = collator.compare(a.resource.name, b.resource.name);
    return byName || collator.compare(a.resource.id, b.resource.id);
  });
}
