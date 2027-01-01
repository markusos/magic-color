import { useEffect } from 'react';
import { CalendarDays, Check, Flame, Settings as SettingsIcon, Share } from 'lucide-react';
import { useGameStore } from '../../store/gameStore';
import { navigate } from '../../useHashRoute';
import { GAME_URL } from '../../game/daily';
import { isStandaloneDisplay } from '../../install/installState';
import { hasProgress } from '../../store/progressStats';
import { InstallBanner } from '../InstallBanner/InstallBanner';
import { PatternNudge } from '../PatternNudge/PatternNudge';
import { useShare } from '../useShare';
import corner from '../CornerButton.module.css';
import styles from './Home.module.css';

/**
 * Start screen: resume the campaign (Continue / Play) — or, once the campaign is cleared, jump
 * straight into the post-campaign "Play Random" mode — plus the level selector and a Settings cog.
 * Difficulty is driven by the level number now (no tier selector).
 */
export function Home() {
  const furthest = useGameStore((s) => s.furthest);
  const continueCampaign = useGameStore((s) => s.continueCampaign);
  const playRandom = useGameStore((s) => s.playRandom);
  const playDaily = useGameStore((s) => s.playDaily);
  const dailyStreak = useGameStore((s) => s.dailyStreak);
  const dailyDone = useGameStore((s) => s.dailyResult !== null);
  const campaignComplete = useGameStore((s) => s.campaignComplete);
  const refreshDaily = useGameStore((s) => s.refreshDaily);
  const fresh = furthest <= 1;
  // A player on level 1 can have daily wins, and Stats shows them.
  const started = useGameStore((s) => hasProgress(s.campaignStats()));
  // A Home Screen app that starts empty may belong to a player with progress in the browser.
  const offerRestore = !started && isStandaloneDisplay();
  const { share, copied, failureText } = useShare();

  // The daily rolls over at 00:00 UTC, and an installed PWA can sit on this screen right through it —
  // so re-read the stored result whenever Home is shown, rather than trusting the snapshot the store
  // took at boot. Without this the card keeps claiming today is solved (and hides the streak flame)
  // on the strength of yesterday's play.
  useEffect(() => {
    refreshDaily();
    const onVisible = () => {
      if (document.visibilityState === 'visible') refreshDaily();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [refreshDaily]);

  // Share the game itself. The daily result has its own button on the win panel.
  const onShare = () =>
    void share({
      title: 'Magic Color',
      text: 'Sort the colors. One tube at a time.',
      url: GAME_URL,
    });

  const onPlay = () => {
    continueCampaign();
    navigate('play');
  };

  const onPlayRandom = () => {
    playRandom();
    navigate('play');
  };

  const onPlayDaily = () => {
    playDaily();
    navigate('play');
  };

  return (
    <div className={styles.home}>
      <button
        className={`${corner.button} ${corner.left} ${styles.cornerLink}`}
        onClick={onShare}
        aria-label="Share Magic Color"
      >
        {copied ? (
          <Check size={24} strokeWidth={2} aria-hidden />
        ) : (
          <Share size={24} strokeWidth={2} aria-hidden />
        )}
      </button>
      <p className={styles.shareStatus} role="status">
        {copied ? 'Copied!' : failureText}
      </p>

      <button
        className={`${corner.button} ${corner.right} ${styles.cornerLink}`}
        onClick={() => navigate('settings')}
        aria-label="Settings"
      >
        <SettingsIcon size={24} strokeWidth={2} aria-hidden />
      </button>

      <div className={styles.scroll}>
        <div className={styles.content}>
          <h1 className={styles.title}>Magic Color</h1>
          <p className={styles.tagline}>Sort the colors. One tube at a time.</p>

          <div className={styles.actions}>
            {/* Once the campaign is cleared, the primary action becomes "Play Random" — the campaign
            no longer continues past the baked levels. */}
            {campaignComplete ? (
              <button className={styles.primary} onClick={onPlayRandom}>
                Play Random
              </button>
            ) : (
              <button className={styles.primary} onClick={onPlay}>
                {fresh ? 'Play' : `Continue · Level ${furthest}`}
              </button>
            )}
            {/* The daily challenge is independent of campaign progress — always available. */}
            <div className={styles.dailyRow}>
              <button className={styles.daily} onClick={onPlayDaily}>
                <span className={styles.dailyLabel}>Daily Challenge</span>
                {dailyDone && (
                  <span className={styles.dailyMeta} aria-label="Solved today">
                    <Check size={14} strokeWidth={2.5} aria-hidden />
                  </span>
                )}
              </button>
              <button
                className={styles.calendar}
                onClick={() => navigate('daily')}
                aria-label={dailyStreak > 0 ? `Daily calendar, ${dailyStreak} day streak` : 'Daily calendar'}
              >
                <CalendarDays size={20} strokeWidth={2} aria-hidden />
                {dailyStreak > 0 && (
                  <span className={styles.streak}>
                    <Flame size={12} strokeWidth={2.5} aria-hidden />
                    {dailyStreak}
                  </span>
                )}
              </button>
            </div>
            {/* Only meaningful once more than one level is unlocked. */}
            {!fresh && (
              <button className={styles.secondary} onClick={() => navigate('levels')}>
                Levels
              </button>
            )}
            {started && (
              <button className={styles.secondary} onClick={() => navigate('stats')}>
                Stats
              </button>
            )}
            {offerRestore && (
              <button className={styles.quiet} onClick={() => navigate('settings/restore')}>
                Restore progress
              </button>
            )}
          </div>

          <PatternNudge />
        </div>
        <InstallBanner />
      </div>
    </div>
  );
}
