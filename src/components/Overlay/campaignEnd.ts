import { CAMPAIGN_LENGTH } from '../../game/progression';
import type { GameStore } from '../../store/gameStore';

/** What the win panel adds when the win ends a part of the campaign. */
export interface CampaignEnd {
  finale: boolean;
  title: string;
  line: string;
}

/**
 * The finale after a win on the last level, else null. Each level needs a star: an admin unlock can leave
 * gaps, and then the normal win panel shows. A replay shows the finale again, because nothing is stored.
 */
export function campaignEnd({ status, mode, level, campaignStats }: GameStore): CampaignEnd | null {
  if (status !== 'won' || mode !== 'campaign' || level !== CAMPAIGN_LENGTH) return null;
  const { levelsCompleted, campaignLength, totalStars, maxStars } = campaignStats();
  if (levelsCompleted < campaignLength) return null;
  return {
    finale: true,
    title: 'Campaign complete!',
    line: `All ${campaignLength} levels solved · ${totalStars} of ${maxStars} stars`,
  };
}
