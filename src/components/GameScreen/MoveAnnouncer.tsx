import { useEffect, useState } from 'react';
import { useGameStore } from '../../store/gameStore';
import { moveAnnouncement } from './moveAnnouncement';
import styles from './MoveAnnouncer.module.css';

/**
 * The polite live region for play. A sighted player sees the result of a tap on the glass. This
 * region speaks the same result: one short sentence for each move.
 */
export function MoveAnnouncer() {
  const [message, setMessage] = useState({ id: 0, text: '' });

  useEffect(
    () =>
      useGameStore.subscribe((next, prev) => {
        const text = moveAnnouncement(prev, next);
        if (text !== null) setMessage(({ id }) => ({ id: id + 1, text }));
      }),
    [],
  );

  return (
    <div className={styles.announcer} aria-live="polite" aria-atomic="true">
      {/* A new key replaces the node, so a screen reader also speaks the same sentence twice. */}
      <span key={message.id}>{message.text}</span>
    </div>
  );
}
