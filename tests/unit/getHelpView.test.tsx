import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { GetHelpView } from '@/components/GetHelpView';
import { ReportModalProvider } from '@/components/ReportModalProvider';
import { useResources } from '@/lib/dataService';
import type { Resource } from '@/lib/types';
import { place, supportDialogs } from '../helpers/publicUi';

vi.mock('@/lib/dataService', () => ({ useResources: vi.fn() }));
supportDialogs();

const cafe: Resource = {
  ...place, id: 'cafe', name: 'Cafe', categories: ['food'],
  hours: { kind: 'weekly', weekly: { mon: [{ open: '09:00', close: '10:00' }] } },
};

beforeEach(() => {
  // Monday 8:59 AM Pacific.
  vi.useFakeTimers({ now: new Date('2026-01-05T16:59:00Z') });
  vi.mocked(useResources).mockReturnValue({
    resources: [cafe, place], source: 'snapshot', fetchedAt: '2026-01-05T01:05:00Z', refreshing: false,
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  history.replaceState(null, '', '/');
});

function showPage() {
  render(<ReportModalProvider><GetHelpView /></ReportModalProvider>);
}

it('applies the URL and open filters, then clears both without losing other parameters', () => {
  history.replaceState(null, '', '/?category=food&view=list');
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  showPage();
  expect(screen.getByRole('button', { name: 'Food', pressed: true })).toBeVisible();
  expect(screen.getByText('1 place shown')).toHaveAttribute('aria-live', 'polite');
  expect(screen.getByRole('article')).toHaveAccessibleName('Cafe');
  expect(screen.getByText('Saved info from Jan 4, 5:05 PM')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Open now' }));
  expect(screen.getByText('Nothing matches right now.')).toBeVisible();
  expect(screen.getByRole('link', { name: 'Call 211' })).toHaveAttribute('href', 'tel:211');
  fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
  expect(location.search).toBe('?view=list');
  expect(screen.getByText('2 places shown')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Open now', pressed: false })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Day Centers' }));
  expect(new URLSearchParams(location.search).get('category')).toBe('day_center');
  expect(screen.getByRole('article')).toHaveAccessibleName(place.name);
  fireEvent.click(screen.getByRole('button', { name: 'Report a problem' }));
  expect(screen.getByRole('dialog')).toHaveTextContent(place.name);
});

it('recalculates on the minute and when returning from a hidden tab without fetching', () => {
  const fetch = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Unexpected request'));
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
  showPage();
  expect(screen.getByText('Closed · opens 9 AM')).toBeVisible();
  act(() => { vi.advanceTimersByTime(59_999); });
  expect(screen.getByText('Closed · opens 9 AM')).toBeVisible();
  act(() => { vi.advanceTimersByTime(1); });
  expect(screen.getByText('Closing soon · until 10 AM')).toBeVisible();
  hidden.mockReturnValue(true);
  fireEvent(document, new Event('visibilitychange'));
  act(() => { vi.advanceTimersByTime(3_600_000); });
  expect(screen.getByText('Closing soon · until 10 AM')).toBeVisible();
  hidden.mockReturnValue(false);
  fireEvent(document, new Event('visibilitychange'));
  expect(screen.getByText('Closed · opens Jan 12, 9 AM')).toBeVisible();
  expect(fetch).not.toHaveBeenCalled();
});
