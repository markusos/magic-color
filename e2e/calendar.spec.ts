import { test, expect } from '@playwright/test';

/** The daily calendar on the smallest phone. */
test.use({ viewport: { width: 320, height: 568 } });

test('the calendar fits, keeps its place after a reload, and opens a past day', async ({ page }) => {
  test.slow(); // the daily board is generated live
  await page.goto('/');
  await page.getByRole('button', { name: 'Daily calendar' }).click();
  await expect(page).toHaveURL(/#\/daily$/);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Daily Challenge' })).toBeVisible();

  const previous = page.getByRole('button', { name: 'Previous month' });
  while ((await previous.getAttribute('aria-disabled')) === 'false') await previous.click();
  await expect(page.getByRole('heading', { name: 'June 2026' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'June 23' })).toBeDisabled();
  const day = page.getByRole('button', { name: 'June 26, not solved' });
  const box = await day.boundingBox();
  expect(Math.min(box?.width ?? 0, box?.height ?? 0)).toBeGreaterThanOrEqual(44);
  const overflow = await page.evaluate(
    () =>
      [document.documentElement, ...document.querySelectorAll('*')].filter(
        (el) => el.scrollWidth > el.clientWidth && getComputedStyle(el).overflowX !== 'visible',
      ).length,
  );
  expect(overflow).toBe(0);

  await day.click();
  await expect(page.getByText('Daily · Jun 26')).toBeVisible();
  await expect(page.getByLabel(/^bottle \d/i).first()).toBeVisible({ timeout: 30_000 });
});
