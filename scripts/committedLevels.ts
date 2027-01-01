/**
 * The committed campaign as `verify` input. `verify` reads a bake folder (levels.json plus
 * golden-lines.json), but the bake folder is scratch output that is never committed. This module
 * rebuilds that input from what the app ships, `src/game/levels.data.ts`, and from the committed
 * winning lines, `scripts/levels.golden.json`. So the gate can check the real boards without a bake.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** A winning line: one `[from, to]` pair of tube indices for each pour. */
export type Line = [number, number][];

/** `null` marks a board that the bake found no line for. A committed board must have a line. */
export interface GoldenLine {
  level: number;
  line: Line | null;
}

interface Board {
  level: number;
}

export const GOLDEN_PATH = fileURLToPath(new URL('./levels.golden.json', import.meta.url));

/** Where the gate writes the rebuilt input. It is inside the gitignored cargo output folder. */
export const COMMITTED_LEVELS_DIR = 'target/committed-levels';

export function readGoldenLines(): GoldenLine[] {
  return JSON.parse(readFileSync(GOLDEN_PATH, 'utf8')) as GoldenLine[];
}

/** One level per line, so a diff shows which levels changed. */
export function formatGoldenLines(lines: readonly GoldenLine[]): string {
  return `[\n${lines.map((l) => `  ${JSON.stringify(l)}`).join(',\n')}\n]\n`;
}

/**
 * The lines to commit after a bake. The bake writes no line for a board that is too hard for its exact
 * solver. If such a board did not change, its committed line is still a proof, so keep it.
 */
export function mergeGoldenLines(
  baked: readonly GoldenLine[],
  committed: readonly GoldenLine[],
  isUnchanged: (level: number) => boolean,
): GoldenLine[] {
  const known = new Map(committed.map((l) => [l.level, l.line]));
  return baked.map(({ level, line }) => ({
    level,
    line: line ?? (isUnchanged(level) ? (known.get(level) ?? null) : null),
  }));
}

/** Throw if a level has no winning line. `verify` would skip its replay and still pass. */
export function requireLines(levels: readonly Board[], golden: readonly GoldenLine[]): void {
  const proven = new Set(golden.filter((l) => l.line !== null).map((l) => l.level));
  const missing = levels.filter((l) => !proven.has(l.level)).map((l) => l.level);
  if (missing.length === 0) return;
  throw new Error(
    `No winning line for level ${missing.join(', ')}, so nothing proves that the board can be won. ` +
      'The bake writes no line for a board that is too hard for its exact solver, and the old line is ' +
      'valid only while the board does not change. Make core/src/bin/bake.rs write the replay of the ' +
      'stored solution for these boards, then run exe/levels.',
  );
}

/** Write the `verify` input. Throws if a level has no winning line. */
export function writeVerifyInput(dir: string, levels: readonly Board[], golden: readonly GoldenLine[]): void {
  requireLines(levels, golden);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'levels.json'), JSON.stringify(levels));
  writeFileSync(join(dir, 'golden-lines.json'), JSON.stringify(golden));
}
