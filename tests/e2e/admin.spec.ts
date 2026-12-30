import { expect, test } from '@playwright/test';

test('local admin edits a place, takes it down, reviews a report and locks', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('Checking hours…')).toHaveCount(0);
  const place = page.getByRole('article', { name: 'Egan Warming Centers' });
  await place.getByRole('button', { name: 'Report a problem' }).click();
  await page.getByRole('button', { name: 'Hours are wrong' }).click();
  await page.getByLabel('Note (optional)').fill('Check the hours');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByText('Thanks! We got it.')).toBeVisible();

  await page.goto('/admin');
  await expect(page.locator('nav')).toHaveCount(0);
  await expect(page.getByText('Check the hours')).toHaveCount(0);
  await page.getByLabel('Passcode').fill(process.env.NSE_E2E_CODE!);
  await page.getByRole('button', { name: 'Unlock' }).click();
  await expect(page.getByText('Local demo mode: changes stay in this browser.')).toBeVisible();
  await place.getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(page.getByLabel('Place ID')).toHaveAttribute('readonly', '');
  await page.getByLabel('Name', { exact: true }).fill('Review test center');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  const changed = page.getByRole('article', { name: 'Review test center' });
  await changed.getByRole('button', { name: 'Unpublish' }).click();
  await expect(changed.getByText('Unpublished')).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'Reports', exact: true }).click();
  await expect(page.getByText('Check the hours')).toBeVisible();
  await page.getByRole('button', { name: 'Mark done' }).click();
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(page.getByText('Check the hours')).toBeVisible();
  await page.getByRole('button', { name: 'Lock', exact: true }).click();
  await expect(page.getByLabel('Passcode')).toBeVisible();
  await page.getByRole('link', { name: 'Back to app' }).click();
  await expect(page.getByRole('article')).toHaveCount(14);
  await expect(page.getByText('Review test center')).toHaveCount(0);
});
