/**
 * The build history: one provenance file in `scripts/build-history/` for each distinct set of levels.
 * The report app compares these files, so a second copy of the same levels adds nothing to it.
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

/** The part of a provenance file that the history needs. */
export interface ProvenanceJson {
  version: string;
  levels: unknown[];
}

/** `file` is the new file, or the one that already holds these levels when `archived` is false. */
export interface ArchiveResult {
  archived: boolean;
  file: string;
}

/**
 * Add a bake to the history in `dir`, unless a file there already holds the same levels. The crate hash
 * (`version`) is no reason to archive: a refactor changes the hash and keeps the levels. Throws
 * if the history has other levels under the same version, because a write would destroy them.
 */
export function archiveBuild(json: ProvenanceJson, dir: string, now: Date): ArchiveResult {
  mkdirSync(dir, { recursive: true });
  const archives = readdirSync(dir).filter((name) => name.endsWith('.json'));
  const same = archives.find((name) => isDeepStrictEqual(readLevels(join(dir, name)), json.levels));
  if (same) return { archived: false, file: same };
  const file = `${json.version}.json`;
  if (archives.includes(file)) {
    throw new Error(
      `${join(dir, file)} already holds different levels for version ${json.version}. It was not changed. ` +
        'To archive the new levels, change their `version`, or move the old file first.',
    );
  }
  // `archivedAt` lets the report app order the builds by time.
  writeFileSync(join(dir, file), JSON.stringify({ ...json, archivedAt: now.toISOString() }, null, 2) + '\n');
  return { archived: true, file };
}

function readLevels(path: string): unknown {
  return (JSON.parse(readFileSync(path, 'utf8')) as ProvenanceJson).levels;
}
