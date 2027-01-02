import { defineConfig, devices } from '@playwright/test';
import { installedChromium } from './scripts/chromium';

/**
 * E2E harness — the thin browser-only top of the test pyramid (see PLAN / the test-coverage memo).
 * The unit + component suites (vitest/jsdom) cover logic and rendering; these specs cover what only
 * a real browser can: layout, the History-backed hash router, the wasm boot, and the PWA. Keep the
 * set SMALL — critical-path smokes, not a re-test of component logic.
 *
 * Runs against a PRODUCTION build served by `vite preview`, so the service worker, wasm chunking,
 * and relative `base` all match what ships.
 */

// The gate uses the same lookup to decide if this suite can run. With no match, Playwright looks for
// its own browser and prints how to install it, so a missing browser fails the run.
const executablePath = installedChromium();
const PORT = Number(process.env.E2E_PORT ?? 4173);

export default defineConfig({
  testDir: './e2e',
  // Fail fast in CI (a leftover `test.only` should error), and retry once to absorb the odd flake.
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    // Deterministic rendering: no movement that could race an assertion. Playwright ignores this option
    // directly under `use`. A test of the main path asks for normal motion itself, with
    // `page.emulateMedia`, because most players see the animations.
    contextOptions: { reducedMotion: 'reduce' },
    trace: 'on-first-retry',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Pixel 7'], // a phone viewport — this is a portrait-locked PWA
        launchOptions: executablePath ? { executablePath } : {},
      },
    },
  ],
  // Build once, then serve the built app. Never reuse a running server: it can serve an old build, or
  // the build of another worktree. If the port is busy, the run stops with an error. Set E2E_PORT to
  // run the suite in two worktrees at the same time.
  webServer: {
    command: `npm run build && npm run preview -- --port ${PORT} --strictPort`,
    port: PORT,
    reuseExistingServer: false,
    timeout: 180_000,
  },
});
