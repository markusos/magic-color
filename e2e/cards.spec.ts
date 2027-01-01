import { test, expect, type Page } from '@playwright/test';

/** The mechanic cards on the smallest phone: the button must be on the screen, or the game is blocked. */
test.use({ viewport: { width: 320, height: 568 } });

/** Level 181 is the first board with all three mechanics. */
async function openLevel181(page: Page, settings: object) {
  await page.goto('/');
  await page.evaluate((stored) => {
    localStorage.setItem('magic-color:v1', JSON.stringify({ version: 1, current: 181 }));
    localStorage.setItem('magic-color:settings:v1', JSON.stringify(stored));
  }, settings);
  await page.goto('/#/play');
  await page.reload();
  await expect(page.getByText('Level 181', { exact: true })).toBeVisible();
}

test('one card explains all new mechanics, and it does not come back', async ({ page }) => {
  test.slow(); // a busy machine took 23 s of the default 30 s
  await openLevel181(page, {});
  const card = page.getByRole('dialog', { name: 'New on this board' });
  await expect(card).toBeInViewport({ ratio: 1 });
  await expect(card.getByRole('listitem')).toHaveCount(3);
  const gotIt = card.getByRole('button', { name: 'Got it' });
  await expect(gotIt).toBeInViewport({ ratio: 1 });

  // On a shorter screen the list scrolls, and the button stays.
  await page.setViewportSize({ width: 568, height: 320 });
  await expect(gotIt).toBeInViewport({ ratio: 1 });
  await expect(gotIt).toBeFocused();
  const last = card.getByText(/thaw them/);
  await expect(last).not.toBeInViewport({ ratio: 1 });
  for (let i = 0; i < 12; i++) await page.keyboard.press('ArrowDown');
  await expect(last).toBeInViewport({ ratio: 1 });

  await gotIt.click();
  await expect(card).toHaveCount(0);
  await page.reload();
  await expect(page.getByLabel(/^bottle \d/i).first()).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('a player who saw the cards of an older version sees none again', async ({ page }) => {
  await openLevel181(page, { seenChapters: [1, 2, 3] });
  await page
    .getByLabel(/^bottle \d/i)
    .first()
    .click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});
