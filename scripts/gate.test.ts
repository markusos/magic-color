// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { gateSteps, type GateContext, resolveContext } from './gate';

const skipReason = (id: string, ctx: Partial<GateContext>): string | null => {
  const step = gateSteps().find((s) => s.id === id);
  if (!step) throw new Error(`no gate step ${id}`);
  return step.skip?.({ ...resolveContext([]), ...ctx }) ?? null;
};

describe('resolveContext', () => {
  it('refuses a named bake folder that holds no bake', () => {
    expect(() => resolveContext(['my-bkae'])).toThrow(/my-bkae\/levels\.json does not exist/);
  });

  it('does not need the default bake folder', () => {
    expect(resolveContext(['--serial']).bakeDir).toBe('bake-out');
  });
});

describe('gate step guards', () => {
  it('runs e2e when a browser is installed', () => {
    expect(skipReason('e2e', { chromium: '/some/chrome', isCI: false })).toBeNull();
  });

  it('skips e2e without a browser on a developer machine, but never in CI', () => {
    expect(skipReason('e2e', { chromium: undefined, isCI: false })).toMatch(/playwright install/);
    expect(skipReason('e2e', { chromium: undefined, isCI: true })).toBeNull();
  });

  it('always verifies the committed levels, with or without a bake', () => {
    expect(skipReason('verify', { bakeDir: '/does/not/exist' })).toBeNull();
  });
});
