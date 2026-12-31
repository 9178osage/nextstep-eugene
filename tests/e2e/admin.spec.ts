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

test('production protects the static shell and sends a fresh admin script nonce', async ({ page }) => {
  const violations: string[] = [];
  page.on('console', (msg) => {
    if (/content security policy/i.test(msg.text())) violations.push(msg.text());
  });
  const home = await page.goto('/');
  expect(home?.headers()['strict-transport-security']).toContain('max-age=31536000');
  const policy = home?.headers()['content-security-policy'];
  for (const directive of ["default-src 'self'", "connect-src 'self'", "worker-src 'self'", "script-src-attr 'none'"]) {
    expect(policy).toContain(directive);
  }
  expect(policy).not.toContain('unsafe-eval');
  const admin = await page.goto('/admin');
  const first = admin?.headers()['content-security-policy'];
  expect(first).toMatch(/script-src 'self' 'nonce-[^']+' 'sha256-/);
  const fresh = await page.reload();
  expect(fresh?.headers()['content-security-policy']).not.toBe(first);
  await page.getByLabel('Passcode').fill('a test with a smart quote ’');
  await page.getByRole('button', { name: 'Unlock' }).click();
  await expect(page.getByText("That passcode didn't work.")).toBeVisible();
  expect(await page.evaluate(() => JSON.parse(sessionStorage.getItem('nse:admin-attempts')!).failures)).toBe(1);
  await page.getByLabel('Passcode').fill(process.env.NSE_E2E_CODE!);
  await page.getByRole('button', { name: 'Unlock' }).click();
  await page.getByRole('button', { name: 'Add place' }).click();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  const invalid = page.locator('input[type="checkbox"][aria-invalid="true"]').first();
  await expect(invalid).toBeVisible();
  expect(await invalid.evaluate((input) => getComputedStyle(input, '::before').borderColor)).toBe('rgb(185, 28, 28)');
  expect(violations).toEqual([]);
});
