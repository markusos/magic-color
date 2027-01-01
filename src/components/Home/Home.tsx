import { useEffect, useState } from 'react';
import { CalendarDays, Check, Flame, Settings as SettingsIcon, Share } from 'lucide-react';
import { useGameStore } from '../../store/gameStore';
import { navigate } from '../../useHashRoute';
import { GAME_URL } from '../../game/daily';
import { isStandaloneDisplay } from '../../install/installState';
import { shareOrCopy } from '../../share';
import { hasProgress } from '../../store/progressStats';
import { InstallBanner } from '../InstallBanner/InstallBanner';
import { PatternNudge } from '../PatternNudge/PatternNudge';
import corner from '../CornerButton.module.css';
import styles from './Home.module.css';

/**
 * Start screen: resume the campaign (Continue / Play) — or, once the campaign is cleared, jump
 * straight into the post-campaign "Play Random" mode — plus the level selector and a Settings cog.
 * Difficulty is driven by the level number now (no tier selector).
 */
export function Home() {
  const level = useGameStore((s) => s.level);
  const mode = useGameStore((s) => s.mode);
  const furthest = useGameStore((s) => s.furthest);
  const loadLevel = useGameStore((s) => s.loadLevel);
  const playRandom = useGameStore((s) => s.playRandom);
  const playDaily = useGameStore((s) => s.playDaily);
  const dailyStreak = useGameStore((s) => s.dailyStreak);
  const dailyDone = useGameStore((s) => s.dailyResult !== null);
  const campaignComplete = useGameStore((s) => s.campaignComplete);
  const refreshDaily = useGameStore((s) => s.refreshDaily);
  const fresh = furthest <= 1;
  // A Home Screen app that starts empty may belong to a player with progress in the browser.
  const offerRestore = useGameStore((s) => !hasProgress(s.campaignStats())) && isStandaloneDisplay();
  const [copied, setCopied] = useState(false);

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

  // Revert the "copied" confirmation after a moment. An effect rather than a bare timeout in the
  // handler: tapping Play inside those two seconds unmounts Home, and the cleanup cancels the
  // pending reset instead of leaving it to fire against an unmounted component.
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);

  // Share the game: the native share sheet on phones, a clipboard copy of the link elsewhere.
  const onShare = async () => {
    const outcome = await shareOrCopy({
      title: 'Magic Color',
      text: 'Sort the colors. One tube at a time.',
      url: GAME_URL,
    });
    if (outcome === 'copied') setCopied(true);
  };

  // Resume the campaign frontier. Only preserve the in-progress board when we're already in
  // campaign mode on the furthest level; otherwise (e.g. after playing the daily or a random
  // board) the mounted board belongs to a different mode and must be reloaded.
  const onPlay = () => {
    if (mode !== 'campaign' || level !== furthest) loadLevel(furthest);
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
        onClick={() => void onShare()}
        aria-label={copied ? 'Link copied' : 'Share Magic Color'}
      >
        {copied ? (
          <Check size={24} strokeWidth={2} aria-hidden />
        ) : (
          <Share size={24} strokeWidth={2} aria-hidden />
        )}
      </button>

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
            <button className={styles.daily} onClick={onPlayDaily}>
              <CalendarDays size={18} strokeWidth={2} aria-hidden />
              <span className={styles.dailyLabel}>Daily Challenge</span>
              {dailyDone ? (
                <span className={styles.dailyMeta} aria-label="Solved today">
                  <Check size={14} strokeWidth={2.5} aria-hidden />
                </span>
              ) : (
                dailyStreak > 0 && (
                  <span className={styles.dailyMeta} aria-label={`${dailyStreak} day streak`}>
                    <Flame size={14} strokeWidth={2.5} aria-hidden />
                    {dailyStreak}
                  </span>
                )
              )}
            </button>
            {/* Only meaningful once more than one level is unlocked. */}
            {!fresh && (
              <button className={styles.secondary} onClick={() => navigate('levels')}>
                Levels
              </button>
            )}
            {!fresh && (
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
