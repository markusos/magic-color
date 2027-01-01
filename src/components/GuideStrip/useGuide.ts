import { useMemo } from 'react';
import { useGameStore } from '../../store/gameStore';
import { guideStep, type GuideStep } from '../../store/guide';

/** What the guided board tells the player now, or null outside it and after its win. */
export function useGuide(): GuideStep | null {
  const active = useGameStore((s) => s.mode === 'guide' && s.status === 'playing' && !s.loading);
  const current = useGameStore((s) => s.current);
  const hidden = useGameStore((s) => s.hidden);
  const funnels = useGameStore((s) => s.funnels);
  const ice = useGameStore((s) => s.ice);
  const selected = useGameStore((s) => s.selected);
  const poured = useGameStore((s) => s.moves.length > 0);
  return useMemo(
    () => (active ? guideStep({ current, hidden, funnels, ice, selected, poured }) : null),
    [active, current, hidden, funnels, ice, selected, poured],
  );
}
