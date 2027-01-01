import { beforeEach, describe, expect, it, vi } from 'vitest';
import { storageKey } from '../storage';
import { knownMechanics } from './onboarding';

const KEY = storageKey('onboarding:v1');

/** Start the app from what is stored, as a reload does, and return the onboarding store. */
async function boot(saved: Record<string, unknown> = {}) {
  for (const [name, value] of Object.entries(saved)) {
    localStorage.setItem(storageKey(name), typeof value === 'string' ? value : JSON.stringify(value));
  }
  vi.resetModules();
  const { useOnboarding } = await import('./onboarding');
  return useOnboarding;
}

beforeEach(() => localStorage.clear());

describe('the record of an existing player', () => {
  it('takes over the chapter cards that an older version recorded', async () => {
    const store = await boot({ 'settings:v1': { seenChapters: [1, 2, 3], soundVolume: 0.2 } });
    expect(store.getState().seenMechanics).toEqual(['hidden', 'funnel', 'ice']);
  });

  it('keeps those cards, and the other settings, after the next card and a reload', async () => {
    const settings = { seenChapters: [1], soundVolume: 0.2 };
    const store = await boot({ 'settings:v1': settings });
    store.getState().markSeen(['funnel']);
    expect(JSON.parse(localStorage.getItem(storageKey('settings:v1')) ?? '')).toEqual(settings);

    localStorage.removeItem(storageKey('settings:v1'));
    expect((await boot()).getState().seenMechanics).toEqual(['hidden', 'funnel']);
  });

  it('ignores a chapter that has no mechanic or does not exist', async () => {
    const store = await boot({ 'settings:v1': { seenChapters: [0, -1, 99] } });
    expect(store.getState().seenMechanics).toEqual([]);
  });

  it.each([
    ['text that is not JSON', '{"seenMech'],
    ['null', 'null'],
    ['a list', '[]'],
    ['wrong types', { seenMechanics: 'hidden', guideDone: 'yes' }],
  ])('starts with damaged data (%s), and still takes over the old cards', async (_label, damaged) => {
    const store = await boot({ 'onboarding:v1': damaged, 'settings:v1': { seenChapters: [1] } });
    expect(store.getState()).toMatchObject({ seenMechanics: ['hidden'], guideDone: false });
  });

  it('drops only the unusable entries of a list', async () => {
    const store = await boot({
      'onboarding:v1': { seenMechanics: ['ice', 7, 'wind', 'ice'], guideDone: true },
    });
    expect(store.getState()).toMatchObject({ seenMechanics: ['ice'], guideDone: true });
  });
});

describe('markSeen', () => {
  it('adds to what another tab wrote', async () => {
    const store = await boot();
    localStorage.setItem(KEY, JSON.stringify({ seenMechanics: ['ice'], guideDone: true }));
    store.getState().markSeen(['hidden']);
    expect((await boot()).getState()).toMatchObject({ seenMechanics: ['hidden', 'ice'], guideDone: true });
  });

  it('holds for this visit when the browser refuses storage', async () => {
    const store = await boot();
    const refuse = () => {
      throw new DOMException('no storage', 'SecurityError');
    };
    const proto = Object.getPrototypeOf(localStorage) as Storage;
    const spies = [
      vi.spyOn(proto, 'getItem').mockImplementation(refuse),
      vi.spyOn(proto, 'setItem').mockImplementation(refuse),
    ];
    try {
      store.getState().markSeen(['hidden']);
      store.getState().markSeen(['ice']);
      expect(store.getState().seenMechanics).toEqual(['hidden', 'ice']);
    } finally {
      spies.forEach((spy) => spy.mockRestore());
    }
  });
});

it('finishGuide holds after a reload, and adds to what another tab wrote', async () => {
  const store = await boot();
  localStorage.setItem(KEY, JSON.stringify({ seenMechanics: ['ice'], guideDone: false }));
  store.getState().finishGuide();
  expect((await boot()).getState()).toMatchObject({ seenMechanics: ['ice'], guideDone: true });
});

describe('knownMechanics', () => {
  it('counts a mechanic with a seen card, and one whose own chapter has stars', () => {
    expect(knownMechanics({}, [])).toEqual([]);
    expect(knownMechanics({ 60: 3 }, [])).toEqual([]);
    expect(knownMechanics({ 61: 1 }, [])).toEqual(['hidden']);
    expect(knownMechanics({ 120: 1, 121: 2 }, ['ice'])).toEqual(['hidden', 'funnel', 'ice']);
  });

  it('counts a win past the last chapter for the last chapter, as older versions recorded', () => {
    expect(knownMechanics({ 260: 1 }, [])).toEqual(['ice']);
  });
});
