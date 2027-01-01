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

test('the card for one mechanic keeps its button on a short screen with large text', async ({ page }) => {
  await page.setViewportSize({ width: 568, height: 320 });
  await openLevel181(page, { seenChapters: [1, 2] });
  await page.addStyleTag({ content: 'html { font-size: 150% }' });
  const card = page.getByRole('dialog', { name: 'Deep Freeze' });
  await expect(card).toBeInViewport({ ratio: 1 });
  await expect(card.getByRole('button', { name: 'Got it' })).toBeInViewport({ ratio: 1 });
  const text = card.getByText(/thaw them/);
  await text.hover();
  await page.mouse.wheel(0, 2000);
  await expect
    .poll(() =>
      text.evaluate((el) => {
        const button = el.parentElement?.querySelector('button');
        return button ? button.getBoundingClientRect().top - el.getBoundingClientRect().bottom : -1;
      }),
    )
    .toBeGreaterThanOrEqual(0);
});

test('a player who saw the cards of an older version sees none again', async ({ page }) => {
  await openLevel181(page, { seenChapters: [1, 2, 3] });
  await page
    .getByLabel(/^bottle \d/i)
    .first()
    .click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});
