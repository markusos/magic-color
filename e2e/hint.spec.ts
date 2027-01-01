import { test, expect } from '@playwright/test';

// The service worker would serve the script of the hint worker from its cache, past the route below.
test.use({ serviceWorkers: 'block' });

test('the hint worker answers on a board that the main thread gives up on', async ({ page }) => {
  test.slow(); // two searches, and a busy machine
  await page.addInitScript(() =>
    localStorage.setItem('magic-color:v1', JSON.stringify({ version: 1, current: 12, best: {}, stars: {} })),
  );
  const workerScript = /coreHintWorker/;
  await page.route(workerScript, (route) => route.abort());
  await page.goto('/#/play');
  // The opening board has a committed hint, so make a pour first.
  await page.getByLabel(/^bottle 5\b/).click();
  await page.getByLabel(/^bottle 1\b/).click();

  // Without the worker, the small search on the main thread answers. If it finds a move here, this board
  // proves nothing about the worker any more: choose one that needs more search.
  const hint = page.getByRole('button', { name: 'Hint' });
  await hint.click();
  await expect(page.getByText('No hint found in time')).toBeVisible();

  await page.unroute(workerScript);
  await hint.click();
  // The worker may search for 10 s before the game gives up.
  await expect(page.getByLabel(/hint: pour from here/)).toBeVisible({ timeout: 15_000 });
  await expect(page.getByLabel(/hint: pour into here/)).toBeVisible();
});
