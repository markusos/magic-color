import { test, expect, type Page } from '@playwright/test';

/** An unfinished board comes back after a real reload of the page. */
const tubes = (page: Page) =>
  page.getByLabel(/^bottle \d/).evaluateAll((all) => all.map((tube) => tube.getAttribute('aria-label')));

test('two pours are still there after a reload and Continue', async ({ page }) => {
  test.slow(); // a busy machine took 18 s of the default 30 s
  await page.goto('/');
  await page.evaluate(() =>
    localStorage.setItem('magic-color:v1', JSON.stringify({ version: 1, current: 2, hintsUsed: 1 })),
  );
  await page.reload();
  await page.getByRole('button', { name: 'Continue · Level 2' }).click();
  const opening = await tubes(page);

  for (let pour = 0; pour < 2; pour++) {
    await page.getByRole('button', { name: 'Hint' }).click();
    const from = page.getByLabel(/hint: pour from here/);
    const to = page.getByLabel(/hint: pour into here/);
    const target = ((await to.getAttribute('aria-label')) ?? '').split(',')[0];
    await from.click();
    await page.getByLabel(new RegExp(`^${target},`)).click();
  }
  const poured = await tubes(page);
  expect(poured).not.toEqual(opening);

  await page.reload();
  await expect.poll(() => tubes(page)).toEqual(poured);
  await page.goto('/');
  await page.getByRole('button', { name: 'Continue · Level 2' }).click();
  await expect.poll(() => tubes(page)).toEqual(poured);

  // Two moves: Undo works two times and leads to the opening board.
  const undo = page.getByRole('button', { name: 'Undo' });
  await undo.click();
  await expect(undo).toBeEnabled();
  await undo.click();
  await expect(undo).toBeDisabled();
  await expect.poll(() => tubes(page)).toEqual(opening);
});
