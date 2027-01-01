// @vitest-environment node
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BAKED_LEVELS } from '../src/game/levels.data';
import { type GoldenLine, readGoldenLines, requireLines, writeVerifyInput } from './committedLevels';

describe('committed winning lines', () => {
  it('hold a winning line for each shipped level', () => {
    requireLines(BAKED_LEVELS, readGoldenLines());
  });

  it('start with the first move that the app ships', () => {
    const lines = new Map(readGoldenLines().map((g) => [g.level, g.line]));
    for (const { level, firstMove } of BAKED_LEVELS) expect(firstMove).toEqual(lines.get(level)?.[0]);
  });
});

describe('requireLines', () => {
  const levels = [{ level: 1 }, { level: 2 }, { level: 3 }];

  it('names each level without a line', () => {
    const golden: GoldenLine[] = [
      { level: 1, line: [[0, 1]] },
      { level: 2, line: null },
    ];
    expect(() => requireLines(levels, golden)).toThrow(/level 2, 3,/);
  });

  it('accepts a full set', () => {
    expect(() =>
      requireLines(
        levels,
        levels.map(({ level }) => ({ level, line: [[0, 1]] })),
      ),
    ).not.toThrow();
  });
});

describe('writeVerifyInput', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'verify-input-'));
  });
  afterEach(() => {
    rmSync(dir, { recursive: true });
  });

  it('writes the two files that verify reads', () => {
    const golden: GoldenLine[] = [
      { level: 1, line: [[0, 1]] },
      { level: 2, line: [[1, 0]] },
    ];
    writeVerifyInput(dir, [{ level: 1 }, { level: 2 }], golden);
    expect(JSON.parse(readFileSync(join(dir, 'levels.json'), 'utf8'))).toHaveLength(2);
    expect(JSON.parse(readFileSync(join(dir, 'golden-lines.json'), 'utf8'))).toEqual(golden);
  });

  it('refuses a level without a line', () => {
    expect(() => writeVerifyInput(dir, [{ level: 1 }], [{ level: 1, line: null }])).toThrow(/level 1/);
  });
});
