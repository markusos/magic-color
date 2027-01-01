import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { type DecodedBackup, decodeBackup } from '../../store/backup';
import type { WriteOutcome } from '../../store/campaign';
import { useGameStore } from '../../store/gameStore';
import { aggregateProgress, type CampaignStats } from '../../store/progressStats';
import styles from './Backup.module.css';

const CODE_ERROR: Record<Exclude<DecodedBackup['kind'], 'ok'>, string> = {
  'not-a-code': 'This is not a Magic Color backup code.',
  incomplete: 'This code is not complete. Copy it again.',
  newer: 'This code comes from a newer version. Update the app and try again.',
};

const RESTORE_ERROR: Record<Exclude<WriteOutcome, 'saved'>, string> = {
  memory: 'Restored for now, but this browser could not save it.',
  dropped: 'Progress was reset in another tab. Try again.',
};

const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`;

const summary = ({ current, totalStars, dailiesSolved }: CampaignStats) =>
  `level ${current}, ${count(totalStars, 'star')}, ${count(dailiesSolved, 'daily board')}.`;

/**
 * The restore field. It shows what the code and this device hold before the player decides. The code
 * stays in the field after a restore, because a Start Over in another tab asks for a second tap.
 *
 * `focusField` puts the cursor in the field at once, which opens the keyboard on a phone.
 */
export function RestoreBackup({ focusField }: { focusField: boolean }) {
  const restoreProgress = useGameStore((s) => s.restoreProgress);
  const device = useGameStore((s) => summary(s.campaignStats()));
  const [text, setText] = useState('');
  const [outcome, setOutcome] = useState<WriteOutcome | null>(null);
  const decoded = useMemo(() => (text.trim() === '' ? null : decodeBackup(text)), [text]);
  const field = useRef<HTMLTextAreaElement>(null);
  const answer = useRef<HTMLDivElement>(null);
  const fieldId = useId();
  const noteId = useId();

  useEffect(() => {
    if (!focusField) return;
    field.current?.focus();
    field.current?.scrollIntoView({ block: 'nearest' }); // focus alone can stop at the first line
  }, [focusField]);

  // On a small screen the answer can land below the edge.
  useEffect(() => {
    if (outcome) answer.current?.scrollIntoView({ block: 'nearest' });
  }, [outcome]);

  let error: string | null = null;
  if (decoded && decoded.kind !== 'ok') error = CODE_ERROR[decoded.kind];
  else if (outcome && outcome !== 'saved') error = RESTORE_ERROR[outcome];

  return (
    <div className={styles.stack}>
      <label className={styles.label} htmlFor={fieldId}>
        Backup code
      </label>
      <textarea
        ref={field}
        id={fieldId}
        className={styles.code}
        rows={4}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setOutcome(null);
        }}
        aria-invalid={decoded !== null && decoded.kind !== 'ok'}
        aria-describedby={error ? noteId : undefined}
        autoCapitalize="none"
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
      />
      {decoded?.kind === 'ok' && (
        <>
          <p className={styles.preview}>
            Code: {summary(aggregateProgress(decoded.backup))}
            <br />
            This device: {device}
          </p>
          <p className={styles.text}>
            Restore adds the code to this device. It removes nothing. You cannot undo this.
          </p>
          <button className={styles.primary} onClick={() => setOutcome(restoreProgress(decoded.backup))}>
            Restore
          </button>
        </>
      )}
      <div ref={answer}>
        {error && (
          <p id={noteId} className={styles.error} role="alert">
            {error}
          </p>
        )}
        <p className={styles.status} role="status">
          {outcome === 'saved' ? 'Progress restored.' : ''}
        </p>
      </div>
    </div>
  );
}
