import { beforeEach, describe, expect, it, vi } from 'vitest';

/** Count the contexts the page opens. Each one costs memory, and iOS limits how many can exist. */
let opened = 0;

beforeEach(() => {
  opened = 0;
  vi.resetModules(); // the shared context and the loop state live at module scope
  vi.stubGlobal(
    'AudioContext',
    class {
      state = 'suspended';
      constructor() {
        opened++;
      }
      resume() {
        return Promise.resolve();
      }
    },
  );
});

describe('setMusicVolume', () => {
  it('opens no AudioContext when the music is off at boot', async () => {
    const { setMusicVolume } = await import('./music');
    setMusicVolume(0);
    expect(opened).toBe(0);
  });

  it('opens the context when the player turns the music on', async () => {
    const { setMusicVolume } = await import('./music');
    setMusicVolume(0.5);
    expect(opened).toBe(1);
  });
});
