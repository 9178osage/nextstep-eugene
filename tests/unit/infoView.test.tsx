import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { InfoView } from '@/components/InfoView';
import { PwaProvider } from '@/components/PwaProvider';
import { ReportModalProvider } from '@/components/ReportModalProvider';
import * as config from '@/lib/config';
import { clearInstallPrompt } from '@/lib/hooks';
import { queue } from '@/lib/offlineQueue';
import { KEYS } from '@/lib/storage';
import { place, supportDialogs } from '../helpers/publicUi';

vi.mock('@/lib/dataService', () => ({
  useResources: () => ({ resources: [place], fetchedAt: '2026-12-13T00:05:00Z' }),
}));
supportDialogs();

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, 'serviceWorker');
  clearInstallPrompt();
  localStorage.clear();
});

function showPage(withPwa = false) {
  render(<ReportModalProvider>{withPwa && <PwaProvider />}<InfoView /></ReportModalProvider>);
}

it('requires both an active worker and a confirmed offline shell for readiness', async () => {
  const worker = Object.assign(new EventTarget(), { controller: null as object | null });
  Object.defineProperty(navigator, 'serviceWorker', { value: worker, configurable: true });
  let ready = false;
  const postMessage = vi.fn((_: unknown, [port]: MessagePort[]) => {
    port.postMessage(ready);
    port.close();
  });
  showPage();
  expect(screen.getByText(/Not ready for offline yet/)).toBeVisible();
  expect(screen.getByText('Saved places').nextElementSibling).toHaveTextContent('1');
  expect(screen.getByText('Dec 12, 4:05 PM')).toBeVisible();
  worker.controller = { postMessage };
  act(() => { worker.dispatchEvent(new Event('controllerchange')); });
  await waitFor(() => expect(postMessage).toHaveBeenCalledTimes(1));
  expect(screen.getByText(/Not ready for offline yet/)).toBeVisible();
  ready = true;
  fireEvent(document, new Event('visibilitychange'));
  expect(await screen.findByText('Ready to use offline')).toBeVisible();
});

it('sends pending reports only after reconnecting and opens the suggestion flow', async () => {
  vi.spyOn(queue, 'pendingCount').mockReturnValue(1);
  const flush = vi.spyOn(queue, 'flush').mockResolvedValue({ delivered: ['one'], kept: [], dropped: [] });
  const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  showPage();
  expect(screen.getByText('Offline')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Send now' })).not.toBeInTheDocument();
  online.mockReturnValue(true);
  fireEvent(window, new Event('online'));
  fireEvent.click(screen.getByRole('button', { name: 'Send now' }));
  expect(await screen.findByRole('status')).toHaveTextContent('Reports sent.');
  expect(flush).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button', { name: 'Suggest a place' }));
  expect(screen.getByRole('dialog', { name: 'Suggest a place' })).toBeVisible();
});

it.each([
  ['supabase', 'Check your connection and try again.'],
  ['local', 'Free up space on this phone, then try again.'],
] as const)('keeps Send now available after a failed %s attempt and explains how to retry', async (mode, message) => {
  vi.spyOn(config, 'APP_MODE', 'get').mockReturnValue(mode);
  vi.spyOn(queue, 'pendingCount').mockReturnValue(1);
  vi.spyOn(queue, 'flush').mockResolvedValue({ delivered: [], kept: ['one'], dropped: [] });
  showPage();
  fireEvent.click(screen.getByRole('button', { name: 'Send now' }));
  expect(await screen.findByRole('status')).toHaveTextContent(message);
  expect(screen.getByRole('button', { name: 'Send now' })).toBeEnabled();
});

it('uses an install prompt once and hides instructions when running standalone', async () => {
  const media = Object.assign(new EventTarget(), { matches: false });
  vi.stubGlobal('matchMedia', () => media);
  showPage(true);
  expect(screen.getByText('iPhone')).toBeVisible();
  expect(screen.getByText('Android')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Send now' })).not.toBeInTheDocument();
  const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
    prompt: vi.fn(), userChoice: Promise.resolve({ outcome: 'accepted' }),
  });
  fireEvent(window, event);
  expect(event.defaultPrevented).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Install app' }));
  expect(event.prompt).toHaveBeenCalledTimes(1);
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Install app' })).not.toBeInTheDocument());
  media.matches = true;
  act(() => { media.dispatchEvent(new Event('change')); });
  expect(screen.getByText('Installed on this phone')).toBeVisible();
  expect(screen.queryByText('iPhone')).not.toBeInTheDocument();
});

it('warns about unsent reports, respects cancellation, and reloads after clearing app data', async () => {
  vi.spyOn(queue, 'pendingCount').mockReturnValue(2);
  const reload = vi.fn();
  vi.stubGlobal('location', { reload });
  localStorage.setItem(KEYS.queue, 'saved');
  localStorage.setItem('unrelated', 'keep');
  showPage();
  const clear = screen.getByRole('button', { name: 'Clear my data on this phone' });
  fireEvent.click(clear);
  expect(screen.getByRole('dialog')).toHaveTextContent('2 unsent reports');
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(localStorage.getItem(KEYS.queue)).toBe('saved');
  expect(reload).not.toHaveBeenCalled();
  fireEvent.click(clear);
  const confirm = screen.getByRole('button', { name: 'Clear data' });
  fireEvent.click(confirm);
  expect(confirm).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
  fireEvent.click(confirm);
  const escape = new Event('cancel', { cancelable: true });
  fireEvent(screen.getByRole('dialog'), escape);
  expect(escape.defaultPrevented).toBe(true);
  await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
  expect(localStorage.getItem(KEYS.queue)).toBeNull();
  expect(localStorage.getItem('unrelated')).toBe('keep');
});

it('opens the initial confirmation once even when Strict Mode replays its effect', () => {
  const show = vi.spyOn(HTMLDialogElement.prototype, 'showModal');
  render(<StrictMode>
    <ConfirmDialog open title="Clear?" body="Clear this phone." confirmLabel="Clear"
      onCancel={vi.fn()} onConfirm={vi.fn()} />
  </StrictMode>);
  expect(show).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('dialog')).toHaveAttribute('open');
});
