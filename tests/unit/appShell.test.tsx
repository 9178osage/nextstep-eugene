import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { usePathname } from 'next/navigation';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AccessibilityProvider } from '@/components/AccessibilityProvider';
import { AppHeader } from '@/components/AppHeader';
import { BottomNav } from '@/components/BottomNav';
import { EmergencyBar } from '@/components/EmergencyBar';
import { PwaProvider } from '@/components/PwaProvider';
import { APP_VERSION } from '@/lib/config';
import { KEYS } from '@/lib/storage';

vi.mock('next/navigation', () => ({ usePathname: vi.fn() }));
vi.mock('next/link', () => ({ default: 'a' }));

beforeEach(() => {
  vi.mocked(usePathname).mockReturnValue('/');
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  localStorage.removeItem(KEYS.prefs);
  Reflect.deleteProperty(navigator, 'serviceWorker');
});

it.each([['/', 'Get Help'], ['/plan', 'My Plan'], ['/info', 'Info']])(
  'marks only the current tab at %s',
  (path, title) => {
    vi.mocked(usePathname).mockReturnValue(path);
    render(<BottomNav />);
    const nav = within(screen.getByRole('navigation'));
    expect(nav.getAllByRole('link').map((link) => link.getAttribute('href')))
      .toEqual(['/', '/plan', '/info']);
    expect(nav.getByRole('link', { current: 'page' })).toHaveAccessibleName(title);
  },
);

it('provides direct dial links and hides public navigation throughout the admin area', () => {
  const shell = () => <><AppHeader /><EmergencyBar /><BottomNav /></>;
  const { rerender } = render(shell());
  for (const [number, label] of [
    ['911', 'Emergency'], ['988', 'Crisis line, Suicide and Crisis Lifeline'], ['211', 'Local help'],
  ]) {
    expect(screen.getByRole('link', { name: `Call ${number} ${label}` }))
      .toHaveAttribute('href', `tel:${number}`);
  }
  vi.mocked(usePathname).mockReturnValue('/admin/edit');
  rerender(shell());
  expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
  expect(screen.getByRole('link')).toHaveAccessibleName('Back to app');
  expect(screen.getByRole('link')).toHaveAttribute('href', '/');
});

it('announces network changes but stays silent on the initial offline render', () => {
  const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  render(<AppHeader />);
  const live = screen.getByRole('banner').querySelector('[aria-live="polite"]');
  expect(live).toBeEmptyDOMElement();
  expect(screen.getByText('Offline')).toBeVisible();
  online.mockReturnValue(true);
  fireEvent(window, new Event('online'));
  expect(screen.getByText('Online')).toBeVisible();
  expect(live).toHaveTextContent("You're back online.");
  online.mockReturnValue(false);
  fireEvent(window, new Event('offline'));
  expect(live).toHaveTextContent("You're offline. Saved info still works.");
});

it('restores and combines both display settings, even if a later write fails', () => {
  localStorage.setItem(KEYS.prefs, JSON.stringify({ largeText: true, highContrast: false }));
  render(<AccessibilityProvider><AppHeader /></AccessibilityProvider>);
  const large = screen.getByRole('button', { name: 'Large text', pressed: true });
  const contrast = screen.getByRole('button', { name: 'High contrast', pressed: false });
  fireEvent.click(contrast);
  expect(document.documentElement).toHaveAttribute('data-contrast', 'high');
  expect(document.documentElement).toHaveAttribute('data-text', 'large');
  expect(JSON.parse(localStorage.getItem(KEYS.prefs)!)).toMatchObject({
    largeText: true, highContrast: true,
  });
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('Quota'); });
  fireEvent.click(contrast);
  fireEvent.click(large);
  expect(document.documentElement).not.toHaveAttribute('data-contrast');
  expect(document.documentElement).not.toHaveAttribute('data-text');
});

it('unregisters previous workers in development', async () => {
  vi.stubEnv('NODE_ENV', 'development');
  const unregister = vi.fn();
  const getRegistrations = async () => [{ unregister }, { unregister }];
  Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { getRegistrations } });
  render(<PwaProvider />);
  await waitFor(() => expect(unregister).toHaveBeenCalledTimes(2));
});

it('waits for load to register a versioned worker and sends it only same-origin static assets', async () => {
  vi.stubEnv('NODE_ENV', 'production');
  vi.spyOn(document, 'readyState', 'get').mockReturnValue('loading');
  const postMessage = vi.fn();
  const sw = { register: vi.fn(), ready: Promise.resolve({ active: { postMessage } }) };
  Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: sw });
  const url = location.origin + '/_next/static/entry.js';
  vi.stubGlobal('performance', { getEntriesByType: () => [
    { name: url }, { name: location.origin + '/api/resources' }, { name: 'https://example.org/x.js' },
  ] });
  render(<PwaProvider />);
  expect(sw.register).not.toHaveBeenCalled();
  fireEvent(window, new Event('load'));
  await waitFor(() => expect(postMessage).toHaveBeenCalledWith({ type: 'CACHE_URLS', urls: [url] }));
  expect(sw.register).toHaveBeenCalledWith('/sw.js?v=' + encodeURIComponent(APP_VERSION));
});
