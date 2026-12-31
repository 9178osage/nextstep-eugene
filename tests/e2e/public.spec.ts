import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const routes = ['/', '/plan', '/info'];

for (const [width, height] of [[360, 640], [390, 844], [430, 932], [1280, 800]]) {
  test(`public page layout and touch targets at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    for (const path of routes) {
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await expect(page.locator('nav [aria-current="page"]')).toHaveAttribute('href', path);
      const main = await page.locator('main').boundingBox();
      expect(main?.width).toBe(Math.min(520, width));
      expect(main?.x).toBe((width - main!.width) / 2);

      for (const large of [false, true]) {
        await page.evaluate((large) => {
          document.documentElement.dataset.text = large ? 'large' : '';
          document.documentElement.dataset.contrast = large ? 'high' : '';
        }, large);
        const issues = await page.evaluate(() => {
          const problems: string[] = [];
          if (document.documentElement.scrollWidth > innerWidth) problems.push('Horizontal scroll');
          const nodes = document.querySelectorAll<HTMLElement>('button, a, summary, input, select, textarea');
          for (const node of nodes) {
            const box = node.getBoundingClientRect();
            if (!box.height || !box.width) continue;
            if (box.height < 48 || box.width < 48 || box.right > innerWidth + .5 || box.left < -.5) {
              problems.push(node.outerHTML.slice(0, 160));
            }
          }
          return problems;
        });
        expect(issues, `${path}, large text = ${large}`).toEqual([]);
      }
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      const bar = await page.locator('.emergency').boundingBox();
      expect(bar?.y).toBe(0);
      const header = await page.locator('header').boundingBox();
      expect(header!.y + header!.height).toBeLessThanOrEqual(0);
      const nav = await page.locator('nav').boundingBox();
      expect(nav?.height).toBe(64);
      expect(nav!.y + nav!.height).toBe(height);
      const last = await page.locator('main button:visible, main a:visible').last().boundingBox();
      expect(last!.y + last!.height).toBeLessThanOrEqual(nav!.y);
    }
  });
}

test('the alphabetical preview is readable and the first live sort keeps the list in place', async ({ page }) => {
  await page.setViewportSize({ width: 412, height: 823 });
  await page.clock.setFixedTime(new Date('2026-12-30T23:00:00Z'));
  let release!: () => void;
  const scripts = new Promise<void>((resolve) => { release = resolve; });
  await page.route('**/_next/static/**/*.js*', async (route) => {
    await scripts;
    await route.continue();
  });
  await page.addInitScript(() => {
    const observer = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        const shift = entry as PerformanceEntry & { hadRecentInput: boolean; value: number };
        if (!shift.hadRecentInput && shift.value > 0.1) document.body.dataset.largeShift = 'yes';
      }
    });
    observer.observe({ type: 'layout-shift', buffered: true });
  });
  await page.goto('/', { waitUntil: 'commit' });
  const first = page.getByRole('article').first();
  let top: number | undefined;
  try {
    await expect(page.getByRole('article')).toHaveCount(15);
    await expect(first).toContainText('Checking hours…');
    top = (await first.boundingBox())?.y;
  } finally {
    release();
  }
  await expect(first).toContainText('Open now');
  const symbolSizes = await page.locator('article svg use').evaluateAll((icons) =>
    icons.map((icon) => (icon as SVGUseElement).getBBox().width));
  expect(symbolSizes.length).toBeGreaterThan(100);
  expect(Math.min(...symbolSizes)).toBeGreaterThan(0);
  await page.waitForLoadState('networkidle');
  expect((await first.boundingBox())?.y).toBe(top);
  await expect(page.locator('body')).not.toHaveAttribute('data-large-shift', 'yes');
});

test('focus, pre-paint preferences and accessibility in both contrast modes', async ({ page, browserName }) => {
  await page.goto('/');
  // Default macOS WebKit navigation includes links with Option-Tab.
  const macWebKit = browserName === 'webkit' && process.platform === 'darwin';
  await page.keyboard.press(macWebKit ? 'Alt+Tab' : 'Tab');
  await expect(page.getByRole('link', { name: 'Skip to main content' })).toBeFocused();
  await expect(page.locator(':focus-visible')).toHaveCSS('outline-width', '3px');
  for (const large of [false, true]) {
    await page.evaluate((on) => localStorage.setItem('nse:prefs',
      JSON.stringify({ largeText: on, highContrast: on })), large);
    for (const path of routes) {
      await page.goto(path, { waitUntil: 'domcontentloaded' });
      const prefs = await page.evaluate(() => {
        const root = document.documentElement;
        return [root.dataset.text === 'large', root.dataset.contrast === 'high'];
      });
      expect(prefs).toEqual([large, large]);
      await expect(page.locator('html')).toHaveCSS('font-size', large ? '21px' : '18px');
      const { violations } = await new AxeBuilder({ page }).analyze();
      const serious = violations.filter((v) => ['critical', 'serious'].includes(v.impact ?? ''));
      expect(serious.map((v) => [v.id, v.nodes.slice(0, 2).map((node) => node.html)])).toEqual([]);
    }
  }
});

test('changing settings and progress stays local, and step links filter places', async ({ page, baseURL }) => {
  const urls: string[] = [];
  page.on('request', (request) => urls.push(request.url()));
  await page.goto('/plan', { waitUntil: 'networkidle' });
  expect(urls.every((url) => new URL(url).origin === baseURL)).toBeTruthy();
  urls.length = 0;
  await page.getByRole('button', { name: 'Large text' }).click();
  await page.getByRole('button', { name: 'High contrast' }).click();
  await page.getByRole('checkbox').first().check();
  await expect(page.getByText('1 of 12 steps done')).toBeVisible();
  expect(urls).toEqual([]);
  await page.getByRole('link', { name: 'Find help for this step' }).nth(1).click();
  await expect(page.getByRole('button', { name: 'Food', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Shelter', exact: true }).click();
  await expect(page).toHaveURL(/category=shelter/);
  await page.getByRole('button', { name: 'Open now' }).click();
  await expect(page.getByText('Nothing matches right now.')).toBeVisible();
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await expect(page.getByRole('article')).toHaveCount(15);
});

test('Get Help clears the category on the same page and Back restores it', async ({ page }) => {
  await page.goto('/plan');
  await page.getByRole('link', { name: 'Find help for this step' }).nth(1).click();
  const food = page.getByRole('button', { name: 'Food', exact: true });
  const all = page.getByRole('button', { name: 'All', exact: true });
  await expect(food).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('article')).toHaveCount(5);
  await page.getByRole('link', { name: 'Get Help' }).click();
  await expect(page).toHaveURL('/');
  await expect(all).toHaveAttribute('aria-pressed', 'true');
  await expect(food).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByRole('article')).toHaveCount(15);
  await page.goBack();
  await expect(page).toHaveURL('/?category=food');
  await expect(food).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('article')).toHaveCount(5);
  await page.goForward();
  await expect(page).toHaveURL('/');
  await expect(all).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('article')).toHaveCount(15);
});

test('a suggestion can be completed from the keyboard', async ({ page }) => {
  await page.goto('/info');
  await page.getByRole('button', { name: 'Suggest a place' }).click();
  const dialog = page.getByRole('dialog');
  const name = dialog.getByLabel('Place name');
  await name.fill('Reading room');
  await name.press('Enter');
  await expect(dialog.getByText('Please pick one.')).toBeVisible();
  await dialog.getByRole('combobox').selectOption('day_center');
  await name.press('Enter');
  const details = dialog.getByLabel(/What do they offer/);
  await details.fill('Books');
  await details.press('Enter');
  await expect(details).toHaveValue('Books\n');
  await dialog.getByLabel('Hours (optional)').press('Enter');
  await expect(dialog.getByText('Thanks! We got it.')).toBeVisible();
});

test('offline reload, navigation, saved progress and a local report survive reconnect', async ({ page, context }) => {
  await page.goto('/');
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBeTruthy();
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByText(/Saved info from/)).toBeVisible();
  await page.getByRole('link', { name: 'My Plan' }).click();
  await expect(page.getByRole('heading', { name: 'Your rebuild plan' })).toBeVisible();
  await page.getByRole('checkbox').first().check();
  await page.reload();
  await expect(page.getByText('1 of 12 steps done')).toBeVisible();
  await page.getByRole('link', { name: 'Info', exact: true }).click();
  await expect(page.getByText('Ready to use offline')).toBeVisible();
  await page.getByRole('link', { name: 'Get Help' }).click();
  const report = page.getByRole('button', { name: 'Report a problem' }).first();
  await expect(page.getByText(/Saved info from/)).toBeVisible();
  await expect(page.getByRole('link', { name: /Website for Egan Warming Centers.*Needs internet/ }))
    .toHaveAttribute('href', 'https://eganwarmingcenters.org/');
  await report.click();
  await expect(page.getByRole('dialog').getByRole('heading')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(report).toBeFocused();
  await report.click();
  await page.getByRole('button', { name: 'This place helped me' }).click();
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByText('Thanks! We got it.')).toBeVisible();
  await context.setOffline(false);
  await expect.poll(() => page.evaluate(() =>
    JSON.parse(localStorage.getItem('nse:local-reports') ?? '{}').reports?.length)).toBe(1);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('nse:report-queue')!).items)).toEqual([]);
});

test('offline readiness follows missing files and restores a partial shell after reconnect', async ({ page, context }) => {
  await page.goto('/info');
  const ready = page.getByText('Ready to use offline');
  await expect(ready).toBeVisible();
  await context.setOffline(true);
  await expect(page.getByRole('banner').getByText('Offline', { exact: true })).toBeVisible();
  const removed = await page.evaluate(async () => {
    const version = new URL(navigator.serviceWorker.controller!.scriptURL).searchParams.get('v');
    const pages = await caches.open('nse-pages-' + version);
    const assets = await caches.open('nse-static-' + version);
    const response = await pages.match('/plan', { ignoreVary: true });
    const html = new DOMParser().parseFromString(await response!.text(), 'text/html');
    const chunk = html.querySelector<HTMLScriptElement>('script[src^="/_next/static/"]')!;
    const deleted = await assets.delete(chunk.src, { ignoreVary: true });
    document.dispatchEvent(new Event('visibilitychange'));
    return { deleted, chunk: chunk.src };
  });
  expect(removed.deleted).toBe(true);
  await expect(page.getByText(/Not ready for offline yet/)).toBeVisible();
  await page.evaluate(async () => {
    const version = new URL(navigator.serviceWorker.controller!.scriptURL).searchParams.get('v');
    const pages = await caches.open('nse-pages-' + version);
    await pages.delete('/plan', { ignoreVary: true });
  });
  await context.setOffline(false);
  await expect(ready).toBeVisible();
  expect(await page.evaluate(async (chunk) => Boolean(await caches.match(chunk, { ignoreVary: true })),
    removed.chunk)).toBe(true);
  await context.setOffline(true);
  await page.goto('/plan');
  await page.getByRole('checkbox').first().check();
  await expect(page.getByText('1 of 12 steps done')).toBeVisible();
});

test('clear my data removes only app records, then restores the public shell online', async ({ page, context }) => {
  await page.goto('/info');
  await expect(page.getByText('Ready to use offline')).toBeVisible();
  await page.evaluate(async () => {
    localStorage.setItem('other', 'untouched');
    localStorage.setItem('nse:plan-progress', JSON.stringify({ version: 1, done: ['safe-sleep'] }));
    sessionStorage.setItem('nse:admin-attempts', '{}');
    await caches.open('other-cache');
  });
  await page.getByRole('button', { name: 'Large text' }).click();
  await page.getByRole('button', { name: 'Clear my data on this phone' }).click();
  await Promise.all([
    page.waitForEvent('load'),
    page.getByRole('button', { name: 'Clear data', exact: true }).click(),
  ]);
  await expect(page.getByText('Ready to use offline')).toBeVisible();
  expect(await page.evaluate(async () => ({
    other: localStorage.getItem('other'),
    cache: await caches.has('other-cache'),
    app: [...Object.keys(localStorage), ...Object.keys(sessionStorage)].filter((k) => k.startsWith('nse:')),
  }))).toEqual({ other: 'untouched', cache: true, app: [] });
  await context.setOffline(true);
  await page.goto('/plan');
  await expect(page.getByText('0 of 12 steps done')).toBeVisible();
});
