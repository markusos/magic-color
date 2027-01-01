import { test, expect, type Page } from '@playwright/test';

/** Real tabs: the browser sends the `storage` events, and each tab has its own session. */
const tubes = (page: Page) =>
  page.getByLabel(/^bottle \d/).evaluateAll((all) => all.map((tube) => tube.getAttribute('aria-label')));

/** Play one pour that the game marks. */
async function pour(page: Page) {
  await page.getByRole('button', { name: 'Hint' }).click();
  const into = page.getByLabel(/hint: pour into here/);
  const target = ((await into.getAttribute('aria-label')) ?? '').split(',')[0];
  await page.getByLabel(/hint: pour from here/).click();
  await page.getByLabel(new RegExp(`^${target},`)).click();
}

async function start(page: Page, current: number) {
  await page.goto('/');
  await page.evaluate(
    (level) =>
      localStorage.setItem('magic-color:v1', JSON.stringify({ version: 1, current: level, hintsUsed: 1 })),
    current,
  );
  await page.reload();
  await page.getByRole('button', { name: `Continue · Level ${current}` }).click();
}

test('a tab shows the pours of another tab, and keeps them after a reload', async ({ page, context }) => {
  test.slow();
  await start(page, 2);
  await pour(page);
  const other = await context.newPage();
  await other.goto('/#/play');
  await expect.poll(() => tubes(other)).toEqual(await tubes(page));
  await pour(other);
  await pour(other);
  await expect.poll(() => tubes(page)).toEqual(await tubes(other));

  await page.reload();
  await expect.poll(() => tubes(page)).toEqual(await tubes(other));
});

test('a reload keeps the board of each tab', async ({ page, context }) => {
  test.slow();
  await start(page, 6);
  const other = await context.newPage();
  await other.goto('/#/levels');
  await other.getByRole('button', { name: /^3\b/ }).click();
  await pour(other);

  await page.reload();
  await expect(page.getByText('Level 6', { exact: true })).toBeVisible();
  await other.reload();
  await expect(other.getByText('Level 3', { exact: true })).toBeVisible();
});

test('Start Over shows the guided board, also in another open tab', async ({ page, context }) => {
  test.slow();
  await start(page, 6);
  const other = await context.newPage();
  await other.goto('/#/settings');
  other.once('dialog', (dialog) => void dialog.accept());
  await other.getByRole('button', { name: 'Start Over' }).click();
  for (const tab of [other, page]) await expect(tab.getByText('How to play', { exact: true })).toBeVisible();
});
