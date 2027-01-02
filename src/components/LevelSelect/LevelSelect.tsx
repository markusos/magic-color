import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { chapterName } from '../../game/chapters';
import { CHAPTER_LEN } from '../../game/progression';
import { useGameStore } from '../../store/gameStore';
import { navigate } from '../../useHashRoute';
import { leaveFor } from '../leaveFor';
import { Stars } from '../Stars/Stars';
import corner from '../CornerButton.module.css';
import styles from './LevelSelect.module.css';

/** One page = one chapter. Levels never run past the baked campaign, so this is always a full chapter. */
const PAGE_SIZE = CHAPTER_LEN;

/**
 * Level selector: one chapter per page (its levels with the chapter's short name), each level
 * showing its best star rating. Tapping a level replays it. Chevrons page between chapters; opens on
 * the chapter holding the player's frontier. The grid never extends past the last campaign level —
 * the post-campaign random mode lives elsewhere and doesn't unlock or save levels.
 *
 * With `below3`, one list across all chapters shows the solved levels that can still earn a star. This
 * filter has its own address, so a reload and the Back button of the browser keep it.
 */
export function LevelSelect({ below3 = false }: { below3?: boolean }) {
  const furthest = useGameStore((s) => s.furthest);
  const current = useGameStore((s) => s.level);
  const levelStars = useGameStore((s) => s.levelStars);
  const loadLevel = useGameStore((s) => s.loadLevel);

  const pageCount = Math.max(1, Math.ceil(furthest / PAGE_SIZE));
  // 0-indexed; page === chapter index. Default to the chapter that contains the frontier.
  const [page, setPage] = useState(() => Math.floor((furthest - 1) / PAGE_SIZE));
  const gridRef = useRef<HTMLDivElement>(null);

  const start = page * PAGE_SIZE + 1;
  const end = Math.min(furthest, start + PAGE_SIZE - 1);
  const unlocked = Array.from({ length: furthest }, (_, i) => i + 1);
  // With nothing solved there is nothing to filter, also at the address of the filter.
  const canFilter = unlocked.some((level) => levelStars[level] !== undefined);
  const filtered = below3 && canFilter;
  const levels = filtered
    ? unlocked.filter((level) => (levelStars[level] ?? 3) < 3)
    : unlocked.slice(start - 1, end);

  // Jump the scroll back to the top whenever the list changes.
  useEffect(() => {
    gridRef.current?.scrollTo(0, 0);
  }, [page, filtered]);

  const play = (level: number) => {
    loadLevel(level);
    navigate('play');
  };

  return (
    <div className={styles.screen}>
      <header className={styles.header}>
        <button
          className={`${corner.button} ${corner.left}`}
          onClick={() => leaveFor('home')}
          aria-label="Back"
        >
          <ChevronLeft size={26} strokeWidth={2} aria-hidden />
        </button>
        <h1 className={styles.title}>
          {filtered
            ? `${levels.length} ${levels.length === 1 ? 'level' : 'levels'} below 3 stars`
            : chapterName(page)}
        </h1>
        {/* `end` is the last UNLOCKED level on this page, not the chapter's last: the frontier page
            is usually partial, and naming the full span above 7 tiles just reads as a bug. */}
        {!filtered && (
          <span className={styles.subtitle}>
            Chapter {page + 1} · Levels {start}–{end}
          </span>
        )}
      </header>

      {canFilter && (
        <button
          className={styles.filter}
          aria-pressed={filtered}
          onClick={() => navigate(filtered ? 'levels' : 'levels/below-3')}
        >
          Below 3 stars
        </button>
      )}
      {filtered && levels.length === 0 && <p className={styles.empty}>Every solved level has 3 stars.</p>}

      <div className={styles.grid} ref={gridRef}>
        {levels.map((level) => {
          const stars = levelStars[level] ?? 0;
          return (
            <button
              key={level}
              className={`${styles.cell} ${level === current ? styles.active : ''}`}
              onClick={() => play(level)}
            >
              <span className={styles.num}>{level}</span>
              <Stars value={stars} size={13} />
            </button>
          );
        })}
      </div>

      {!filtered && pageCount > 1 && (
        <div className={styles.pager}>
          <button
            className={styles.pageBtn}
            onClick={() => setPage((p) => Math.max(0, p - 1))}
            disabled={page === 0}
            aria-label="Previous chapter"
          >
            <ChevronLeft size={20} strokeWidth={2} aria-hidden />
          </button>
          <span className={styles.range}>
            {page + 1} / {pageCount}
          </span>
          <button
            className={styles.pageBtn}
            onClick={() => setPage((p) => Math.min(pageCount - 1, p + 1))}
            disabled={page >= pageCount - 1}
            aria-label="Next chapter"
          >
            <ChevronRight size={20} strokeWidth={2} aria-hidden />
          </button>
        </div>
      )}
    </div>
  );
}
