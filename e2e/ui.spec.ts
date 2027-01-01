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

/**
 * Tap points 21 px from the center of the control, in each direction, that hit something else. Each
 * entry names the point, the element that it hit and the control's box, so a failure shows its cause.
 */
const missesAround = (control: Locator) =>
  control.evaluate((el) => {
    const d = 21;
    const box = el.getBoundingClientRect();
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    return [
      [x - d, y],
      [x + d, y],
      [x, y - d],
      [x, y + d],
    ].flatMap(([px = 0, py = 0]) => {
      const hit = document.elementFromPoint(px, py);
      if (el.contains(hit)) return [];
      const name = hit
        ? `<${hit.tagName.toLowerCase()} class="${hit.getAttribute('class') ?? ''}">`
        : 'nothing';
      return [`(${px}, ${py}) hit ${name}, control ${box.width}x${box.height} at (${box.x}, ${box.y})`];
    });
  });

test('corner and dismiss buttons have a 44 px hit area', async ({ page }) => {
  // The popover grows from 92% in its entrance, and the hit area grows with it. A busy machine draws
  // only a few frames in a second, so a poll could wait out the whole entrance. Skip the growth.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await resumeAt(page, 181);
  await page.goto('/');
  expect(await missesAround(page.getByRole('button', { name: 'Dismiss tip' }))).toEqual([]);

  await page.goto('/#/settings');
  expect(await missesAround(page.getByRole('button', { name: 'Back', exact: true }))).toEqual([]);

  await page.goto('/#/play');
  const info = page.getByRole('button', { name: 'How to play' });
  expect(await missesAround(page.getByRole('button', { name: 'Home' }))).toEqual([]);
  expect(await missesAround(info)).toEqual([]);

  await info.click();
  await expect.poll(() => missesAround(page.getByRole('button', { name: 'Close' }))).toEqual([]);
});

test('the smallest phone keeps the icons whole, the tip short and the sliders usable', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await resumeAt(page, 181);
  await page.goto('/');
  const tip = page.getByRole('complementary', { name: 'Color Patterns tip' });
  // The text had only a narrow column beside the button, and the tip grew to 131 px.
  const title = await tip.getByText('Hard to tell colors apart?').boundingBox();
  const text = await tip.getByText('Add a distinct pattern to each color.').boundingBox();
  const enable = await tip.getByRole('button', { name: 'Enable' }).boundingBox();
  expect(enable?.y).toBeGreaterThan((text?.y ?? 0) + (text?.height ?? 0));
  for (const box of [title, text]) expect(box?.height).toBeLessThan(40);

  await page.goto('/#/play');
  for (const name of ['Undo', 'Hint', 'Restart']) {
    const icon = page.getByRole('button', { name, exact: true }).locator('svg');
    expect(await icon.evaluate((el) => el.getBoundingClientRect().width)).toBe(18);
  }

  await page.goto('/#/settings');
  const slider = page.getByRole('slider', { name: 'Sound Effects' });
  const label = page.getByText('Sound Effects', { exact: true });
  expect((await label.boundingBox())?.height).toBeLessThan(30);
  expect((await slider.boundingBox())?.width).toBeGreaterThanOrEqual(120);
  await page.addStyleTag({ content: 'html { font-size: 32px; }' });
  expect((await slider.boundingBox())?.width).toBeGreaterThanOrEqual(120);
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

test('a short landscape screen shows each tube whole, between the stars and the toolbar', async ({
  page,
}) => {
  await page.setViewportSize({ width: 568, height: 320 });
  await resumeAt(page, 11); // 15 tubes
  await page.goto('/#/play');
  await expect(tubes(page)).toHaveCount(15);
  const stars = await page.getByRole('img', { name: /of 3 stars/ }).boundingBox();
  const toolbar = await page.getByRole('contentinfo').boundingBox();
  if (!stars || !toolbar) throw new Error('expected the stars and the toolbar');
  for (const tube of await tubes(page).all()) {
    const box = await tube.boundingBox();
    if (!box) throw new Error('expected a visible tube');
    expect(box.y).toBeGreaterThanOrEqual(stars.y + stars.height);
    expect(box.y + box.height).toBeLessThanOrEqual(toolbar.y);
  }
});

test.describe('in iOS Safari', () => {
  // Only this browser shows the install card without a native prompt.
  test.use({
    viewport: { width: 320, height: 568 },
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
  });

  test('the install card does not cover the Color Patterns tip on a small phone', async ({ page }) => {
    await resumeAt(page, 181);
    await page.goto('/');
    await expect(page.getByRole('complementary', { name: 'Install Magic Color' })).toBeVisible();
    // A trial click runs each check, which includes "nothing covers the control".
    await page.getByRole('button', { name: 'Enable' }).click({ trial: true, timeout: 5000 });
    await page.getByRole('button', { name: 'Dismiss tip' }).click({ timeout: 5000 });
  });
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
  // The second tap lands while the panel fades out and the next board comes in.
  await page.emulateMedia({ reducedMotion: 'no-preference' });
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
