/** The output of the native `recheck` tool: where it is kept, and how it enters the committed levels. */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BAKED_LEVELS } from '../src/game/levels.data';
import type { GoldenLine, Line } from './committedLevels';
import { hashBoards, type Level, type LevelFiles } from './levelFiles';
import { currentLevelsVersion } from './levelVersion';

/** One level as `core/src/bin/recheck.rs` writes it. */
export interface CheckedLevel {
  level: number;
  optimal: number;
  /** `false`: the search ran out of budget, and the cutoffs are the values that were there. */
  optimalExact: boolean;
  twoStarMax: number;
  line: Line;
}

const NOTE =
  'The boards, the scores and the other metrics come from the original bake (see version). ' +
  'Only optimal, optimalExact and twoStarMax come from the last recheck (LEVELS_CHECKED_VERSION).';

/** The levels that no result covers. The stamp is valid only when this is empty. */
export function uncheckedLevels(levels: readonly Level[], checked: readonly CheckedLevel[]): number[] {
  const done = new Set(checked.map((c) => c.level));
  return levels.filter((l) => !done.has(l.level)).map((l) => l.level);
}

/** The committed files with the results in them. Throws unless the results cover each level. */
export function applyRecheck(
  committed: Omit<LevelFiles, 'checkedVersion'>,
  checked: readonly CheckedLevel[],
  checkedVersion: string,
): LevelFiles {
  const byLevel = new Map(checked.map((c) => [c.level, c]));
  const resultOf = (level: number): CheckedLevel => {
    const result = byLevel.get(level);
    if (!result) throw new Error(`The recheck has no result for level ${level}.`);
    return result;
  };
  return {
    checkedVersion,
    levels: committed.levels.map((l) => {
      const { optimal, twoStarMax } = resultOf(l.level);
      return { ...l, optimal, twoStarMax };
    }),
    golden: committed.levels.map(({ level }): GoldenLine => ({ level, line: resultOf(level).line })),
    provenance: {
      version: committed.provenance.version,
      note: NOTE,
      count: committed.provenance.count,
      perShape: committed.provenance.perShape,
      levels: committed.provenance.levels.map((row) => {
        const { optimal, optimalExact, twoStarMax } = resultOf(row.level);
        return { ...row, metrics: { ...row.metrics, optimal, optimalExact, twoStarMax } };
      }),
    },
  };
}

/** One line for each level whose cutoffs changed, for the person who reviews the commit. */
export function describeChanges(before: LevelFiles['provenance'], after: LevelFiles['provenance']): string[] {
  const old = new Map(before.levels.map((row) => [row.level, row.metrics]));
  const show = (m: { optimal: number; optimalExact: boolean; twoStarMax: number }) =>
    `${m.optimal}/${m.twoStarMax} ${m.optimalExact ? 'exact' : 'estimate'}`;
  return after.levels.flatMap(({ level, metrics }) => {
    const was = old.get(level);
    return was && show(was) !== show(metrics) ? [`L${level}: ${show(was)} -> ${show(metrics)}`] : [];
  });
}

/**
 * Where the results of single ranges wait until they cover each level. One folder for each pair of
 * sources and boards, so results of another core or another bake never mix in.
 */
export const resultsDir = (): string =>
  `target/recheck/${currentLevelsVersion()}-${hashBoards(BAKED_LEVELS)}`;

export function readResults(): CheckedLevel[] {
  const dir = resultsDir();
  return readdirSync(dir).flatMap(
    (name) => JSON.parse(readFileSync(join(dir, name), 'utf8')) as CheckedLevel[],
  );
}
