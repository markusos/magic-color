import { readFileSync } from 'node:fs';
import { test, expect, type Locator, type Page } from '@playwright/test';

/** The end of a chapter and of the campaign, and the filter for missing stars, on the smallest phone. */

const LINES = JSON.parse(readFileSync(new URL('../scripts/levels.golden.json', import.meta.url), 'utf8')) as {
  level: number;
  line: [number, number][];
}[];

/** Start with `stars` on each level from 1 to `solved`, and with the next level as the frontier. */
async function startWith(page: Page, solved: number, stars: number) {
  await page.addInitScript(
    ([count, each]) => {
      if (localStorage.getItem('magic-color:v1')) return; // a reload keeps the new wins
      const levels = Array.from({ length: count }, (_, i) => i + 1);
      const all = (value: number) => Object.fromEntries(levels.map((level) => [level, value]));
      localStorage.setItem(
        'magic-color:v1',
        JSON.stringify({ version: 1, current: count + 1, best: all(90), stars: all(each) }),
      );
    },
    [solved, stars] as const,
  );
}

/** The layer with the confetti. It is a direct child of the body, and hidden from screen readers. */
const confetti = (page: Page) => page.locator('body > div[aria-hidden="true"]');

/** The height in the layout. The entrance of a panel scales its box on the screen. */
const heightOf = (button: Locator) => button.evaluate((el: HTMLElement) => el.offsetHeight);

/** Win the level in play with the committed winning line. */
async function win(page: Page, level: number) {
  const line = LINES.find((entry) => entry.level === level)?.line ?? [];
  for (const tube of line.flat()) {
    await page.getByLabel(new RegExp(`^bottle ${tube + 1}\\b`, 'i')).click();
  }
}

test('the finale fits a small phone, and large text scrolls to both buttons', async ({ page }) => {
  test.slow(); // 29 pours
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 320, height: 568 });
  await startWith(page, 239, 2);
  await page.goto('/#/play');
  await win(page, 240);

  const dialog = page.getByRole('dialog', { name: 'Campaign complete!' });
  const random = dialog.getByRole('button', { name: 'Play Random' });
  const home = dialog.getByRole('button', { name: 'Home' });
  await expect(dialog).toBeInViewport({ ratio: 1 });
  const summary = page.getByText(/^All 240\u00a0levels solved\u00a0· \d+\u00a0of 720\u00a0stars$/);
  await expect(summary).toBeInViewport({ ratio: 1 });
  await expect(random).toBeFocused();
  await expect(confetti(page)).toHaveCount(0); // reduced motion
  for (const button of [random, home]) {
    await expect(button).toBeInViewport({ ratio: 1 });
    expect(await heightOf(button)).toBeGreaterThanOrEqual(44);
  }
  expect(await dialog.evaluate((el) => el.scrollHeight - el.clientHeight)).toBe(0);

  await page.addStyleTag({ content: 'html { font-size: 32px; }' });
  await expect(dialog).toBeInViewport({ ratio: 1 });
  expect(await dialog.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
  // The wheel scrolls only what a player can scroll.
  await dialog.hover();
  await page.mouse.wheel(0, -2000);
  await expect(dialog.getByRole('img', { name: /of 3 stars/ })).toBeInViewport({ ratio: 1 });
  await page.mouse.wheel(0, 2000);
  await expect(home).toBeInViewport({ ratio: 1 });
  await page.keyboard.press('Shift+Tab');
  await expect(home).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(random).toBeFocused();
  await expect(random).toBeInViewport({ ratio: 1 });

  await page.keyboard.press('Enter');
  await expect(dialog).toHaveCount(0);
  await expect(page.getByLabel(/^bottle \d/i).first()).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('Random', { exact: true })).toBeVisible();
});

test('the end of a chapter shows its summary, and Next Level goes on', async ({ page }) => {
  test.slow(); // 17 pours
  // Only normal motion has confetti. The pours are real taps on tubes that move.
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.setViewportSize({ width: 320, height: 568 });
  await startWith(page, 59, 2);
  await page.goto('/#/play');
  await win(page, 60);

  await expect(page.getByRole('dialog', { name: 'Chapter 1 complete' })).toBeInViewport({ ratio: 1 });
  await expect(confetti(page)).toHaveCount(1);
  await expect(page.getByText(/^1\d\d\u00a0of 180\u00a0stars\u00a0· /)).toBeInViewport({ ratio: 1 });
  const next = page.getByRole('button', { name: 'Next Level' });
  await expect(next).toBeInViewport({ ratio: 1 });
  await next.click();
  await expect(page.getByText('Level 61')).toBeVisible();
});

test('the filter for missing stars survives Back and a reload, and a 3-star win leaves it', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await startWith(page, 70, 2);
  await page.goto('/#/levels');

  const toggle = page.getByRole('button', { name: 'Below 3 stars' });
  await toggle.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#\/levels\/below-3$/);
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await expect(toggle).toBeFocused();
  expect(await heightOf(toggle)).toBeGreaterThanOrEqual(44);
  await expect(page.getByRole('heading', { name: '70 levels below 3 stars' })).toBeInViewport({ ratio: 1 });

  await page.getByRole('button', { name: /^2\b/ }).click();
  await win(page, 2);
  await expect(page.getByRole('dialog', { name: 'Perfect!' })).toBeVisible();
  await page.goBack();
  const after = page.getByRole('heading', { name: '69 levels below 3 stars' });
  await expect(after).toBeVisible();
  await expect(page.getByRole('button', { name: /^2\b/ })).toHaveCount(0);
  await page.reload();
  await expect(after).toBeVisible();
});
