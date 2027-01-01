// @vitest-environment node
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { findChromium } from './chromium';

describe('findChromium', () => {
  let root: string;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'chromium-lookup-'));
  });
  afterEach(() => {
    rmSync(root, { recursive: true });
  });

  /** Create an empty file at a path under the temporary browsers folder, and return its full path. */
  const install = (path: string): string => {
    const bin = join(root, path);
    mkdirSync(dirname(bin), { recursive: true });
    writeFileSync(bin, '');
    return bin;
  };
  const macPath = 'chromium-1228/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Chrome';

  it('finds a normal macOS install through the path that Playwright reports', () => {
    const playwrightPath = install(macPath);
    expect(findChromium({ playwrightPath, browsersPath: '/does/not/exist' })).toBe(playwrightPath);
  });

  it('prefers the exact Playwright revision to a newer scanned one', () => {
    const playwrightPath = install(macPath);
    install('chromium-1300/chrome-linux64/chrome');
    expect(findChromium({ playwrightPath, browsersPath: root })).toBe(playwrightPath);
  });

  it.each(['chrome-linux64', 'chrome-linux'])(
    'falls back to another revision in the %s layout when the exact one is absent',
    (layout) => {
      const bin = install(`chromium-1255/${layout}/chrome`);
      expect(findChromium({ playwrightPath: join(root, macPath), browsersPath: root })).toBe(bin);
    },
  );

  it('compares revisions as numbers', () => {
    install('chromium-999/chrome-linux64/chrome');
    const newest = install('chromium-1005/chrome-linux64/chrome');
    expect(findChromium({ playwrightPath: join(root, macPath), browsersPath: root })).toBe(newest);
  });

  it('lets an explicit binary win, and ignores one that does not exist', () => {
    const playwrightPath = install(macPath);
    const override = install('custom/chrome');
    expect(findChromium({ override, playwrightPath, browsersPath: root })).toBe(override);
    expect(findChromium({ override: '/missing', playwrightPath, browsersPath: root })).toBe(playwrightPath);
  });

  it('reports nothing when no browser is installed', () => {
    expect(
      findChromium({ playwrightPath: join(root, macPath), browsersPath: join(root, 'x') }),
    ).toBeUndefined();
  });
});
