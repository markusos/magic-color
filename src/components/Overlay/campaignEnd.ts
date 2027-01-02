import { CAMPAIGN_LENGTH, CHAPTER_LEN } from '../../game/progression';
import type { GameStore } from '../../store/gameStore';

/** What the win panel adds when the win ends a part of the campaign. */
export interface CampaignEnd {
  finale: boolean;
  title: string;
  line: string;
}

/**
 * The summary after a win on the last level of a chapter, or the finale on the last level of all. Else
 * null. Each level of the chapter (or of the campaign) needs a star: an admin unlock can leave gaps, and
 * then the normal win panel shows. A replay shows the same again, because nothing is stored.
 */
export function campaignEnd({ status, mode, level, campaignStats }: GameStore): CampaignEnd | null {
  if (status !== 'won' || mode !== 'campaign' || level % CHAPTER_LEN !== 0) return null;
  const { levelsCompleted, campaignLength, totalStars, maxStars, chapters } = campaignStats();
  if (level === CAMPAIGN_LENGTH) {
    if (levelsCompleted < campaignLength) return null;
    return {
      finale: true,
      title: 'Campaign complete!',
      line: `All ${campaignLength} levels solved · ${totalStars} of ${maxStars} stars`,
    };
  }
  const number = level / CHAPTER_LEN;
  const chapter = chapters[number - 1]; // none past the campaign, where an admin can play
  if (!chapter || chapter.completed < chapter.total) return null;
  const { stars, threeStarCount } = chapter;
  return {
    finale: false,
    title: `Chapter ${number} complete`,
    line: `${stars} of ${chapter.maxStars} stars · ${threeStarCount} ${threeStarCount === 1 ? 'level' : 'levels'} with 3 stars`,
  };
}
