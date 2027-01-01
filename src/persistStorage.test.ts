/** One spec, in its own file: the request goes out once per page load, and a file is one page load. */
import { expect, it, vi } from 'vitest';
import { getLevel } from './game/levelLoader';
import { solveViaHints } from './test/core';
import { bootStore } from './test/store';

it('asks the browser to keep the storage once, after the first win', () => {
  const persist = vi.fn(() => Promise.reject(new Error('refused')));
  vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { storage: { persist } }));
  const line = solveViaHints(getLevel(2).state) ?? [];
  const store = bootStore();
  const win = () => {
    store.getState().loadLevel(2);
    for (const { from, to } of line) {
      store.getState().tapBottle(from);
      store.getState().tapBottle(to);
    }
    expect(store.getState().status).toBe('won');
  };

  expect(persist).not.toHaveBeenCalled();
  win();
  expect(persist).toHaveBeenCalledOnce();
  win();
  expect(persist).toHaveBeenCalledOnce();
});
