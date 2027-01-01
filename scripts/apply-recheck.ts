/** Write the results of `npm run levels:recheck` to the committed files, once they cover each level. */
import { BAKED_LEVELS } from '../src/game/levels.data';
import { readGoldenLines } from './committedLevels';
import { readProvenance, writeLevelFiles } from './levelFiles';
import { currentLevelsVersion } from './levelVersion';
import { applyRecheck, describeChanges, readResults, uncheckedLevels } from './recheckResult';

const checked = readResults();
const missing = uncheckedLevels(BAKED_LEVELS, checked);
if (missing.length > 0) {
  console.log(
    `${missing.length} levels still need a recheck, the first is ${missing[0]}. No file was changed.`,
  );
} else {
  const provenance = readProvenance();
  const next = applyRecheck(
    { levels: BAKED_LEVELS, golden: readGoldenLines(), provenance },
    checked,
    currentLevelsVersion(),
  );
  writeLevelFiles(next);
  const changes = describeChanges(provenance, next.provenance);
  console.log(changes.length > 0 ? changes.join('\n') : 'No star cutoff changed.');
  console.log(`stamped ${next.levels.length} levels with LEVELS_CHECKED_VERSION ${next.checkedVersion}`);
}
