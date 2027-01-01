/**
 * Minimal hash router — no dependency. Maps `window.location.hash` to a named screen and
 * keeps it in sync across back/forward navigation. Hash routing (rather than a `screen` flag)
 * gives the PWA a working Back button/gesture and makes screens deep-linkable, all while
 * working fully offline.
 */
import { useSyncExternalStore } from 'react';

/**
 * Each screen except Home, by its path. `settings/restore` is the Settings screen with the restore field open.
 * `levels/below-3` is the level list with only the solved levels below 3 stars.
 */
const SCREENS = [
  'play',
  'daily',
  'settings',
  'settings/restore',
  'levels',
  'levels/below-3',
  'stats',
] as const;

export type Screen = 'home' | (typeof SCREENS)[number];

/** An unknown path is Home. */
function parse(hash: string): Screen {
  const path = hash.replace(/^#\/?/, '');
  return SCREENS.find((screen) => screen === path) ?? 'home';
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener('hashchange', onChange);
  return () => window.removeEventListener('hashchange', onChange);
}

/** The current screen, for code outside React. */
export const currentScreen = (): Screen => parse(window.location.hash);

/** The current screen, re-rendering on hash changes. */
export function useScreen(): Screen {
  return useSyncExternalStore(subscribe, currentScreen, () => 'home');
}

/** Navigate to a screen by setting the hash (adds a history entry, so Back works). */
export function navigate(screen: Screen): void {
  window.location.hash = screen === 'home' ? '/' : `/${screen}`;
  // Setting `location.hash` fires `hashchange` ASYNCHRONOUSLY (a queued task), so the route — and any
  // spinner the new screen shows — wouldn't render until after a caller's deferred, main-thread-
  // blocking work (e.g. level generation) has already finished. Dispatch synchronously too, so the
  // screen switches in the same React commit as the state that triggered the navigation. The later
  // native event is then a no-op re-check (the route snapshot is unchanged).
  window.dispatchEvent(new Event('hashchange'));
}
