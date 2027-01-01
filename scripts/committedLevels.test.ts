// @vitest-environment node
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BAKED_LEVELS } from '../src/game/levels.data';
import {
  type GoldenLine,
  mergeGoldenLines,
  readGoldenLines,
  requireLines,
  writeVerifyInput,
} from './committedLevels';

describe('committed winning lines', () => {
  it('hold a winning line for each shipped level', () => {
    requireLines(BAKED_LEVELS, readGoldenLines());
  });
});

describe('requireLines', () => {
  const levels = [{ level: 1 }, { level: 2 }, { level: 3 }];

  it('names each level without a line, and the remedy', () => {
    const golden: GoldenLine[] = [
      { level: 1, line: [[0, 1]] },
      { level: 2, line: null },
    ];
    expect(() => requireLines(levels, golden)).toThrow(/level 2, 3,.*bake\.rs.*exe\/levels/);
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

describe('mergeGoldenLines', () => {
  const baked: GoldenLine[] = [
    { level: 1, line: [[0, 1]] },
    { level: 2, line: null },
    { level: 3, line: null },
  ];
  const committed: GoldenLine[] = [
    { level: 1, line: [[5, 6]] },
    { level: 2, line: [[1, 2]] },
    { level: 3, line: [[3, 4]] },
  ];

  it('takes the new line, and keeps an old one only for an unchanged board', () => {
    expect(mergeGoldenLines(baked, committed, (level) => level !== 3)).toEqual([
      { level: 1, line: [[0, 1]] },
      { level: 2, line: [[1, 2]] },
      { level: 3, line: null },
    ]);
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

  it('refuses a level without a line, which verify would skip in silence', () => {
    expect(() => writeVerifyInput(dir, [{ level: 1 }], [{ level: 1, line: null }])).toThrow(/level 1/);
  });
});
