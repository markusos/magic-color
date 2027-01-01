import { useEffect, type ReactNode } from 'react';
import styles from './Notice.module.css';

/** Long enough to read a short message twice. */
const NOTICE_MS = 5000;

/**
 * A short message above the toolbar. A screen reader speaks it, it takes no focus, and it goes away by
 * itself. `onDone` must clear the state that shows it. Pass a stable function: a new one starts the
 * time again.
 */
export function Notice({
  tone = 'plain',
  onDone,
  children,
}: {
  tone?: 'plain' | 'problem';
  onDone: () => void;
  children: ReactNode;
}) {
  useEffect(() => {
    const timer = setTimeout(onDone, NOTICE_MS);
    return () => clearTimeout(timer);
  }, [onDone]);

  return (
    <p className={styles.notice} data-tone={tone} role="status">
      {children}
    </p>
  );
}
