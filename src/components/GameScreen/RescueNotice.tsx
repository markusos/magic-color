import { useEffect } from 'react';
import { useGameStore } from '../../store/gameStore';
import { Notice } from '../Notice/Notice';

/**
 * Says what "Go Back" did after the dead-end panel closed. A search with no answer leaves the panel
 * open, and the panel itself says so.
 */
export function RescueNotice() {
  const result = useGameStore((s) => s.rescueResult);
  const dismiss = useGameStore((s) => s.dismissRescueResult);

  // The player who leaves the screen has read it. Without this, it shows again on return.
  useEffect(() => dismiss, [dismiss]);

  if (result === null || result === 'timeout') return null;
  return (
    <Notice key={result} onDone={dismiss}>
      {result === 'found'
        ? 'You can win from here.'
        : 'The first pour had no way forward. The board starts again.'}
    </Notice>
  );
}
