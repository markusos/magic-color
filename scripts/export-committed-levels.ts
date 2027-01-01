/**
 * Write the committed campaign to `target/committed-levels` for the native `verify` binary. The gate
 * and the bake run this step before `verify`.
 */
import { BAKED_LEVELS } from '../src/game/levels.data';
import { COMMITTED_LEVELS_DIR, readGoldenLines, writeVerifyInput } from './committedLevels';

writeVerifyInput(COMMITTED_LEVELS_DIR, BAKED_LEVELS, readGoldenLines());
console.log(`wrote ${BAKED_LEVELS.length} committed levels to ${COMMITTED_LEVELS_DIR}`);
