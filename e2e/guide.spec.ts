import { test, expect, type Page } from '@playwright/test';

/** The guided first board on the smallest phone: a new player learns to pour, and the board stays still. */
test.use({ viewport: { width: 320, height: 568 } });

const tube = (page: Page, n: number) => page.getByRole('button', { name: new RegExp(`^bottle ${n},`) });

test('the marks lead a new player to level 1, and the guide does not come back', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.getByText('How to play', { exact: true })).toBeVisible();

  const text = page.getByRole('status');
  const board = page.getByRole('group', { name: 'Board' });
  // Not `x`: when a tube still moves, Playwright can scroll the page sideways before it taps.
  const place = async () => {
    const { y, width, height } = (await board.boundingBox()) ?? {};
    return { y, width, height };
  };
  const start = await place();
  expect(start.height).toBeGreaterThan(0);
  const shows = async (sentence: string) => {
    await expect(text).toContainText(sentence);
    expect(await place()).toEqual(start);
    // The text fits in its two lines, and nothing scrolls sideways.
    expect(await text.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(0);
  };

  await shows('Tap the marked tube to pick up its top color.');
  // The longest way through: another tube first, and then back to the marks.
  await tube(page, 2).click();
  await shows('You can pour into each tube with a gold ring.');
  await tube(page, 2).click();
  await tube(page, 1).click();
  await shows('Now tap the empty tube to pour.');
  await tube(page, 3).click();
  for (let pour = 2; pour <= 3; pour++) {
    await shows('Good. Tap the next marked tube.');
    await page.getByLabel(/hint: pour from here/).click();
    await shows('Tap the other marked tube. The colors match.');
    await page.getByLabel(/hint: pour into here/).click();
  }

  await expect(page.getByRole('dialog', { name: 'You got it!' })).toBeInViewport({ ratio: 1 });
  await page.getByRole('button', { name: 'Start Level 1' }).click();
  await expect(page.getByText('Level 1', { exact: true })).toBeVisible();

  await page.goto('/');
  await page.reload();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.getByText('Level 1', { exact: true })).toBeVisible();
});

test('Skip, a reload and Play open level 1', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await page.getByRole('button', { name: 'Skip' }).click();
  await expect(page.getByText('Level 1', { exact: true })).toBeVisible();
  await page.goto('/');
  await page.reload();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.getByText('Level 1', { exact: true })).toBeVisible();
});

test('a direct start at the play address opens level 1', async ({ page }) => {
  await page.goto('/#/play');
  await expect(page.getByText('Level 1', { exact: true })).toBeVisible();
});
