/** The saved attempt when the app itself cannot start. The play after a reload is in `gameStore.resume.test.ts`. */
import { expect, it, vi } from 'vitest';
import { bootStore } from '../test/store';

it('a start without the core fails as before, and keeps the saved attempt for the retry', async () => {
  const store = bootStore({ v1: { version: 1, current: 3 } });
  store.getState().requestHint();
  const saved = localStorage.getItem('magic-color:attempt:campaign');
  expect(saved).not.toBeNull();

  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.resetModules(); // new modules, and no test setup that loads the core for them
  vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')));
  await expect(import('./gameStore')).rejects.toThrow('not initialized');
  vi.unstubAllGlobals();

  expect(localStorage.getItem('magic-color:attempt:campaign')).toBe(saved);
  expect(bootStore().getState()).toMatchObject({ level: 3, hintUsed: true });
});
