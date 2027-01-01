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

/** `null` marks a board for which no line is known. `verify` then checks its static facts only. */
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

/** Write the `verify` input. Throws if a level has no entry, because `verify` would skip it in silence. */
export function writeVerifyInput(
  dir: string,
  levels: readonly Board[],
  golden: readonly GoldenLine[],
): { withoutLine: number[] } {
  const lines = new Map(golden.map((l) => [l.level, l.line]));
  const missing = levels.filter((l) => !lines.has(l.level)).map((l) => l.level);
  if (missing.length > 0) {
    throw new Error(`levels.golden.json has no entry for level ${missing.join(', ')}. Run exe/levels.`);
  }
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'levels.json'), JSON.stringify(levels));
  writeFileSync(join(dir, 'golden-lines.json'), JSON.stringify(golden));
  return { withoutLine: levels.filter((l) => lines.get(l.level) === null).map((l) => l.level) };
}
