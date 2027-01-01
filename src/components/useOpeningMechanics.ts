import { mechanicsOnBoard } from '../game/mechanics';
import type { Mechanic } from '../game/types';
import { useGameStore } from '../store/gameStore';

/**
 * The mechanics that are really on the board of this attempt, as it opened. The `mechanics` of the store
 * can name more. The board in play can show fewer, because a pour can reveal the last hidden cell.
 */
export function useOpeningMechanics(): Mechanic[] {
  const hidden = useGameStore((s) => s.initialHidden);
  const funnels = useGameStore((s) => s.initialFunnels);
  const ice = useGameStore((s) => s.initialIce);
  return mechanicsOnBoard({ hidden, funnels, ice });
}
