import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import AdminPage from '@/app/admin/page';
import { AdminApp } from '@/components/admin/AdminApp';
import { ResourceForm, newPlace } from '@/components/admin/ResourceForm';
import { getAllForAdmin } from '@/lib/dataService';
import { addLocalReport, listLocalReports } from '@/lib/localStore';
import { KEYS } from '@/lib/storage';
import type { Resource } from '@/lib/types';

vi.mock('next/server', () => ({ connection: vi.fn() }));

const fetch = vi.fn<typeof globalThis.fetch>();
const local = <AdminApp adminState="demo" mode="local" />;

beforeEach(() => {
  vi.stubGlobal('fetch', fetch);
  fetch.mockImplementation(async () => Response.json({ mode: 'local', reports: [] }));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  fetch.mockReset();
  sessionStorage.clear();
  localStorage.clear();
});

function fill(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

function click(name: string) {
  fireEvent.click(screen.getByRole('button', { name }));
}

async function unlock() {
  fill('Passcode', 'eugene-demo');
  await act(async () => click('Unlock'));
}

it('shows only the disabled notice when production has no passcode', async () => {
  vi.stubEnv('NODE_ENV', 'production');
  vi.stubEnv('ADMIN_PASSCODE', '');
  render(await AdminPage());
  expect(screen.getByText('Admin is turned off. Set ADMIN_PASSCODE (12+ characters) to turn it on.')).toBeVisible();
  expect(screen.queryByRole('button')).toBeNull();
  expect(fetch).not.toHaveBeenCalled();
});

it('blocks the fifth consecutive failure for 30 seconds, even after remounting', async () => {
  vi.useFakeTimers();
  fetch.mockImplementation(async () => Response.json({ error: 'unauthorized' }, { status: 401 }));
  const first = render(local);
  expect(screen.getByText('Demo mode: the passcode is eugene-demo')).toBeVisible();
  expect(screen.queryByText('Add place')).toBeNull();
  fill('Passcode', 'wrong');
  for (let i = 0; i < 5; i++) await act(async () => click('Unlock'));
  expect(screen.getByText("That passcode didn't work.")).toBeVisible();
  expect(screen.getByRole('button', { name: 'Unlock' })).toBeDisabled();
  first.unmount();
  render(local);
  act(() => { vi.advanceTimersByTime(29_999); });
  expect(screen.getByRole('button', { name: 'Unlock' })).toBeDisabled();
  act(() => { vi.advanceTimersByTime(1); });
  expect(screen.getByRole('button', { name: 'Unlock' })).toBeEnabled();
  expect(fetch).toHaveBeenCalledTimes(5);
});

it('checks stored credentials before showing any tools and removes a rejected passcode', async () => {
  sessionStorage.setItem(KEYS.adminPasscode, 'old');
  fetch.mockResolvedValueOnce(Response.json({ error: 'unauthorized' }, { status: 401 }));
  render(local);
  expect(screen.queryByText('Add place')).toBeNull();
  expect(await screen.findByText("That passcode didn't work.")).toBeVisible();
  expect(sessionStorage.getItem(KEYS.adminPasscode)).toBeNull();
});

it('shows the local banner, updates the same place by ID and removes the passcode on Lock', async () => {
  const place = getAllForAdmin()[0];
  render(local);
  await unlock();
  expect(screen.getByText('Local demo mode: changes stay in this browser.')).toBeVisible();
  expect(sessionStorage.getItem(KEYS.adminPasscode)).toBe('eugene-demo');
  const card = within(screen.getByRole('article', { name: place.name }));
  await act(async () => fireEvent.click(card.getByRole('button', { name: 'Unpublish' })));
  expect(card.getByRole('button', { name: 'Publish' })).toBeVisible();
  fireEvent.click(card.getByRole('button', { name: 'Edit' }));
  expect(screen.getByLabelText('Place ID')).toHaveAttribute('readonly');
  fill('Name', 'New name');
  await act(async () => click('Save'));
  expect(getAllForAdmin()[0]).toMatchObject({ id: place.id, name: 'New name', published: false });
  expect(fetch).toHaveBeenCalledTimes(1);
  click('Lock');
  expect(sessionStorage.getItem(KEYS.adminPasscode)).toBeNull();
  expect(screen.queryByText('New name')).toBeNull();
});

it('validates each field and keeps edits on a failed save, including midnight and dates off', async () => {
  const save = vi.fn<(resource: Resource) => Promise<void>>()
    .mockRejectedValueOnce(new Error('network')).mockResolvedValueOnce(undefined);
  render(<ResourceForm initial={newPlace()} existingIds={new Set(['test'])} onSave={save} onCancel={vi.fn()} />);
  fill('Hours type', 'weekly');
  click('Add hours for Mon');
  click('Add a day off');
  click('Save');
  expect(save).not.toHaveBeenCalled();
  for (const field of ['Name', 'Description', 'Opens', 'Closes', 'Day off 1', 'Source URL', 'Last verified']) {
    expect(screen.getByLabelText(field)).toHaveAttribute('aria-invalid', 'true');
  }
  fill('Name', 'Test');
  fill('Description', 'Get lunch.');
  fireEvent.click(screen.getByLabelText('Food'));
  fill('Phone', '(541) 555-0100');
  fill('Source URL', 'https://example.org/');
  fill('Last verified', '2026-12-01');
  fill('Opens', '00:00');
  fireEvent.click(screen.getByLabelText('Close at midnight (24:00)'));
  fill('Day off 1', '2026-12-25');
  await act(async () => click('Save'));
  expect(screen.getByText("Couldn't save. Check your connection and try again.")).toBeVisible();
  expect(screen.getByLabelText('Name')).toHaveValue('Test');
  await act(async () => click('Save'));
  expect(save).toHaveBeenCalledTimes(2);
  for (const [resource] of save.mock.calls) {
    expect(resource).toMatchObject({
      id: 'test-2', phone: '+15415550100', categories: ['food'],
      hours: { kind: 'weekly', weekly: { mon: [{ open: '00:00', close: '24:00' }] }, closedDates: ['2026-12-25'] },
    });
  }
});

it('keeps a report in New and shows the save error when the status cannot be stored', async () => {
  addLocalReport({
    id: 'pending', kind: 'new_place', createdAt: '2026-12-01T13:00:00Z',
    placeName: 'Pending review', placeCategory: 'food',
  });
  render(local);
  await unlock();
  click('Reports');
  const blocked = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('Full'); });
  try {
    await act(async () => click('Mark done'));
    expect(screen.getByRole('alert')).toHaveTextContent("Couldn't save.");
    expect(screen.queryByText('Report updated.')).toBeNull();
    expect(screen.getByText('Pending review')).toBeVisible();
    expect(listLocalReports('new')).toHaveLength(1);
  } finally {
    blocked.mockRestore();
  }
  await act(async () => click('Mark done'));
  expect(screen.getByText('Report updated.')).toBeVisible();
  expect(listLocalReports('resolved')).toHaveLength(1);
});

it('displays reports as plain text, pre-fills suggestions, and saves decisions locally', async () => {
  const message = '<a href="https://example.org/">Text only</a>';
  addLocalReport({
    id: '1', kind: 'new_place', createdAt: '2026-12-01T13:00:00Z', placeName: 'Suggested place',
    placeCategory: 'food', placeAddress: 'Test address', placeDetails: message,
  });
  render(local);
  await unlock();
  click('Reports');
  expect(screen.getByText(message)).toBeVisible();
  expect(screen.queryByRole('link')).toBeNull();
  click('Create place');
  expect(screen.getByLabelText('Name')).toHaveValue('Suggested place');
  expect(screen.getByLabelText('Address')).toHaveValue('Test address');
  expect(screen.getByLabelText('Description')).toHaveValue(message);
  expect(screen.getByLabelText('Food')).toBeChecked();
  fireEvent.click(screen.getAllByRole('button', { name: 'Cancel' })[0]);
  await act(async () => click('Mark done'));
  expect(listLocalReports('resolved')[0].resolvedAt).toBeTruthy();
  click('Done');
  await act(async () => click('Dismiss'));
  click('Dismissed');
  expect(screen.getByText('Suggested place')).toBeVisible();
  expect(listLocalReports('dismissed')).toHaveLength(1);
});

it('recovers from a failed cloud load, reserves damaged IDs, and updates the cloud inbox', async () => {
  const report = {
    id: '8d37c49e-4a1e-41f9-8b9d-f07f97d5f088', kind: 'helpful', resourceId: 'test-2',
    createdAt: '2026-12-01T13:00:00Z', status: 'new', resolvedAt: null,
  };
  fetch.mockResolvedValueOnce(Response.json({ mode: 'supabase', reports: [] }))
    .mockResolvedValueOnce(Response.json({ error: 'upstream_error' }, { status: 502 }))
    .mockResolvedValueOnce(Response.json({
      resources: [], invalid: [{ index: 0, id: 'test', issues: [{ path: 'id', message: 'Check ID.' }] }],
    }))
    .mockImplementationOnce(async (_, init) => Response.json({ resource: JSON.parse(String(init?.body)) }))
    .mockResolvedValueOnce(Response.json({ reports: [report] }))
    .mockResolvedValueOnce(Response.json({ report: { ...report, status: 'resolved' } }));
  render(<AdminApp adminState="enabled" mode="supabase" />);
  await unlock();
  expect(screen.getByRole('button', { name: 'Reports' })).toBeDisabled();
  await act(async () => click('Reload list'));
  expect(screen.getByText(/Check test in Supabase/)).toBeVisible();
  click('Add place');
  fill('Name', 'Test');
  fill('Description', 'Get lunch.');
  fireEvent.click(screen.getByLabelText('Food'));
  fill('Source URL', 'https://example.org/');
  click('Use today’s date');
  await act(async () => click('Save'));
  expect(screen.getByRole('article', { name: 'Test' })).toBeVisible();
  expect(fetch.mock.calls[3][1]?.method).toBe('POST');
  expect(JSON.parse(String(fetch.mock.calls[3][1]?.body))).toMatchObject({ id: 'test-2' });
  await act(async () => click('Reports'));
  expect(screen.getByRole('heading', { name: 'Test' })).toBeVisible();
  await act(async () => click('Mark done'));
  expect(fetch.mock.calls[5][1]?.method).toBe('PATCH');
  expect(screen.getByText('No reports here.')).toBeVisible();
  expect(localStorage.getItem(KEYS.localResources)).toBeNull();
  expect(localStorage.getItem(KEYS.localReports)).toBeNull();
});

it('edits multiple special periods on one date, only on weekly schedules', async () => {
  const save = vi.fn<(resource: Resource) => Promise<void>>().mockResolvedValue(undefined);
  const weekly = { mon: [{ open: '08:00', close: '17:00' }] };
  const first = { date: '2027-01-04', open: '10:00', close: '13:00' };
  const initial: Resource = {
    ...getAllForAdmin()[0],
    hours: { kind: 'weekly', weekly, specialHours: [first] },
  };
  render(<ResourceForm initial={initial} existingIds={new Set()} onSave={save} onCancel={vi.fn()} />);
  const period = (n: number) => within(screen.getByRole('group', { name: `Special hours ${n}` }));
  expect(period(1).getByLabelText('Date')).toHaveValue(first.date);
  fireEvent.change(period(1).getByLabelText('Closes'), { target: { value: '12:00' } });
  click('Add special hours');
  click('Save');
  expect(save).not.toHaveBeenCalled();
  for (const label of ['Date', 'Opens', 'Closes']) {
    expect(period(2).getByLabelText(label)).toHaveAttribute('aria-invalid', 'true');
    expect(period(1).getByLabelText(label)).toHaveAttribute('aria-invalid', 'false');
  }
  fireEvent.change(period(2).getByLabelText('Date'), { target: { value: first.date } });
  fireEvent.change(period(2).getByLabelText('Opens'), { target: { value: '17:00' } });
  fireEvent.click(period(2).getByLabelText('Close at midnight (24:00)'));
  fill('Hours type', 'always');
  expect(screen.queryByText('Add special hours')).toBeNull();
  await act(async () => click('Save'));
  expect(save.mock.calls[0][0].hours).not.toHaveProperty('specialHours');
  fill('Hours type', 'weekly');
  await act(async () => click('Save'));
  expect(save.mock.calls[1][0].hours).toMatchObject({
    weekly, specialHours: [
      { ...first, close: '12:00' },
      { date: first.date, open: '17:00', close: '24:00' },
    ],
  });
  click('Remove special hours 1');
  expect(period(1).getByLabelText('Close at midnight (24:00)')).toBeChecked();
  click('Remove special hours 1');
  await act(async () => click('Save'));
  expect(save.mock.calls[2][0].hours).toMatchObject({ weekly, specialHours: undefined });
});
