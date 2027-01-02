/**
 * Source hash behind the star cutoffs of the committed levels: the rules and the solver, plus the
 * recheck tool. `npm run levels:recheck` stamps it into `levels.meta.ts` as `LEVELS_CHECKED_VERSION`,
 * and `baked.test.ts` fails when these sources changed without a recheck. The wasm boundary and the
 * other native tools cannot change a cutoff, so they do not count.
 */
import { filesUnder, hashFiles } from './sourceHash';

export function levelsSources(): string[] {
  return [
    ...filesUnder('core/src', ['core/src/bin/', 'core/src/wasm.rs']),
    'core/src/bin/recheck.rs',
    'core/src/bin/shared/level_file.rs',
  ];
}

export function currentLevelsVersion(): string {
  return hashFiles(levelsSources());
}
