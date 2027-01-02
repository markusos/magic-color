import { test, expect } from '@playwright/test';

/** The backup in a real browser: the clipboard, a full wipe, and the layout of the narrowest phone. */
test.use({ viewport: { width: 320, height: 568 }, permissions: ['clipboard-read', 'clipboard-write'] });

test('a copied code brings the progress back after Start Over', async ({ page }) => {
  test.slow();
  await page.goto('/');
  await page.evaluate(() => {
    const stars = Object.fromEntries(Array.from({ length: 83 }, (_, i) => [i + 1, 2]));
    const best = Object.fromEntries(Array.from({ length: 83 }, (_, i) => [i + 1, 20]));
    localStorage.setItem('magic-color:v1', JSON.stringify({ version: 1, current: 84, best, stars }));
  });
  await page.reload();
  await expect(page.getByRole('button', { name: 'Continue · Level 84' })).toBeVisible();

  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('button', { name: 'Copy backup code' }).click();
  await expect(page.getByText('Backup code copied.')).toBeVisible();
  const code = await page.evaluate(() => navigator.clipboard.readText());

  page.once('dialog', (dialog) => void dialog.accept());
  await page.getByRole('button', { name: 'Start Over' }).click();
  await page.getByRole('button', { name: 'Home' }).click();
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible();

  // A key and not a tap: Home ignores a tap that comes as fast as the second one of a double tap.
  await page.getByRole('button', { name: 'Settings' }).press('Enter');
  await page.getByRole('button', { name: 'Restore from a code' }).click();
  const field = page.getByRole('textbox', { name: 'Backup code' });
  await field.fill(code);
  await expect(page.getByText('Code: level 84, 166 stars, 0 daily boards.')).toBeVisible();
  // One long word in a narrow field: nothing may scroll sideways.
  const overflow = await field.evaluate((el) =>
    [el, el.closest('section')?.parentElement].map((box) => (box ? box.scrollWidth - box.clientWidth : 1)),
  );
  expect(overflow).toEqual([0, 0]);
  await page.getByRole('button', { name: 'Restore', exact: true }).click();
  await expect(page.getByText('Progress restored.')).toBeVisible();

  await page.reload();
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Continue · Level 84' })).toBeVisible();
});
