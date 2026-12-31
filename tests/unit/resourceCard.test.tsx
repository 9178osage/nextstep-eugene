import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { ResourceCard } from '@/components/ResourceCard';
import type { LiveStatus, Resource } from '@/lib/types';
import { place } from '../helpers/publicUi';

const statuses: LiveStatus[] = [
  { kind: 'open', label: 'Open now · until 5 PM' },
  { kind: 'closing_soon', label: 'Closing soon · until noon' },
  { kind: 'closed', label: 'Closed · opens tomorrow 7 AM' },
  { kind: 'always_open', label: 'Open 24/7' },
  { kind: 'call_ahead', label: 'By appointment' },
];

it.each(statuses)('shows the $kind label with an icon', (status) => {
  render(<ResourceCard resource={place} today={null} online status={status} onReport={vi.fn()} />);
  expect(screen.getByText(status.label).querySelector('svg')).toBeInTheDocument();
});

it('shows the initial hours check without inventing contact details or warnings', () => {
  render(<ResourceCard resource={place} today="2026-04-01" online status={null} onReport={vi.fn()} />);
  expect(screen.getByRole('article', { name: place.name })).toHaveTextContent(place.description);
  expect(screen.getByText('Checking hours…')).toBeVisible();
  expect(screen.getByText('Info checked Jan 1, 2026')).toBeVisible();
  expect(screen.queryByText(/may be old/)).not.toBeInTheDocument();
  expect(screen.queryByRole('link')).not.toBeInTheDocument();
  expect(screen.queryByRole('list')).not.toBeInTheDocument();
});

it('links to the website even without a phone or address and flags it offline', () => {
  const resource = { ...place, website: 'https://example.org/services' };
  const card = (online: boolean) =>
    <ResourceCard resource={resource} today={null} online={online} status={null} onReport={vi.fn()} />;
  const { rerender } = render(card(true));
  const link = screen.getByRole('link', { name: 'Website for Test Library' });
  expect(link).toHaveAttribute('href', resource.website);
  expect(link).toHaveAttribute('target', '_blank');
  expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  expect(screen.queryByText('Needs internet')).not.toBeInTheDocument();
  rerender(card(false));
  expect(link).toHaveAccessibleName('Website for Test Library. Needs internet');
  expect(screen.getByText('Needs internet')).toBeVisible();
});

it('shows access details, warns offline, and passes the report trigger back for focus', () => {
  const resource: Resource = {
    ...place,
    address: '1 A & B St, Eugene, OR',
    phone: '+15415550100',
    hours: { kind: 'weekly', weekly: { mon: [{ open: '09:00', close: '17:00' }] }, note: 'Call first.' },
    barriers: ['free', 'id_required'],
    eligibilityNote: 'Ask at the desk.',
    transit: { routes: ['EmX', '40'], stop: 'Eugene Station' },
  };
  const onReport = vi.fn();
  render(<ResourceCard resource={resource} today="2026-04-02" online={false}
    status={statuses[0]} onReport={onReport} />);
  for (const text of ['Free', 'Bring your ID', 'Ask at the desk.', 'Call first.',
    'LTD EmX, 40 · Eugene Station', 'This info may be old. Call first if you can.']) {
    expect(screen.getByText(text)).toBeVisible();
  }
  expect(screen.getByRole('link', { name: /Call Test Library/ })).toHaveAttribute('href', 'tel:+15415550100');
  const directions = screen.getByRole<HTMLAnchorElement>('link', { name: /Bus directions.*Needs internet/ });
  expect(new URL(directions.href).searchParams.get('destination')).toBe(resource.address);
  expect(directions).toHaveAttribute('target', '_blank');
  expect(directions).toHaveAttribute('rel', 'noopener noreferrer');
  fireEvent.click(screen.getByText('See hours'));
  expect(screen.getAllByRole('term').map((day) => day.textContent))
    .toEqual(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);
  expect(screen.getByText('9 AM – 5 PM')).toBeVisible();
  const button = screen.getByRole('button', { name: 'Report a problem' });
  fireEvent.click(button);
  expect(onReport).toHaveBeenCalledWith(resource, button);
});
