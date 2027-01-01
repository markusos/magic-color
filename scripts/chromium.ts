/**
 * Find an installed Chromium. The gate (to decide if the e2e step can run) and `playwright.config.ts`
 * (to launch it) share this lookup, so the two can never disagree. It never downloads a browser.
 */
import { existsSync, readdirSync } from 'node:fs';
import { chromium } from '@playwright/test';

/** Where the sandbox and CI images put browsers when PLAYWRIGHT_BROWSERS_PATH is not set. */
const DEFAULT_BROWSERS_PATH = '/opt/pw-browsers';

export interface ChromiumLookup {
  /** An explicit binary (PLAYWRIGHT_CHROMIUM_PATH). */
  override?: string;
  /** The binary of the exact revision that the installed Playwright wants, on this platform. */
  playwrightPath: string;
  /** A folder of `chromium-<revision>` installs to scan when that exact revision is absent. */
  browsersPath: string;
}

/** The first Chromium that exists: the override, Playwright's own path, then the newest scanned one. */
export function findChromium({ override, playwrightPath, browsersPath }: ChromiumLookup): string | undefined {
  if (override && existsSync(override)) return override;
  if (existsSync(playwrightPath)) return playwrightPath;
  return newestLinuxChromium(browsersPath);
}

/** The newest Linux-layout install under `browsersPath`, whatever revision Playwright expects. */
function newestLinuxChromium(browsersPath: string): string | undefined {
  if (!existsSync(browsersPath)) return undefined;
  // Sort by the numeric revision. String order puts "chromium-999" above "chromium-1005".
  const revisions = readdirSync(browsersPath)
    .filter((name) => /^chromium-\d+$/.test(name))
    .map((name) => Number(name.slice('chromium-'.length)))
    .sort((a, b) => b - a);
  for (const revision of revisions) {
    // linux-x64 builds extract to `chrome-linux64/`. Older revisions and linux-arm64 use `chrome-linux/`.
    for (const layout of ['chrome-linux64', 'chrome-linux']) {
      const bin = `${browsersPath}/chromium-${revision}/${layout}/chrome`;
      if (existsSync(bin)) return bin;
    }
  }
  return undefined;
}

/** `findChromium` for the current environment. */
export function installedChromium(): string | undefined {
  return findChromium({
    override: process.env.PLAYWRIGHT_CHROMIUM_PATH,
    playwrightPath: chromium.executablePath(),
    browsersPath: process.env.PLAYWRIGHT_BROWSERS_PATH ?? DEFAULT_BROWSERS_PATH,
  });
}
