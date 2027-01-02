import { test, expect } from '@playwright/test';

/**
 * The gameplay path — the one flow jsdom can't touch and the P0 smokes only skim: actually PLAYING
 * a board to a win. It drives the real board (GameBoard / Bottle / LiquidSegment pour rendering) and
 * the win overlay in a real browser.
 *
 * Winning deterministically without hard-coding a solution: enable the debug inspector (via the
 * hidden admin hatch) and use its `auto-solve`, which steps the board to a win through real pours —
 * the same code path a player's taps drive, just chosen by the solver.
 */
test('auto-solves a level to a win, driving the real board + win overlay', async ({ page }) => {
  // The gate runs this beside two other busy lanes, where the default 30 s is too short.
  test.slow();
  // Most players see the animations, so the path to a win runs with them.
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/');

  // Reveal the hidden admin panel: 7 taps on the Settings title within 600ms of each other. Fire
  // them synchronously in one tick (sequential Playwright clicks can drift past that window).
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('heading', { name: 'Settings' }).evaluate((el: HTMLElement) => {
    for (let i = 0; i < 7; i++) el.click();
  });

  // Turn the Level Inspector on (persists to the settings store), then jump to level 2. It is one of
  // the shortest baked boards: 7 pours, where level 1 needs 16.
  await page.getByRole('switch', { name: 'Level Inspector' }).click();
  await page.getByLabel('Level to jump to').fill('2');
  await page.getByRole('button', { name: 'Go', exact: true }).click();

  // The board renders (a baked level is instant), then open the inspector and auto-solve.
  await expect(page.getByLabel(/^bottle \d/i).first()).toBeVisible();
  await page.getByRole('button', { name: 'Show level inspector' }).click();
  await page.getByRole('button', { name: 'auto-solve' }).click();

  // Auto-solve pours to a win; a campaign win always offers "Next Level" in the overlay. Generous
  // timeout — the solve steps through 7 pours with per-move animation.
  const nextLevel = page.getByRole('button', { name: 'Next Level' });
  await expect(nextLevel).toBeVisible({ timeout: 30_000 });
  // The overlay shows the earned rating. Scope to the overlay panel (the button's parent) — an
  // identical live-preview star rating also lives in the header.
  await expect(nextLevel.locator('..').getByRole('img', { name: /of 3 stars/ })).toBeVisible();

  // The win panel is a real modal dialog, not just a div over a backdrop: a keyboard player lands
  // inside it rather than on the board behind, and Tab can't walk back out to the tubes.
  const dialog = page.getByRole('dialog');
  await expect(dialog).toHaveAttribute('aria-modal', 'true');
  await expect(nextLevel).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(dialog.locator(':focus')).toHaveCount(1);
});
