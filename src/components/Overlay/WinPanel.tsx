/**
 * The win panel's contents: the rating, the praise line, the "new best" flourish, the score readout
 * and whichever action the mode offers — Next Level, Next Board, or the daily's Share button with a way
 * out (Home, or the calendar after a past day). The end of a chapter or of the campaign adds its own title
 * below the score (see `campaignEnd`).
 *
 * Split from {@link Overlay}, which now owns only what BOTH end states share (visibility and the
 * score). Nearly all of the former file's weight — the three confetti tiers, the praise ladder, the
 * share button — was win-specific and had nothing to do with the dead-end alert it sat next to.
 */
import { motion } from 'framer-motion';
import { CalendarDays, Check, Home, Share, Trophy } from 'lucide-react';
import { type GameMode, useGameStore } from '../../store/gameStore';
import { dailyShareText } from '../../game/daily';
import { navigate, type Screen } from '../../useHashRoute';
import type { Stars as StarCount } from '../../game/stars';
import { ignoreTaps } from '../ignoreTaps';
import { Stars } from '../Stars/Stars';
import { Confetti } from '../Confetti/Confetti';
import { useShare } from '../useShare';
import type { CampaignEnd } from './campaignEnd';
import modal from '../Modal.module.css';
import styles from './Overlay.module.css';

/**
 * Go to another screen. The panel goes away at once, without its exit animation, so a second tap would
 * press what is at the same place on the new screen.
 */
function leaveFor(screen: Screen) {
  navigate(screen);
  ignoreTaps(); // not in an effect: the cleanup of this panel would end it at once
}

export function WinPanel({
  mode,
  stars,
  score,
  optimal,
  lastLevel,
  ending,
  titleId,
}: {
  mode: GameMode;
  stars: StarCount;
  score: number;
  optimal: number;
  /** Whether the campaign has no level after this one. */
  lastLevel: boolean;
  ending: CampaignEnd | null;
  titleId: string;
}) {
  const newBest = useGameStore((s) => s.newBest);
  const nextLevel = useGameStore((s) => s.nextLevel);
  const endlessStreak = useGameStore((s) => s.endlessStreak);
  const dailyKey = useGameStore((s) => s.dailyKey);
  const dailyLate = useGameStore((s) => s.dailyLate);
  const dailyStreak = useGameStore((s) => s.dailyStreak);
  const { share, copied, failureText } = useShare();

  const endless = mode === 'endless';
  const daily = mode === 'daily';
  const praise = daily
    ? 'Daily Complete!'
    : endless
      ? `Streak ${endlessStreak}!`
      : stars === 3
        ? 'Perfect!'
        : stars === 2
          ? 'Nicely done!'
          : 'Level Complete!';

  const onShare = () => {
    if (!dailyKey) return;
    // No `url`: the text already ends with the address.
    void share({ title: 'Magic Color', text: dailyShareText(dailyKey, { stars, moves: score }) });
  };

  return (
    <>
      {/* A grand confetti burst crowns a flawless (3★) clear; a 2★ clear gets a small handful; a 1★
          scrape gets a sad little puff. The finale always gets the grand one. Suppressed under reduced-motion inside the component itself. */}
      {(stars === 3 || ending?.finale) && <Confetti variant="grand" />}
      {stars === 2 && !ending?.finale && <Confetti variant="subtle" />}
      {stars === 1 && !ending?.finale && <Confetti variant="meager" />}
      <motion.div
        className={styles.starsRow}
        initial={{ scale: 0.6, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ type: 'spring', stiffness: 360, damping: 18, delay: 0.1 }}
      >
        <Stars value={stars} size={48} />
      </motion.div>
      {ending ? (
        <p className={styles.win}>{praise}</p>
      ) : (
        <h2 className={styles.win} id={titleId}>
          {praise}
        </h2>
      )}
      {/* Beating a prior best is the "beat my score" moment — campaign only (live boards keep no
          per-level record). */}
      {newBest && (
        <motion.p
          className={styles.newBest}
          initial={{ scale: 0.7, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ type: 'spring', stiffness: 360, damping: 16, delay: 0.25 }}
        >
          <Trophy size={16} strokeWidth={2.5} aria-hidden />
          New best!
        </motion.p>
      )}
      {/* Score feedback: what you spent vs. the near-optimal target. */}
      <p className={styles.score}>
        {score} {score === 1 ? 'move' : 'moves'} · optimal {optimal}
      </p>
      {ending && (
        <>
          <h2 className={styles.endTitle} id={titleId}>
            {ending.title}
          </h2>
          {/* A number stays with its word ("20 levels"), and no line starts with the dot. */}
          <p className={styles.sub}>{ending.line.replace(/(\d) | (?=·)/g, '$1\u00a0')}</p>
        </>
      )}
      {ending?.finale ? (
        <div className={styles.actions}>
          <button className={modal.primary} onClick={nextLevel}>
            Play Random
          </button>
          <button className={styles.secondary} onClick={() => leaveFor('home')}>
            <Home size={18} strokeWidth={2} aria-hidden />
            Home
          </button>
        </div>
      ) : daily ? (
        <div className={styles.actions}>
          {/* A past day does not change the streak, and the player came from the calendar. */}
          {!dailyLate && dailyStreak > 0 && (
            <p className={styles.sub}>
              {dailyStreak} day{dailyStreak === 1 ? '' : 's'} in a row
            </p>
          )}
          <button className={modal.primary} onClick={onShare}>
            {copied ? (
              <>
                <Check size={18} strokeWidth={2} aria-hidden />
                Copied!
              </>
            ) : (
              <>
                <Share size={18} strokeWidth={2} aria-hidden />
                Share Result
              </>
            )}
          </button>
          {dailyLate ? (
            <button className={styles.secondary} onClick={() => leaveFor('daily')}>
              <CalendarDays size={18} strokeWidth={2} aria-hidden />
              Calendar
            </button>
          ) : (
            <button className={styles.secondary} onClick={() => leaveFor('home')}>
              <Home size={18} strokeWidth={2} aria-hidden />
              Home
            </button>
          )}
          <p className={styles.shareStatus} role="status">
            {failureText}
          </p>
        </div>
      ) : (
        <button className={`${modal.primary} ${styles.onlyButton}`} onClick={nextLevel}>
          {endless ? 'Next Board' : lastLevel ? 'Play Random' : 'Next Level'}
        </button>
      )}
    </>
  );
}
