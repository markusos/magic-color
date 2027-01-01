import { useEffect, useId, type ReactNode, type RefObject } from 'react';
import { motion } from 'framer-motion';
import { mechanicsOnBoard } from '../../game/mechanics';
import type { Mechanic } from '../../game/types';
import { useGameStore } from '../../store/gameStore';
import { knownMechanics, useOnboarding } from '../../store/onboarding';
import { MECHANIC_INFO } from '../mechanicInfo';
import { Modal } from '../Modal';
import modal from '../Modal.module.css';
import styles from './MechanicCard.module.css';

/**
 * The card that explains a mechanic when the player first meets it, in each mode. One card covers all
 * the mechanics on the board that the player does not know yet. It sits above the board like the win
 * panel. Only the player's own answer records them as seen: a new board behind the card does not.
 */
export function MechanicCard({ boardRef }: { boardRef?: RefObject<HTMLElement | null> }) {
  // The opening board: a pour can reveal the last hidden cell of the board in play.
  const hidden = useGameStore((s) => s.initialHidden);
  const funnels = useGameStore((s) => s.initialFunnels);
  const ice = useGameStore((s) => s.initialIce);
  const ready = useGameStore((s) => !s.loading && s.status === 'playing');
  const stars = useGameStore((s) => s.levelStars);
  const seen = useOnboarding((s) => s.seenMechanics);
  const markSeen = useOnboarding((s) => s.markSeen);
  const titleId = useId();

  const known = knownMechanics(stars, seen);
  const unknown = mechanicsOnBoard({ hidden, funnels, ice }).filter((m) => !known.includes(m));
  const [first, ...others] = unknown;
  const open = ready && first !== undefined;
  useIgnoreEarlyTaps(open);
  const dismiss = () => markSeen(unknown);
  const gotIt = (
    <button className={`${modal.primary} ${styles.gotIt}`} onClick={dismiss}>
      Got it
    </button>
  );

  return (
    <Modal open={open} titleId={titleId} onDismiss={dismiss} fallbackFocusRef={boardRef}>
      {first !== undefined && others.length === 0 && (
        <OneMechanic mechanic={first} titleId={titleId} button={gotIt} />
      )}
      {others.length > 0 && <SeveralMechanics mechanics={unknown} titleId={titleId} button={gotIt} />}
    </Modal>
  );
}

/**
 * The second tap of a double tap on "Next Level" can land on the new card. Ignore taps for a moment after
 * the card opens. A key press sends a click with `detail` 0, and it works at once.
 */
function useIgnoreEarlyTaps(open: boolean) {
  useEffect(() => {
    if (!open) return;
    const ignore = (event: MouseEvent) => {
      if (event.detail === 0) return;
      event.preventDefault(); // a press would take the focus from the button
      event.stopPropagation();
    };
    const types = ['mousedown', 'click'] as const;
    const stop = () => types.forEach((type) => document.removeEventListener(type, ignore, true));
    types.forEach((type) => document.addEventListener(type, ignore, true));
    const timer = setTimeout(stop, 400);
    return () => {
      clearTimeout(timer);
      stop();
    };
  }, [open]);
}

/** The text scrolls when the screen is too short for it, and the button below it stays visible. */
function CardLayout({
  heading,
  button,
  children,
}: {
  heading?: ReactNode;
  button: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className={styles.card}>
      {heading}
      {/* The button is inside the part that scrolls, so the arrow keys scroll it while the button has focus. */}
      <div className={styles.scroll}>
        {children}
        <div className={styles.footer}>{button}</div>
      </div>
    </div>
  );
}

function OneMechanic({
  mechanic,
  titleId,
  button,
}: {
  mechanic: Mechanic;
  titleId: string;
  button: ReactNode;
}) {
  const { title, blurb, Icon } = MECHANIC_INFO[mechanic];
  return (
    <CardLayout button={button}>
      <motion.div
        className={styles.badge}
        initial={{ scale: 0.5, rotate: -12, opacity: 0 }}
        animate={{ scale: 1, rotate: 0, opacity: 1 }}
        transition={{ type: 'spring', stiffness: 340, damping: 16, delay: 0.1 }}
      >
        <Icon size={34} strokeWidth={2} aria-hidden />
      </motion.div>
      <p className={styles.eyebrow}>New mechanic</p>
      <h2 className={styles.title} id={titleId}>
        {title}
      </h2>
      <p className={styles.blurb}>{blurb}</p>
    </CardLayout>
  );
}

function SeveralMechanics({
  mechanics,
  titleId,
  button,
}: {
  mechanics: readonly Mechanic[];
  titleId: string;
  button: ReactNode;
}) {
  const heading = (
    <h2 className={styles.title} id={titleId}>
      New on this board
    </h2>
  );
  return (
    <CardLayout heading={heading} button={button}>
      <ul className={styles.list}>
        {mechanics.map((mechanic) => {
          const { title, blurb, Icon } = MECHANIC_INFO[mechanic];
          return (
            <li key={mechanic} className={styles.row}>
              <span className={styles.icon}>
                <Icon size={20} strokeWidth={2} aria-hidden />
              </span>
              <div>
                <h3 className={styles.name}>{title}</h3>
                <p className={styles.rowBlurb}>{blurb}</p>
              </div>
            </li>
          );
        })}
      </ul>
    </CardLayout>
  );
}
