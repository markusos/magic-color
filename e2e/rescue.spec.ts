import { test, expect, type Page } from '@playwright/test';

/** Level 30, as 0-based tubes. These pours leave no legal one. */
const TO_DEAD_END = [
  [1, 4],
  [2, 1],
  [4, 2],
  [3, 4],
  [2, 3],
];

async function getStuck(page: Page) {
  await page.addInitScript(() =>
    localStorage.setItem('magic-color:v1', JSON.stringify({ version: 1, current: 30, best: {}, stars: {} })),
  );
  await page.goto('/#/play');
  for (const tube of TO_DEAD_END.flat()) {
    await page.getByLabel(new RegExp(`^bottle ${tube + 1}\\b`, 'i')).click();
  }
}

test('a dead end on a small phone offers a way back, and the real solver finds it', async ({ page }) => {
  test.slow(); // a busy machine took 21 s of the default 30 s, and once all of them
  await page.setViewportSize({ width: 320, height: 568 });
  await getStuck(page);

  const goBack = page.getByRole('button', { name: 'Go Back' });
  await expect(page.getByRole('dialog', { name: 'No moves left' })).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole('button', { name: 'Restart Level' })).toBeFocused();
  await expect(goBack).toBeInViewport({ ratio: 1 });
  await expect(page.getByText('This attempt then earns 1 star at most.')).toBeInViewport({ ratio: 1 });

  // The free line for the status text stays in the panel, also with large text.
  const dialog = page.getByRole('dialog', { name: 'No moves left' });
  const scrollRange = () => dialog.evaluate((el) => el.scrollHeight - el.clientHeight);
  expect(await scrollRange()).toBe(0);
  await page.setViewportSize({ width: 320, height: 1400 });
  const largeText = await page.addStyleTag({ content: 'html { font-size: 32px; }' });
  await expect.poll(scrollRange).toBe(0); // the panel follows the resize a moment later
  await largeText.evaluate((el) => (el as HTMLElement).remove());
  await page.setViewportSize({ width: 320, height: 568 });

  await goBack.click();
  await expect(page.getByText('You can win from here.')).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('img', { name: '1 of 3 stars' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Undo' })).toBeEnabled();
});
