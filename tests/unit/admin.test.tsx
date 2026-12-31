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

async function openCloud() {
  fetch.mockResolvedValueOnce(Response.json({ mode: 'supabase' }))
    .mockResolvedValueOnce(Response.json({ resources: [getAllForAdmin()[0]] }));
  render(<AdminApp adminState="enabled" mode="supabase" />);
  await unlock();
}

function addPlace() {
  click('Add place');
  fill('Name', 'Test');
  fill('Description', 'Get lunch.');
  fireEvent.click(screen.getByLabelText('Food'));
  fill('Source URL', 'https://example.org/');
  click('Use today’s date');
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

it('locks and closes a draft when another tab clears the app', async () => {
  render(local);
  await unlock();
  addPlace();
  act(() => { window.dispatchEvent(new StorageEvent('storage', { key: null, storageArea: localStorage })); });
  expect(screen.getByRole('button', { name: 'Unlock' })).toBeVisible();
  expect(screen.queryByLabelText('Place ID')).toBeNull();
  expect(sessionStorage.getItem(KEYS.adminPasscode)).toBeNull();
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
    .mockResolvedValueOnce(Response.json({ reports: [report], total: 1 }))
    .mockResolvedValueOnce(Response.json({ report: { ...report, status: 'resolved' } }))
    .mockResolvedValueOnce(Response.json({ reports: [], total: 0 }));
  render(<AdminApp adminState="enabled" mode="supabase" />);
  await unlock();
  expect(screen.getByRole('button', { name: 'Reports' })).toBeDisabled();
  await act(async () => click('Reload list'));
  expect(screen.getByText(/Check test in Supabase/)).toBeVisible();
  addPlace();
  await act(async () => click('Save'));
  expect(screen.getByRole('article', { name: 'Test' })).toBeVisible();
  expect(fetch.mock.calls[3][1]?.method).toBe('POST');
  expect(JSON.parse(String(fetch.mock.calls[3][1]?.body))).toMatchObject({ id: 'test-2' });
  await act(async () => click('Reports'));
  expect(screen.getByRole('heading', { name: 'Test' })).toBeVisible();
  await act(async () => click('Mark done'));
  expect(fetch.mock.calls[5][1]?.method).toBe('PATCH');
  expect(fetch.mock.calls[6][0]).toBe('/api/reports?status=new');
  expect(screen.getByText('No reports here.')).toBeVisible();
  expect(localStorage.getItem(KEYS.localResources)).toBeNull();
  expect(localStorage.getItem(KEYS.localReports)).toBeNull();
});

it.each([
  ['Save', 401, 'unauthorized'],
  ['Save', 503, 'admin_disabled'],
  ['Unpublish', 401, 'unauthorized'],
  ['Unpublish', 503, 'admin_disabled'],
] as const)('locks after %s returns %i %s', async (action, status, error) => {
  await openCloud();
  if (action === 'Save') addPlace();
  fetch.mockResolvedValueOnce(Response.json({ error }, { status }));
  await act(async () => click(action));
  expect(sessionStorage.getItem(KEYS.adminPasscode)).toBeNull();
  expect(screen.queryByRole('button', { name: 'Lock' })).toBeNull();
  expect(screen.queryByLabelText('Place ID')).toBeNull();
  expect(screen.getByRole('alert')).toHaveTextContent(status === 401 ? 'Sign in again' : 'turned off');
  expect(screen.getByRole('button', { name: 'Unlock' })).toHaveProperty('disabled', status === 503);
});

it('keeps a draft through conflicts and server errors and makes the next ID usable', async () => {
  await openCloud();
  const missing = () => Response.json({ error: 'missing_config', missing: 'TEST_SETTING' }, { status: 503 });
  fetch.mockResolvedValueOnce(missing());
  await act(async () => click('Unpublish'));
  expect(screen.getByRole('alert')).toHaveTextContent('Set TEST_SETTING');
  addPlace();
  for (const id of ['test-2', 'test-3']) {
    fetch.mockResolvedValueOnce(Response.json({
      error: 'id_taken', issues: [{ path: 'id', message: 'Already used.' }],
    }, { status: 409 }));
    await act(async () => click('Save'));
    expect(screen.getByRole('alert')).toHaveTextContent('We picked a new one.');
    expect(screen.getByLabelText('Place ID')).toHaveValue(id);
    expect(screen.getByLabelText('Place ID')).toHaveAttribute('readonly');
  }
  fetch.mockResolvedValueOnce(missing())
    .mockResolvedValueOnce(Response.json({ error: 'rate_limited' }, { status: 429 }))
    .mockResolvedValueOnce(Response.json({
      error: 'invalid_body', issues: [{ path: 'description', message: 'Check this text.' }],
    }, { status: 400 }))
    .mockImplementationOnce(async (_, init) => Response.json({ resource: JSON.parse(String(init?.body)) }));
  await act(async () => click('Save'));
  expect(screen.getByRole('alert')).toHaveTextContent('Set TEST_SETTING');
  await act(async () => click('Save'));
  expect(screen.getByRole('alert')).toHaveTextContent('Too many requests');
  await act(async () => click('Save'));
  expect(screen.getByRole('alert')).toHaveTextContent('Check the fields');
  expect(screen.getByLabelText('Description')).toHaveAccessibleDescription('Check this text.');
  expect(screen.getByLabelText('Description')).toHaveFocus();
  expect(screen.getByLabelText('Description')).toHaveValue('Get lunch.');
  await act(async () => click('Save'));
  expect(JSON.parse(String(fetch.mock.calls.at(-1)?.[1]?.body))).toMatchObject({ id: 'test-3' });
  expect(screen.getByRole('article', { name: 'Test' })).toBeVisible();
});

it('warns about browser space and retries the same in-memory place when storage recovers', async () => {
  render(local);
  await unlock();
  addPlace();
  const blocked = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('Full'); });
  try {
    await act(async () => click('Save'));
    expect(screen.getByRole('alert')).toHaveTextContent('Free up space');
    expect(screen.getByLabelText('Place ID')).toHaveValue('test');
    expect(localStorage.getItem(KEYS.localResources)).toBeNull();
  } finally {
    blocked.mockRestore();
  }
  await act(async () => click('Save'));
  const saved = JSON.parse(localStorage.getItem(KEYS.localResources)!);
  expect(Object.keys(saved.upserts)).toEqual(['test']);
});

it('pages through cloud reports, resets filters and returns to the previous page after review', async () => {
  await openCloud();
  const reports = Array.from({ length: 101 }, (_, index) => ({
    id: String(index + 1), kind: 'helpful', resourceName: `Place ${index + 1}`,
    createdAt: '2026-12-01T13:00:00Z', status: 'new', resolvedAt: null,
  }));
  fetch.mockImplementation(async (url, init) => {
    if (init?.method === 'PATCH') return Response.json({ report: { ...reports.pop(), status: 'resolved' } });
    const params = new URL(String(url), 'https://example.org').searchParams;
    if (params.get('status') !== 'new') return Response.json({ total: 0, reports: [] });
    const start = Number(params.get('offset'));
    return Response.json({ reports: reports.slice(start, start + 100), total: reports.length });
  });
  await act(async () => click('Reports'));
  expect(screen.getByText('1–100 of 101 reports')).toBeVisible();
  expect(screen.queryByText('Place 101')).toBeNull();
  await act(async () => click('Next page'));
  expect(screen.getByText('Place 101')).toBeVisible();
  await act(async () => click('Done'));
  expect(fetch.mock.calls.at(-1)?.[0]).toBe('/api/reports?status=resolved');
  await act(async () => click('New'));
  await act(async () => click('Next page'));
  await act(async () => click('Dismiss'));
  expect(screen.getByText('Place 100')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Next page' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Previous page' })).toBeNull();
});

it('cleans optional hours and keeps field identity and errors in sync when rows move', async () => {
  const save = vi.fn<(resource: Resource) => Promise<void>>().mockResolvedValue(undefined);
  const valid = { open: '09:00', close: '15:30' };
  const empty = { open: '', close: '' };
  const initial: Resource = {
    ...getAllForAdmin()[0],
    hours: {
      kind: 'weekly', weekly: { mon: [empty, valid] },
      specialHours: [{ ...empty, date: '' }, { ...valid, date: '2027-01-04' }],
      closedDates: ['', '2027-01-05'],
    },
  };
  render(<ResourceForm initial={initial} existingIds={new Set()} onSave={save} onCancel={vi.fn()} />);
  const date = screen.getByLabelText('Day off 2');
  const mon = screen.getAllByLabelText('Opens')[1];
  const special = screen.getAllByLabelText('Date')[1];
  fill('Hours note', '    ');
  fill('Start', ' 11-15 ');
  fill('End', '03-31  ');
  click('Save');
  expect(save).not.toHaveBeenCalled();
  click('Remove Mon hours 1');
  expect(screen.getAllByLabelText('Opens')[0]).toBe(mon);
  expect(mon).toHaveAttribute('aria-invalid', 'false');
  expect(screen.getByLabelText('Day off 1')).toHaveAttribute('aria-invalid', 'true');
  click('Remove special hours 1');
  expect(screen.getByLabelText('Date')).toBe(special);
  expect(special).toHaveAttribute('aria-invalid', 'false');
  click('Remove day off 1');
  expect(screen.getByLabelText('Day off 1')).toBe(date);
  expect(screen.queryByRole('alert')).toBeNull();
  await act(async () => click('Save'));
  expect(save.mock.calls[0][0].hours).toEqual({
    kind: 'weekly', weekly: { mon: [valid] }, specialHours: [{ ...valid, date: '2027-01-04' }],
    closedDates: ['2027-01-05'], season: { start: '11-15', end: '03-31' },
  });
  click('Remove day off 1');
  fill('Hours type', 'always');
  fill('Start', ' ');
  fill('End', '');
  fill('Hours note', '   Call first.  ');
  await act(async () => click('Save'));
  expect(save.mock.calls[1][0].hours).toEqual({ kind: 'always', note: 'Call first.' });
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
