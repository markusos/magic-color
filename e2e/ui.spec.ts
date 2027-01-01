import { test, expect, type Locator, type Page } from '@playwright/test';

/**
 * UI contracts that need a real browser: layout on a short screen, the size of touch targets, motion
 * and focus.
 */

/** Resume the campaign at `level`, with the chapter cards already seen. */
async function resumeAt(page: Page, level: number) {
  await page.addInitScript((current) => {
    localStorage.setItem('magic-color:v1', JSON.stringify({ version: 1, current, best: {}, stars: {} }));
    localStorage.setItem('magic-color:settings:v1', JSON.stringify({ seenChapters: [1, 2, 3] }));
  }, level);
}

const tubes = (page: Page) => page.getByLabel(/^bottle \d/i);

/** Whether a tap `offset` px from the center of the control, in each direction, hits the control. */
const isHitAround = (control: Locator, offset: number) =>
  control.evaluate((el, d) => {
    const box = el.getBoundingClientRect();
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    return [
      [x - d, y],
      [x + d, y],
      [x, y - d],
      [x, y + d],
    ].every(([px = 0, py = 0]) => el.contains(document.elementFromPoint(px, py)));
  }, offset);

test('corner and dismiss buttons have a 44 px hit area', async ({ page }) => {
  await resumeAt(page, 181);
  await page.goto('/');
  expect(await isHitAround(page.getByRole('button', { name: 'Dismiss tip' }), 21)).toBe(true);

  await page.goto('/#/settings');
  expect(await isHitAround(page.getByRole('button', { name: 'Back' }), 21)).toBe(true);

  await page.goto('/#/play');
  const info = page.getByRole('button', { name: 'How to play' });
  expect(await isHitAround(page.getByRole('button', { name: 'Home' }), 21)).toBe(true);
  expect(await isHitAround(info, 21)).toBe(true);

  await info.click();
  await expect.poll(() => isHitAround(page.getByRole('button', { name: 'Close' }), 21)).toBe(true);
});

test('a short landscape screen reaches all of Home and of the help text', async ({ page }) => {
  await page.setViewportSize({ width: 667, height: 375 });
  await resumeAt(page, 181);
  await page.goto('/');
  const lastControl = page.getByRole('button', { name: 'Dismiss tip' });
  // The wheel scrolls only what a player can scroll. `scrollIntoView` also moves clipped content.
  await page.getByRole('heading', { name: 'Magic Color' }).hover();
  await page.mouse.wheel(0, 2000);
  await expect(lastControl).toBeInViewport({ ratio: 1 });

  await page.goto('/#/play');
  await page.getByRole('button', { name: 'How to play' }).click();
  await expect(page.getByRole('dialog')).toBeInViewport({ ratio: 1 });
});

test('reduced motion selects a tube without movement and centers the hint', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/#/play');
  const tube = tubes(page).first();
  await expect(tube).toBeVisible();

  // Record the tube's box for each frame after the tap: the first position must be the final one.
  const tops = await tube.evaluate(async (el: HTMLElement) => {
    const glass = el.firstElementChild ?? el;
    const nextFrame = () => new Promise(requestAnimationFrame);
    el.click();
    await nextFrame();
    await nextFrame();
    const seen: string[] = [];
    for (let i = 0; i < 30; i++) {
      await nextFrame();
      const { x, y, width } = glass.getBoundingClientRect();
      seen.push([x, y, width].map((n) => n.toFixed(1)).join());
    }
    return [...new Set(seen)];
  });
  await expect(tube).toHaveAttribute('aria-pressed', 'true');
  expect(tops).toHaveLength(1);

  await page.getByRole('button', { name: 'Hint' }).click();
  const source = page.getByLabel(/hint: pour from here/);
  await expect(source).toBeVisible();
  await expect(page.getByLabel(/hint: pour into here/)).toBeVisible();
  const offCenter = await source.evaluate((el) => {
    const center = (node: Element) => {
      const box = node.getBoundingClientRect();
      return box.x + box.width / 2;
    };
    const chip = el.lastElementChild;
    return chip ? Math.abs(center(chip) - center(el)) : Infinity;
  });
  expect(offCenter).toBeLessThan(1);
});

test.describe('on a desktop', () => {
  // A phone never runs the idle liquid animations, so only a desktop shows that the setting stops them.
  test.use({ isMobile: false, hasTouch: false });

  test('reduced motion keeps the liquid still', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/#/play');
    await expect(tubes(page).first()).toBeVisible();
    await expect.poll(() => page.evaluate(() => document.getAnimations().length)).toBe(0);
  });
});

test('a double tap on "Next Level" advances one level and keeps focus on the board', async ({ page }) => {
  test.setTimeout(90_000); // the solver plays the whole level first, and CI machines are slow
  await page.addInitScript(() =>
    localStorage.setItem('magic-color:settings:v1', JSON.stringify({ inspector: true })),
  );
  await page.goto('/#/play');
  await page.getByRole('button', { name: 'Show level inspector' }).click();
  await page.getByRole('button', { name: 'auto-solve' }).click();
  // Put focus where a player's last pour leaves it: on a tube that the next level replaces.
  await tubes(page).first().focus();

  const nextLevel = page.getByRole('button', { name: 'Next Level' });
  await expect(nextLevel).toBeFocused({ timeout: 60_000 });
  await nextLevel.dblclick();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByText('Level 2', { exact: true })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Board' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(tubes(page).first()).toBeFocused();
});
