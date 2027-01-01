/**
 * Bake the campaign levels — the shared module behind both `exe/levels` and `npm run build:levels`
 * (mirroring how `exe/test` / `npm run check` share `scripts/check.ts`).
 *
 * The bake is fully seeded, so the same core always gives the same boards. Another core can choose
 * other boards: the bake ranks its candidates by their optimum, so a solver fix is enough. Players have
 * stars and best scores on the committed boards. So by default this pipeline only compares, and it
 * fails if a board is different. `--replace-boards` commits the new boards, then also rechecks and
 * archives them.
 *
 * To update the star cutoffs of the committed boards, run `npm run levels:recheck` and not this.
 */
import { COMMITTED_LEVELS_DIR } from './committedLevels';
import { runSteps, script, type Step } from './steps';

const replace = process.argv.includes('--replace-boards');

const replaceSteps: Step[] = [
  script('recheck the new levels', 'recheck.ts'),
  script('export the committed levels', 'export-committed-levels.ts'),
  { name: 'verify them', cmd: './target/release/verify', args: [COMMITTED_LEVELS_DIR] },
  // Last, so that a bad bake never enters the history.
  script('archive provenance report', 'archive-report.ts'),
];

runSteps('baking levels', [
  { name: 'build the native tools (release)', cmd: 'cargo', args: ['build', '--release'] },
  { name: 'bake → ./bake-out', cmd: './target/release/bake', args: ['--out', 'bake-out'] },
  script(
    replace ? 'replace the committed levels' : 'compare with the committed boards',
    'emit-baked-from-rust.ts',
    'bake-out',
    ...(replace ? ['--replace-boards'] : []),
  ),
  ...(replace ? replaceSteps : []),
]);
