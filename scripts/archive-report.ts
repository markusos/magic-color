/**
 * Archive the just-baked provenance (`scripts/levels.provenance.json`) into `scripts/build-history/`, so
 * the report app can compare this bake with earlier ones. It writes a file only when the levels differ
 * from every archived build (see `buildHistory.ts`).
 *
 * The bake (`exe/levels`) runs it last. To run it alone: `npm run levels:archive`. Options:
 *   --force         archive even if the history already holds these levels
 *   --from <path>   archive another provenance file, for example a scratch bake
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { archiveBuild, type ProvenanceJson } from './buildHistory';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIR = join(ROOT, 'scripts/build-history');
const force = process.argv.includes('--force');
const fromIdx = process.argv.indexOf('--from');
const SRC =
  fromIdx !== -1 && process.argv[fromIdx + 1]
    ? process.argv[fromIdx + 1]!
    : join(ROOT, 'scripts/levels.provenance.json');

const json = JSON.parse(readFileSync(SRC, 'utf8')) as Partial<ProvenanceJson>;
const { version, levels } = json;
if (!version || !levels) {
  console.error(`No \`version\` or \`levels\` in ${SRC}. Run \`npm run build:levels\`.`);
  process.exit(1);
}

const { archived, file } = archiveBuild({ ...json, version, levels }, DIR, new Date(), force);
console.log(
  archived
    ? `Archived build ${version} (${levels.length} levels) → scripts/build-history/${file}`
    : `The levels did not change since scripts/build-history/${file}. Nothing to archive.`,
);
