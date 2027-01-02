import { test, expect, type Locator, type Page } from '@playwright/test';

/** The guided first board on the smallest phone: a new player learns to pour, and the board stays still. */
test.use({ viewport: { width: 320, height: 568 } });

const tube = (page: Page, n: number) => page.getByRole('button', { name: new RegExp(`^bottle ${n},`) });

test('the marks lead a new player to level 1, and the guide does not come back', async ({ page }) => {
  test.slow();
  // The first minutes of most players have animations, and the board must stay still beside them.
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.getByText('How to play', { exact: true })).toBeVisible();

  const text = page.getByRole('status');
  const board = page.getByRole('group', { name: 'Board' });
  const start = await board.boundingBox();
  const shows = async (sentence: string) => {
    await expect(text).toContainText(sentence);
    expect(await board.boundingBox()).toEqual(start);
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

test('a direct start at the play address opens level 1, and nothing can scroll it sideways', async ({
  page,
}) => {
  await page.goto('/#/play');
  await expect(page.getByText('Level 1', { exact: true })).toBeVisible();
  const scrolled = await page.getByRole('group', { name: 'Board' }).evaluate((el) => {
    const shell = el.parentElement;
    if (!shell) return null;
    shell.scrollLeft = 50;
    return shell.scrollLeft;
  });
  expect(scrolled).toBe(0);
});

for (const size of ['150%', '200%']) {
  test(`with ${size} text, the strip stays between the header and a board that does not move`, async ({
    page,
  }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await page.addStyleTag({ content: `html { font-size: ${size} }` });
    const title = page.getByText('How to play', { exact: true });
    const text = page.getByRole('status');
    const board = page.getByRole('group', { name: 'Board' });
    const boxOf = async (locator: Locator) => {
      const box = await locator.boundingBox();
      if (!box) throw new Error('expected a visible element');
      return box;
    };
    const start = await boxOf(board);
    const shows = async (sentence: string) => {
      await expect(text).toContainText(sentence);
      const [above, below] = [await boxOf(title), await boxOf(board)];
      // The lines themselves, because text can go past the box of its element.
      const lines = await text.evaluate((el) => {
        const range = document.createRange();
        range.selectNodeContents(el.firstChild ?? el);
        const { top, bottom } = range.getBoundingClientRect();
        return { top, bottom };
      });
      expect(below).toEqual(start);
      expect(lines.top).toBeGreaterThanOrEqual(above.y + above.height);
      expect(lines.bottom).toBeLessThanOrEqual(below.y);
    };
    await shows('Tap the marked tube to pick up its top color.');
    await tube(page, 1).click();
    await shows('Now tap the empty tube to pour.');
    await tube(page, 3).click();
    await shows('Good. Tap the next marked tube.');
    await tube(page, 1).click();
    await shows('Pour a color onto the same color, or into an empty tube.');
  });
}
