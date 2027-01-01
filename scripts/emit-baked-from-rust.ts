/**
 * Compare a bake folder (`bake --out DIR`) with the committed levels, or replace them with it.
 *
 * Without `--replace-boards` it writes nothing. It fails if a board differs, because a new board makes
 * the stars and best scores of its players wrong. With the flag it commits the new boards and names the
 * current core as their origin (`GENERATOR_VERSION`). The new boards then need a recheck, which
 * `exe/levels --replace-boards` runs next.
 *
 * Usage: npx tsx scripts/emit-baked-from-rust.ts <bake-out-dir> [--replace-boards]
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BAKED_LEVELS } from '../src/game/levels.data';
import type { GoldenLine } from './committedLevels';
import { changedBoards, type Level, type Provenance, writeLevelFiles } from './levelFiles';
import { currentLevelsVersion } from './levelVersion';

const args = process.argv.slice(2);
const replace = args.includes('--replace-boards');
const dir = args.find((arg) => !arg.startsWith('--'));
if (!dir) {
  console.error('usage: npx tsx scripts/emit-baked-from-rust.ts <bake-out-dir> [--replace-boards]');
  process.exit(2);
}

const read = (name: string): unknown => JSON.parse(readFileSync(join(dir, name), 'utf8'));
const levels = read('levels.json') as Level[];
const changed = changedBoards(BAKED_LEVELS, levels);

if (!replace && changed.length > 0) {
  console.error(
    `The bake in ${dir} has other boards for ${changed.length} levels (${changed.join(', ')}). ` +
      'No file was changed. The stars and best scores of the players belong to the committed boards. ' +
      'To replace these boards, run `exe/levels --replace-boards`. ' +
      'To update only the star cutoffs, run `npm run levels:recheck`.',
  );
  process.exit(1);
}
if (!replace) {
  console.log(`The bake in ${dir} has the committed boards. No file was changed.`);
} else {
  const baked = read('provenance.json') as Provenance;
  const version = currentLevelsVersion();
  writeLevelFiles({
    levels,
    golden: read('golden-lines.json') as GoldenLine[],
    provenance: { version, count: baked.count, perShape: baked.perShape, levels: baked.levels },
    checkedVersion: '', // the recheck writes it
  });
  console.log(`Replaced the levels (${changed.length} new boards, version ${version}) from ${dir}.`);
}
