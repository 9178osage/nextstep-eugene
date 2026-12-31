import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { ReportModalProvider, useReportModal } from '@/components/ReportModalProvider';
import * as config from '@/lib/config';
import { createQueue, queue } from '@/lib/offlineQueue';
import { REPORT_KIND_OPTIONS } from '@/lib/vocab';
import { place, supportDialogs } from '../helpers/publicUi';

supportDialogs();
afterEach(() => vi.restoreAllMocks());

function Triggers() {
  const { openReport } = useReportModal();
  return (
    <>
      <button onClick={(e) => openReport({ mode: 'resource', resource: place }, e.currentTarget)}>
        Report
      </button>
      <button onClick={(e) => openReport({ mode: 'new_place' }, e.currentTarget)}>Suggest</button>
    </>
  );
}

function openForm(action: 'Suggest' | 'Report', online = true) {
  // Use the production queue's normalizer and persistence behavior with an isolated sender.
  let raw: string | null = null;
  const write = vi.fn((value: string) => { raw = value; return true; });
  const sender = vi.fn(async () => 'accepted' as const);
  const reports = createQueue({
    read: () => raw, write, sender, now: () => new Date(), uuid: () => crypto.randomUUID(),
    isOnline: () => online,
  });
  vi.spyOn(queue, 'enqueue').mockImplementation(reports.enqueue);
  vi.spyOn(queue, 'flush').mockImplementation(reports.flush);
  render(<ReportModalProvider><Triggers /></ReportModalProvider>);
  const trigger = screen.getByRole('button', { name: action });
  fireEvent.click(trigger);
  return { trigger, sender, write };
}

function click(name: string) {
  fireEvent.click(screen.getByRole('button', { name }));
}

it('sends a trimmed note for the chosen place, preserves edits on Back and restores focus', async () => {
  vi.spyOn(config, 'APP_MODE', 'get').mockReturnValue('local');
  const { trigger, sender } = openForm('Report');
  const dialog = screen.getByRole('dialog', { name: 'Report a problem' });
  expect(dialog).toHaveTextContent('Reports stay in this browser. They are not sent to staff.');
  expect(dialog).toHaveAttribute('aria-modal', 'true');
  expect(dialog).toHaveTextContent(place.name);
  expect(screen.getByRole('heading')).toHaveFocus();
  for (const { label } of REPORT_KIND_OPTIONS) {
    expect(screen.getByRole('button', { name: label })).toBeVisible();
  }
  click('Hours are wrong');
  expect(dialog).toHaveTextContent("Please don't add your name or personal info.");
  const note = screen.getByRole('textbox', { name: 'Note (optional)' });
  expect(note).toHaveAttribute('maxlength', '500');
  await userEvent.type(note, '  Closed  ');
  expect(dialog).toHaveTextContent('490 characters left');
  click('Back');
  click('Hours are wrong');
  expect(screen.getByRole('textbox')).toHaveValue('  Closed  ');
  click('Send');
  expect(await screen.findByText('Thanks! We got it.')).toHaveFocus();
  expect(dialog).toHaveTextContent('Reports stay in this browser.');
  expect(sender).toHaveBeenCalledWith(expect.objectContaining({
    resourceId: place.id, kind: 'hours_wrong', note: 'Closed',
  }));
  click('Done');
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(trigger).toHaveFocus();
});

it('checks required fields and stores only place details when a new suggestion is offline', async () => {
  vi.spyOn(config, 'APP_MODE', 'get').mockReturnValue('supabase');
  const { write, sender } = openForm('Suggest', false);
  expect(screen.queryByText(/Reports stay in this browser/)).not.toBeInTheDocument();
  expect(screen.getByText('The team that updates this list can read your report.')).toBeVisible();
  const name = screen.getByRole('textbox', { name: 'Place name' });
  expect(name).toHaveAttribute('maxlength', '120');
  fireEvent.change(name, { target: { value: '  ' } });
  click('Next');
  expect(screen.getByText('Please add the place name.')).toBeVisible();
  expect(screen.getByText('Please pick one.')).toBeVisible();
  fireEvent.change(name, { target: { value: '  Cafe  ' } });
  fireEvent.change(screen.getByRole('combobox'), { target: { value: 'food' } });
  click('Next');
  const inputs = screen.getAllByRole('textbox');
  expect(inputs[0]).toHaveAccessibleName('Place address (optional)');
  expect(inputs.map((input) => input.id)).toEqual(['placeAddress', 'placeDetails', 'placeHours']);
  expect(inputs.every((input) => input.getAttribute('maxlength') === '500')).toBe(true);
  fireEvent.change(inputs[1], { target: { value: ' Soup ' } });
  click('Back');
  expect(screen.getByRole('textbox')).toHaveValue('  Cafe  ');
  expect(screen.getByRole('combobox')).toHaveValue('food');
  click('Next');
  expect(screen.getByLabelText(/What do they offer/)).toHaveValue(' Soup ');
  click('Send');
  expect(await screen.findByText("Saved on this phone. We'll send it when you're back online.")).toBeVisible();
  expect(sender).not.toHaveBeenCalled();
  const { items } = JSON.parse(write.mock.calls[0][0]);
  expect(items).toEqual([expect.objectContaining({
    kind: 'new_place', placeName: 'Cafe', placeCategory: 'food', placeDetails: 'Soup',
  })]);
  expect(items[0]).not.toHaveProperty('resourceId');
});

it('warns the user to keep the page open if the pending report only exists in memory', async () => {
  const { write } = openForm('Report', false);
  write.mockReturnValue(false);
  click('Something else');
  click('Send');
  expect(await screen.findByText(/Keep this page open/)).toBeVisible();
  expect(screen.queryByText(/Saved on this phone/)).not.toBeInTheDocument();
});

it('advances and submits with Enter in single-line fields but preserves newlines in details', async () => {
  const user = userEvent.setup();
  const { sender } = openForm('Suggest');
  const name = screen.getByRole('textbox', { name: 'Place name' });
  await user.type(name, 'Library{Enter}');
  expect(screen.getByRole('combobox')).toHaveAccessibleDescription('Please pick one.');
  await user.selectOptions(screen.getByRole('combobox'), 'day_center');
  await user.type(name, '{Enter}');
  const details = screen.getByLabelText(/What do they offer/);
  await user.type(details, 'Water{Enter}Books');
  expect(details).toHaveValue('Water\nBooks');
  expect(sender).not.toHaveBeenCalled();
  await user.type(screen.getByLabelText('Hours (optional)'), 'All day{Enter}');
  expect(await screen.findByText('Thanks! We got it.')).toHaveFocus();
  expect(sender).toHaveBeenCalledTimes(1);
  expect(sender).toHaveBeenCalledWith(expect.objectContaining({
    placeName: 'Library', placeCategory: 'day_center', placeDetails: 'Water\nBooks', placeHours: 'All day',
  }));
});

it('explains how to retry when the local inbox has no room for the queued report', async () => {
  vi.spyOn(config, 'APP_MODE', 'get').mockReturnValue('local');
  const { sender } = openForm('Report');
  sender.mockRejectedValueOnce(new Error('Full'));
  click('Something else');
  click('Send');
  expect(await screen.findByText(/Free up space on this phone/)).toBeVisible();
});

it('keeps the draft when full and returns focus on Close and native cancellation', () => {
  const { trigger } = openForm('Report');
  vi.mocked(queue.enqueue).mockReturnValue({ ok: false, reason: 'full' });
  click('Something else');
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'New hours' } });
  click('Send');
  expect(screen.getByRole('alert')).toHaveTextContent('You have many saved reports.');
  expect(screen.getByRole('textbox')).toHaveValue('New hours');
  expect(queue.flush).not.toHaveBeenCalled();
  click('Close');
  expect(trigger).toHaveFocus();
  click('Report');
  fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(trigger).toHaveFocus();
});
