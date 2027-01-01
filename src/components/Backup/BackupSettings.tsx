import { useEffect, useId, useRef, useState } from 'react';
import { CopyBackupCode } from './CopyBackupCode';
import { RestoreBackup } from './RestoreBackup';
import styles from './Backup.module.css';

/**
 * The "Progress backup" group in Settings. With `restoreOpen` it starts with the restore field open and
 * scrolled into view. The keyboard stays closed, because the player has not chosen the field yet.
 */
export function BackupSettings({ restoreOpen }: { restoreOpen: boolean }) {
  const [open, setOpen] = useState(restoreOpen);
  const [tapped, setTapped] = useState(false);
  const titleId = useId();
  const panelId = useId();
  const group = useRef<HTMLElement>(null);

  // Focus scrolls the group into view, and a screen reader starts there.
  useEffect(() => {
    if (restoreOpen) group.current?.focus();
  }, [restoreOpen]);

  return (
    <section ref={group} className={styles.group} aria-labelledby={titleId} tabIndex={-1}>
      <h2 id={titleId} className={styles.title}>
        Progress backup
      </h2>
      <p className={styles.text}>
        Copy a code that holds your levels, stars and daily results. Keep it in a safe place.
      </p>
      <CopyBackupCode />
      <button
        className={styles.button}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => {
          setOpen(!open);
          setTapped(true);
        }}
      >
        Restore from a code
      </button>
      {open && (
        <div id={panelId}>
          <RestoreBackup focusField={tapped} />
        </div>
      )}
    </section>
  );
}
