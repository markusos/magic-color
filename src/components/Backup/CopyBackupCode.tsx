import { useEffect, useRef, useState } from 'react';
import { useGameStore } from '../../store/gameStore';
import { hasProgress } from '../../store/progressStats';
import styles from './Backup.module.css';

/**
 * The button that copies the backup code, with its status line. When the browser denies the clipboard,
 * the code shows in a selected field, and the player copies it by hand.
 */
export function CopyBackupCode() {
  const empty = useGameStore((s) => !hasProgress(s.campaignStats()));
  const backupCode = useGameStore((s) => s.backupCode);
  const [status, setStatus] = useState('');
  const [codeToCopy, setCodeToCopy] = useState<string | null>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const statusLine = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    if (codeToCopy === null) return;
    field.current?.focus(); // iOS selects only in a focused field
    field.current?.select();
  }, [codeToCopy]);

  // On a small screen the answer can land below the edge.
  useEffect(() => {
    if (status) (field.current ?? statusLine.current)?.scrollIntoView({ block: 'nearest' });
  }, [status]);

  const onCopy = async () => {
    const code = backupCode();
    try {
      await navigator.clipboard.writeText(code);
      setCodeToCopy(null);
      setStatus('Backup code copied.');
    } catch {
      setCodeToCopy(code);
      setStatus('Copy the code below.');
    }
  };

  return (
    <div className={styles.stack}>
      <button className={styles.button} onClick={() => void onCopy()} disabled={empty}>
        Copy backup code
      </button>
      {empty && <p className={styles.text}>Nothing to back up yet.</p>}
      <p ref={statusLine} className={styles.status} role="status">
        {status}
      </p>
      {codeToCopy !== null && (
        <textarea
          ref={field}
          className={styles.code}
          aria-label="Your backup code"
          rows={4}
          readOnly
          value={codeToCopy}
          onFocus={(e) => e.target.select()}
        />
      )}
    </div>
  );
}
