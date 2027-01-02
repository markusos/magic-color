/**
 * Recompute the star cutoffs of the committed levels with the current core (`npm run levels:recheck`).
 * The boards do not change. Run it after a change to the rules or the solver, when `baked.test.ts`
 * reports an old `LEVELS_CHECKED_VERSION`.
 *
 * Usage: npm run levels:recheck [-- from to]
 *
 * A range checks only these levels and keeps the result in `target/recheck/`. The committed files
 * change only when the results cover each level, so several short runs do the same as one long run.
 */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { BAKED_LEVELS } from '../src/game/levels.data';
import { COMMITTED_LEVELS_DIR } from './committedLevels';
import { resultsDir } from './recheckResult';
import { runSteps, script } from './steps';

const [from = '1', to = String(BAKED_LEVELS.length)] = process.argv.slice(2);
const dir = resultsDir();
mkdirSync(dir, { recursive: true });

runSteps(`rechecking levels ${from} to ${to}`, [
  script('export the committed levels', 'export-committed-levels.ts'),
  {
    name: 'build the recheck tool (release)',
    cmd: 'cargo',
    args: ['build', '--release', '--bin', 'recheck'],
  },
  {
    name: 'recheck',
    cmd: './target/release/recheck',
    args: [COMMITTED_LEVELS_DIR, join(dir, `${from}-${to}.json`), from, to],
  },
  script('update the committed levels', 'apply-recheck.ts'),
  script('emit levels.provenance.ts', 'emit-provenance.ts'),
]);
