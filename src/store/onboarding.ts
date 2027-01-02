/**
 * What the game has already explained to the player. It has its own storage key, so a write from another
 * tab cannot lose it together with the settings, which each tab writes as one whole object.
 */
import { create } from 'zustand';
import type { Stars } from '../game/stars';
import { chapterForLevel, chapterIntroducing, MECHANICS } from '../game/progression';
import type { Mechanic } from '../game/types';
import { storageKey } from '../storage';
import { useSettings } from './settings';

const KEY = storageKey('onboarding:v1');

interface Onboarding {
  /** The mechanics whose card the player has closed, in the order of the campaign. */
  seenMechanics: readonly Mechanic[];
  /** Whether the player has finished or skipped the guided first board. */
  guideDone: boolean;
}

const NOTHING: Onboarding = { seenMechanics: [], guideDone: false };

/** Read the stored record. Missing or damaged data reads as empty, and costs the player one more card. */
function read(): Onboarding {
  try {
    const stored = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, unknown> | null;
    const list: unknown[] = Array.isArray(stored?.seenMechanics) ? stored.seenMechanics : [];
    return {
      seenMechanics: MECHANICS.filter((mechanic) => list.includes(mechanic)),
      guideDone: stored?.guideDone === true,
    };
  } catch {
    return NOTHING;
  }
}

function write(record: Onboarding): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(record));
  } catch {
    // Storage unavailable: the record holds until the page closes.
  }
}

/** Join two records. Nothing that either of them has is lost. */
const merge = (a: Onboarding, b: Onboarding): Onboarding => ({
  seenMechanics: MECHANICS.filter((m) => a.seenMechanics.includes(m) || b.seenMechanics.includes(m)),
  guideDone: a.guideDone || b.guideDone,
});

/**
 * The record at the start of the app. Older versions showed a card per chapter and kept the list in the
 * settings. Add that list at each start, so that it also counts after a return from an older version.
 */
function load(): Onboarding {
  const { seenChapters } = useSettings.getState();
  const fromChapters = MECHANICS.filter((mechanic) => seenChapters.includes(chapterIntroducing(mechanic)));
  return merge(read(), { ...NOTHING, seenMechanics: fromChapters });
}

/**
 * The mechanics that need no card: the player closed the card, or has stars in the chapter that
 * introduces the mechanic. The stars also cover a restored backup, which does not hold this record.
 */
export function knownMechanics(
  stars: Readonly<Record<number, Stars>>,
  seen: readonly Mechanic[],
): Mechanic[] {
  const wonChapters = new Set(Object.keys(stars).map((level) => chapterForLevel(Number(level))));
  return MECHANICS.filter((m) => seen.includes(m) || wonChapters.has(chapterIntroducing(m)));
}

interface OnboardingStore extends Onboarding {
  /** Record that the player closed a card with these mechanics. */
  markSeen: (mechanics: readonly Mechanic[]) => void;
  /** Record that the player won or skipped the guided first board. */
  finishGuide: () => void;
  /** Forget everything in memory, for "Start Over". The caller clears the storage, as for the settings. */
  reset: () => void;
}

export const useOnboarding = create<OnboardingStore>((set, get) => {
  const add = (news: Partial<Onboarding>) => {
    // Read first: another tab can have written since.
    const record = merge(merge(get(), read()), { ...NOTHING, ...news });
    set(record);
    write(record);
  };
  return {
    ...load(),
    markSeen: (seenMechanics) => add({ seenMechanics }),
    finishGuide: () => add({ guideDone: true }),
    reset: () => set(NOTHING),
  };
});
