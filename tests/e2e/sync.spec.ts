import { expect, test } from '@playwright/test';

for (const blocked of [false, true]) {
  test(`clearing another tab resets preferences and ${blocked ? 'unsaved' : 'saved'} progress`, async ({
    page, context,
  }) => {
    if (blocked) {
      await context.addInitScript(() => { Reflect.deleteProperty(window, 'BroadcastChannel'); });
      await page.addInitScript(() => {
        const save = Storage.prototype.setItem;
        Storage.prototype.setItem = function (key, value) {
          if (key === 'nse:plan-progress') throw new DOMException('Full', 'QuotaExceededError');
          save.call(this, key, value);
        };
      });
    }
    await page.goto('/plan', { waitUntil: 'networkidle' });
    const info = await context.newPage();
    await info.goto('/info');
    await expect(info.getByText('Ready to use offline')).toBeVisible();
    await page.getByRole('checkbox').first().check();
    await expect(page.getByText('1 of 12 steps done')).toBeVisible();
    if (blocked) await expect(page.getByText(/couldn't save your progress/)).toBeVisible();
    await info.getByRole('button', { name: 'Large text' }).click();
    await expect(page.getByRole('button', { name: 'Large text' })).toHaveAttribute('aria-pressed', 'true');
    await info.getByRole('button', { name: 'Clear my data on this phone' }).click();
    await Promise.all([
      info.waitForEvent('load'),
      info.getByRole('button', { name: 'Clear data', exact: true }).click(),
    ]);
    await expect(info.getByText('Ready to use offline')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Large text' })).toHaveAttribute('aria-pressed', 'false');
    await expect(page.getByText('0 of 12 steps done')).toBeVisible();
    await expect(page.getByText(/couldn't save your progress/)).toHaveCount(0);
    await page.getByRole('checkbox').nth(1).check();
    await expect(page.getByRole('checkbox').first()).not.toBeChecked();
    if (!blocked) {
      expect(await page.evaluate(() => JSON.parse(localStorage.getItem('nse:plan-progress')!).done))
        .toEqual(['food-today']);
    }
  });
}

test('local edits and incoming reports are visible across tabs without reloading', async ({ page, context }) => {
  await page.goto('/', { waitUntil: 'networkidle' });
  const admin = await context.newPage();
  await admin.goto('/admin');
  await admin.getByLabel('Passcode').fill(process.env.NSE_E2E_CODE!);
  await admin.getByRole('button', { name: 'Unlock' }).click();
  const place = admin.getByRole('article', { name: 'Egan Warming Centers' });
  await place.getByRole('button', { name: 'Unpublish' }).click();
  await expect(page.getByRole('article')).toHaveCount(14);
  await expect(page.getByRole('article', { name: 'Egan Warming Centers' })).toHaveCount(0);
  await admin.getByRole('button', { name: 'Reports', exact: true }).click();
  await expect(admin.getByText('No reports here.')).toBeVisible();
  await page.getByRole('button', { name: 'Report a problem' }).first().click();
  await page.getByRole('button', { name: 'Hours are wrong' }).click();
  await page.getByLabel('Note (optional)').fill('Check the hours');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(admin.getByText('Check the hours')).toBeVisible();
  await page.goto('/info');
  await expect(page.getByText('Ready to use offline')).toBeVisible();
  await page.getByRole('button', { name: 'Clear my data on this phone' }).click();
  await page.getByRole('button', { name: 'Clear data', exact: true }).click();
  await expect(admin.getByLabel('Passcode')).toBeVisible();
  expect(await admin.evaluate(() => sessionStorage.getItem('nse:admin-passcode') === null)).toBe(true);
});
