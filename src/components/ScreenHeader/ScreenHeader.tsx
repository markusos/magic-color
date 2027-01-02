import { ChevronLeft } from 'lucide-react';
import corner from '../CornerButton.module.css';
import { leaveFor } from '../leaveFor';
import styles from './ScreenHeader.module.css';

/** The top of a screen that opens from Home: its title, and the way back. */
export function ScreenHeader({ title }: { title: string }) {
  return (
    <header className={styles.header}>
      <button
        className={`${corner.button} ${corner.left}`}
        onClick={() => leaveFor('home')}
        aria-label="Back"
      >
        <ChevronLeft size={26} strokeWidth={2} aria-hidden />
      </button>
      <h1 className={styles.title}>{title}</h1>
    </header>
  );
}
